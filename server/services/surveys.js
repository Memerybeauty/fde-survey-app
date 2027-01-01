import {hasDemand,demandFields} from '../../public/js/requirement-content.js';
import {qualityActivities} from '../../public/js/activity-quality.js';
import { nearestActivityId, nearestDutyId } from './breakdown.js';
import {atomic,enrich,saveFields} from './integrated.js';
import {issues,focus} from '../../public/js/model.js';
import crypto from 'node:crypto';
import { evaluateActivity, computeMetrics, progressOf, isThreeReady, isRequirementComplete, toNum } from './calc.js';
import { HttpError, notFound, conflict, unprocessable, badRequest } from '../errors.js';

const today = () => new Date().toLocaleDateString('sv-SE'); // YYYY-MM-DD local
const now = () => new Date().toISOString();

const str = (v, max = 20000) => (v === null || v === undefined ? '' : String(v)).slice(0, max);
const bool = v => (v === true || v === 1 || v === '1' || v === 'true' ? 1 : 0);
const newId = prefix => `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
const MAX_ACTIVITY_NUMBER = 1_000_000;
const SOP_STATUSES = ['有', '没有', '不确定'];
const requirementSop = (value) => {
  const text = str(value, 20).trim();
  if (!text) return '不确定';
  if (!SOP_STATUSES.includes(text)) throw badRequest('SOP 选项无效');
  return text;
};

function normalizeDuties(list) {
  if (!Array.isArray(list)) return [];
  return list
    .map(d => ({ ...(d?.id ? {id:str(d.id,100)} : {}), name: str(d?.name, 200), desc: str(d?.desc, 2000), deliverable: str(d?.deliverable, 500) }))
    .filter(d => d.name.trim() || d.desc.trim() || d.deliverable.trim());
}

function parseJson(text, fallback) {
  try { return text ? JSON.parse(text) : fallback; } catch { return fallback; }
}

const ACTIVITY_DEFAULTS = {
  name: '', category: '其他', description: '',
  hasSop: false, sopType: '', sopName: '', sopSteps: '',
  freqLabel: '中频', freqDesc: '', volatility: '稳定', peak: false,
  monthlyCount: null, minutes: null, people: null,
  standardProcess: true, participant: '', participantDepartment: '', bizObject: '',
  systems: '', dataUsed: '', deliverable: '',
  dataForm: 'export', sensitive: false, included: true, source: 'manual'
};

const STRING_FIELDS = ['name', 'category', 'description', 'sopType', 'sopName', 'sopSteps', 'freqLabel', 'freqDesc', 'volatility', 'participant', 'participantDepartment', 'bizObject', 'systems', 'dataUsed', 'deliverable', 'dataForm', 'source'];
const BOOL_FIELDS = { hasSop: 'has_sop', peak: 'peak', standardProcess: 'standard_process', sensitive: 'sensitive', included: 'included' };
const NUM_FIELDS = ['monthlyCount', 'minutes', 'people'];

function cleanRefCase(rc) {
  if (!rc || typeof rc !== 'object') return null;
  const out = {};
  for (const k of ['sid', 't', 'rel', 'ratio', 'score', 'src', 'ind', 'pain']) {
    if (rc[k] !== undefined && rc[k] !== null) out[k] = rc[k];
  }
  // References without a case ID can become direct links on the summary page.
  if (typeof out.src !== 'string' || !/^https?:\/\//i.test(out.src) || !URL.canParse(out.src)) delete out.src;
  return out.t ? out : null;
}

function prepareDemoSubmission(submission) {
  const { profile, form } = submission;
  if (submission.status !== 'submitted' || !form?.integrated || !form.workItems?.length)
    throw conflict('指定示例缺少已提交的工作事项，请检查示例数据');
  const aliases = [
    [profile.employeeNo, 'DEMO001'], [profile.name, '示例填写人'], [profile.supervisor, '负责人']
  ].filter(([value]) => value?.trim().length >= 2);
  // Replace repeated identity values in descriptions as well as the structured profile.
  const sample = JSON.parse(JSON.stringify(submission, (key, value) => {
    if (typeof value !== 'string' || /^(id|.*Id)$/.test(key)) return value;
    for (const [original, alias] of aliases) value = value.replaceAll(original, alias);
    return value;
  }));
  Object.assign(sample.profile, { employeeNo: 'DEMO001', name: '示例填写人', supervisor: '' });
  sample.step = 1;
  sample.form.generatedActivitySignature = JSON.stringify(sample.form.workItems.map(
    ({ id, title, description, sourceQuote }) => [id, title, description || '', sourceQuote || '']
  ));
  return sample;
}

export class SurveyService {
  constructor(db, { rolesData, sampleData, rosterData, matcher }) {
    this.db = db;
    this.meta = rolesData;
    this.sample = sampleData;
    this.matcher = matcher;
    this.roles = rolesData.roles || [];
    this.roster = new Map();
    for (const employee of rosterData?.employees || []) {
      const employeeNo = str(employee?.employeeNo, 100).trim();
      if (!employeeNo) throw new Error('调研名单预设存在空工号');
      if (this.roster.has(employeeNo)) throw new Error(`调研名单预设存在重复工号：${employeeNo}`);
      this.roster.set(employeeNo, {
        employeeNo,
        name: str(employee?.name, 200).trim(),
        department: str(employee?.department, 500).trim(),
        role: str(employee?.role, 200).trim()
      });
    }
  }

  roleById(id) {
    return this.roles.find(r => r.id === id) || this.settings?.().roles?.find(t => t.id === id) || null;
  }

  roleForLabel(label) {
    const l = str(label).trim();
    if (!l) return null;
    const configured = this.settings?.().roles?.find((role) =>
      role.label === l || (role.names || []).includes(l));
    return configured || this.roles.find(r => r.label === l || (r.names || []).includes(l)) || null;
  }

  findEmployee(employeeNo) {
    const no = str(employeeNo, 100).trim();
    if (!no) return null;
    const preset = this.roster.get(no);
    if (preset) return { ...preset };
    const row = this.db.prepare(`
      SELECT employee_no, name, department, role
      FROM surveys
      WHERE trim(employee_no) = ? AND (trim(name) <> '' OR trim(department) <> '' OR trim(role) <> '')
      ORDER BY (status = 'submitted') DESC, updated_at DESC
      LIMIT 1
    `).get(no);
    return row ? {
      employeeNo: row.employee_no,
      name: row.name,
      department: row.department,
      role: row.role
    } : null;
  }

  /* ------------------------------ row mappers ------------------------------ */

  mapActivity(row) {
    const base = {
      id: row.id, surveyId: row.survey_id, seq: row.seq,
      name: row.name, category: row.category, description: row.description,
      hasSop: !!row.has_sop, sopType: row.sop_type, sopName: row.sop_name, sopSteps: row.sop_steps,
      freqLabel: row.freq_label, freqDesc: row.freq_desc, volatility: row.volatility, peak: !!row.peak,
      monthlyCount: row.monthly_count, minutes: row.minutes, people: row.people,
      standardProcess: !!row.standard_process,
      participant: /^(本人|本岗位)$/.test(row.participant) ? '' : row.participant, participantDepartment: row.participant_department, bizObject: row.biz_object,
      systems: row.systems, dataUsed: row.data_used, deliverable: row.deliverable,
      dataForm: row.data_form, sensitive: !!row.sensitive,
      included: !!row.included, source: row.source,
      createdAt: row.created_at, updatedAt: row.updated_at
    };
    return Object.assign(base, evaluateActivity(base));
  }

  mapRequirement(row, index, activityName) {
    const base = {
      id: row.id, surveyId: row.survey_id, seq: row.seq,
      code: 'R' + String(index + 1).padStart(2, '0'),
      name: row.name, activityId: row.activity_id || null,
      activityName: activityName || '',
      form: row.form,
      hasSop: row.has_sop || '不确定',
      problem: row.problem, input: row.input, output: row.output,
      acceptance: row.acceptance,
      refCase: cleanRefCase(parseJson(row.ref_case_json, null)),
      createdAt: row.created_at, updatedAt: row.updated_at
    };
    base.threeReady = isThreeReady(base);
    base.complete = isRequirementComplete(base);
    return base;
  }

  /* ------------------------------ aggregation ------------------------------ */

  aggregate(id) {
    const row = this.db.prepare('SELECT * FROM surveys WHERE id = ?').get(id);
    if (!row) throw notFound('调研记录不存在或已被删除');
    const actRows = this.db.prepare('SELECT * FROM activities WHERE survey_id = ? ORDER BY seq ASC, created_at ASC').all(id);
    const reqRows = this.db.prepare('SELECT * FROM requirements WHERE survey_id = ? ORDER BY seq ASC, created_at ASC').all(id);
    const activities = actRows.map(r => this.mapActivity(r));
    const actName = new Map(activities.map(a => [a.id, a.name]));
    const requirements = reqRows.filter(hasDemand).map((r, i) => this.mapRequirement(r, i, actName.get(r.activity_id)));
    const profile = {
      employeeNo: row.employee_no,
      name: row.name,
      department: row.department,
      role: row.role,
      supervisor: row.supervisor,
      summary: row.summary,
      surveyDate: row.survey_date,
      tools: parseJson(row.tools_json, []),
      aiTools: parseJson(row.ai_tools_json, []),
      models: parseJson(row.models_json, [])
    };
    const preset = this.roleForLabel(profile.role);
    const survey = {
      id: row.id,
      demo: !!this.isTrial,
      status: row.status,
      step: row.step,
      profile,
      positioning: row.positioning,
      duties: parseJson(row.duties_json, []),
      rolePresetId: preset ? preset.id : null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      submittedAt: row.submitted_at || null,
      revising: row.status === 'draft' && !!row.snapshot_json
    };
    survey.activities = activities;
    survey.requirements = requirements;
    survey.metrics = computeMetrics(activities, requirements);
    survey.progress = progressOf(survey, activities, requirements);
    survey.reference = { casesTotal: this.matcher.total, casesLibUrl: this.matcher.libUrl };
    return this.settings ? enrich(this,survey) : survey;
  }

  requireEditable(id) {
    const row = this.db.prepare('SELECT * FROM surveys WHERE id = ?').get(id);
    if (!row) throw notFound('调研记录不存在或已被删除');
    if (row.status === 'submitted') {
      throw conflict('该调研已提交，请从汇总页选择「修改调研」', 'ALREADY_SUBMITTED');
    }
    return row;
  }

  /* ------------------------------ surveys CRUD ------------------------------ */

  createSurvey(payload = {}) { return atomic(this.db,()=>this.insertSurvey(payload)); }
  insertSurvey(payload) {
    const id = newId('sv');
    const ts = now();
    const role = payload.role || '';
    const profile = payload.profile || {};
    this.db.prepare(`
      INSERT INTO surveys (id, status, step, employee_no, name, department, role, supervisor, summary, survey_date,
        tools_json, ai_tools_json, models_json, positioning, duties_json, created_at, updated_at)
      VALUES (?, 'draft', 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, str(profile.employeeNo), str(profile.name), str(profile.department), str(role || profile.role),
      str(profile.supervisor), str(profile.summary), str(profile.surveyDate || today()),
      JSON.stringify([]), JSON.stringify([]), JSON.stringify([]), '', '[]', ts, ts
    );
    if(payload.integrated){
      const f=this.aggregate(id).form;
      f.department=f.department || f.config.department;
      f.section=f.section || f.config.section;
      f.batch=f.batch || f.config.batch;
      this.db.prepare('UPDATE surveys SET department=? WHERE id=?').run(f.department,id);
      saveFields(this,id,f);
    }
    return this.aggregate(id);
  }

  // Only the designated submission can be used. A revision keeps its last submitted snapshot.
  sampleSnapshot(id) {
    if (!id) return null;
    const row = this.db.prepare('SELECT snapshot_json FROM surveys WHERE id = ?').get(id);
    return row?.snapshot_json ? JSON.parse(row.snapshot_json) : null;
  }

  createSample(submission) {
    if (!this.isTrial) throw conflict('示例只能在体验模式载入');
    if (submission) {
      const sample = prepareDemoSubmission(submission);
      return atomic(this.db, () => this.copySurvey(sample));
    }
    // Offline installations without the designated record still have a usable tutorial.
    const sample = structuredClone(this.sample);
    sample.step = 1;
    sample.positioning = '';
    sample.requirements = [];
    const config = this.settings();
    const workItems = [
      { id: 'wi_demo_1', title: '核对开发任务进度', description: '对照计划核对当前阶段、完成状态和进度偏差', sourceQuote: '每天核对开发任务进度' },
      { id: 'wi_demo_2', title: '记录问题与延期原因', description: '针对延期情况收集原因并记录相关问题', sourceQuote: '收集延期原因并记录问题' },
      { id: 'wi_demo_3', title: '汇总进度偏差', description: '每周汇总开发任务的进度偏差情况', sourceQuote: '每周汇总进度偏差' },
      { id: 'wi_demo_4', title: '形成跟踪清单', description: '根据进度偏差形成跟踪清单，交项目负责人复核', sourceQuote: '形成跟踪清单交给项目负责人复核' }
    ];
    const duties = workItems.map((item) => ({ id: item.id, name: item.title, desc: item.description, deliverable: '' }));
    const activities = [
      {
        id: 'activity-demo-1', duty: 'wi_demo_1', name: '核对开发任务进度并记录延期问题',
        description: '每天对照计划核对当前阶段和完成状态，收集延期原因并记录相关问题。',
        deliverable: '进度与问题记录', included: true, monthlyCount: null, minutes: null, people: 1,
        source: 'manual', workItemIds: ['wi_demo_1', 'wi_demo_2'], aiGenerated: true
      },
      {
        id: 'activity-demo-2', duty: 'wi_demo_3', name: '汇总进度偏差并形成跟踪清单',
        description: '每周汇总开发任务进度偏差，形成跟踪清单交给项目负责人复核。',
        deliverable: '进度偏差跟踪清单', included: true, monthlyCount: null, minutes: null, people: 1,
        source: 'manual', workItemIds: ['wi_demo_3', 'wi_demo_4'], aiGenerated: true
      }
    ];
    const formActivities = activities.map((item) => ({
      ...item,
      unit: '每月', count: '', minutes: '', projects: 1, people: item.people || 1,
      source: '本人估算', checked: false, focus: false,
      pains: [], inputs: [], steps: [], actions: [], outputs: [], sensitiveTypes: [],
      category: '其他', participant: '', participantDepartment: '', bizObject: '',
      hasSop: false, sopType: '', sopName: '', sopSteps: '', freqLabel: '中频', freqDesc: '',
      volatility: '稳定', peak: false, standardProcess: true, dataForm: 'export', sensitive: false,
      systems: '', dataUsed: '', materials: '', teamHours: null, reason: '',
      description: item.description, deliverable: item.deliverable
    }));
    const dbActivities = formActivities.map((item) => ({ ...item, source: 'manual' }));
    const signature = JSON.stringify(workItems.map(({ id, title, description, sourceQuote }) => [id, title, description, sourceQuote]));
    sample.duties = duties;
    sample.activities = dbActivities;
    sample.form = {
      integrated: true,
      config,
      section: config.section,
      batch: config.batch,
      systems: [],
      usage: '偶尔',
      times: [0, 0, 0, 0, 0, 0],
      seconds: 0,
      revision: 0,
      activities: structuredClone(formActivities),
      duties: structuredClone(duties),
      workItems: structuredClone(workItems),
      generatedActivitySignature: signature,
      positioning: '',
      skip: '',
      aiScenarioUse: '',
      aiScenarios: []
    };
    sample.profile = {
      ...sample.profile,
      supervisor: '',
      tools: [],
      aiTools: Array.isArray(sample.profile.aiTools) ? sample.profile.aiTools : [],
      models: Array.isArray(sample.profile.models) ? sample.profile.models : [],
      surveyDate: today(),
      summary: '每天核对开发任务进度，收集延期原因并记录问题；每周汇总进度偏差，形成跟踪清单交给项目负责人复核。'
    };
    return atomic(this.db, () => this.copySurvey(sample));
  }

  // Persist one debounce window atomically. A failed child edit cannot advance the
  // form revision, leaving the whole snapshot safe to retry.
  saveDraft(id, batch) {
    return atomic(this.db,()=>{
      this.requireEditable(id);
      const {survey,acts,reqs,revision}=batch;
      const object=v=>v && typeof v==='object' && !Array.isArray(v);
      if (!Number.isInteger(revision) || (survey!=null && !object(survey)) ||
          !object(acts) || !object(reqs) || ![...Object.values(acts),...Object.values(reqs)].every(object))
        throw badRequest('草稿数据格式错误');
      const current=this.aggregate(id);
      if (current.form.revision!==revision) throw conflict('其他窗口已修改调研，请先核对最新版本');
      if (survey) this.updateSurvey(id,survey);
      for(const [aid,patch] of Object.entries(acts)) this.updateActivity(id,aid,patch);
      for(const [rid,patch] of Object.entries(reqs)) this.updateRequirement(id,rid,patch);
      if (!survey?.form) {
        this.db.prepare(`INSERT INTO survey_details(survey,payload) VALUES(?,json_object('revision',?))
          ON CONFLICT(survey) DO UPDATE SET payload=json_set(survey_details.payload,'$.revision',?)`)
          .run(id,revision+1,revision+1);
      }
      this.db.prepare('UPDATE surveys SET updated_at=? WHERE id=?').run(now(),id);
      return this.aggregate(id);
    });
  }

  updateSurvey(id, patch = {}) {
    if(patch.form!==undefined){
      return atomic(this.db,()=>{
        this.requireEditable(id);
        const {form,...rest}=patch;
        if(Object.keys(rest).length)this.updateSurvey(id,rest);
        saveFields(this,id,form);
        return this.aggregate(id);
      });
    }
    const row = this.requireEditable(id);
    const sets = [];
    const vals = [];
    if (patch.step !== undefined) {
      const st = Number(patch.step);
      if (!Number.isInteger(st) || st < 1 || st > 6) throw badRequest('step 必须为 1–6 的整数');
      sets.push('step = ?'); vals.push(st);
    }
    if (patch.positioning !== undefined) {
      sets.push('positioning = ?'); vals.push(str(patch.positioning));
    }
    if (patch.duties !== undefined) {
      sets.push('duties_json = ?'); vals.push(JSON.stringify(normalizeDuties(patch.duties)));
    }
    if (patch.profile !== undefined) {
      if (!patch.profile || typeof patch.profile !== 'object') throw badRequest('profile 必须为对象');
      const p = patch.profile;
      const col = { employeeNo: 'employee_no', name: 'name', department: 'department', role: 'role', supervisor: 'supervisor', summary: 'summary', surveyDate: 'survey_date' };
      for (const [k, c] of Object.entries(col)) {
        if (p[k] !== undefined) { sets.push(`${c} = ?`); vals.push(str(p[k], 2000)); }
      }
      const arrCol = { tools: 'tools_json', aiTools: 'ai_tools_json', models: 'models_json' };
      for (const [k, c] of Object.entries(arrCol)) {
        if (p[k] !== undefined) {
          const arr = Array.isArray(p[k]) ? p[k].map(x => str(x, 100)).filter(Boolean) : [];
          sets.push(`${c} = ?`); vals.push(JSON.stringify(arr));
        }
      }
    }
    if (!sets.length) return this.aggregate(id);
    sets.push('updated_at = ?'); vals.push(now());
    vals.push(id);
    this.db.prepare(`UPDATE surveys SET ${sets.join(', ')} WHERE id = ?`).run(...vals);
    return this.aggregate(id);
  }

  deleteSurvey(id) {
    const row = this.db.prepare('SELECT id FROM surveys WHERE id = ?').get(id);
    if (!row) throw notFound('调研记录不存在或已被删除');
    this.db.prepare('DELETE FROM surveys WHERE id = ?').run(id);
    return { ok: true, id };
  }

  duplicateSurvey(id) {return atomic(this.db,()=>this.copySurvey(this.aggregate(id)));}
  copySurvey(src){
    const nid = newId(this.isTrial ? 'demo' : 'sv');
    const ts = now();
    const p = src.profile;
    this.db.prepare(`
      INSERT INTO surveys (id, status, step, employee_no, name, department, role, supervisor, summary, survey_date,
        tools_json, ai_tools_json, models_json, positioning, duties_json, created_at, updated_at)
      VALUES (?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      nid, Math.min(src.step || 1, 5), p.employeeNo, p.name, p.department, p.role, p.supervisor, p.summary,
      today(), JSON.stringify(p.tools), JSON.stringify(p.aiTools), JSON.stringify(p.models),
      src.positioning, JSON.stringify(src.duties), ts, ts
    );
    const actIdMap = new Map();
    const insAct = this.db.prepare(`
      INSERT INTO activities (id, survey_id, seq, name, category, description, has_sop, sop_type, sop_name, sop_steps,
        freq_label, freq_desc, volatility, peak, monthly_count, minutes, people, standard_process, participant, participant_department, biz_object,
        systems, data_used, deliverable, data_form, sensitive, included, source, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    src.activities.forEach((a, i) => {
      const aid = newId('ac');
      actIdMap.set(a.id, aid);
      insAct.run(aid, nid, i + 1, a.name, a.category, a.description, bool(a.hasSop), a.sopType, a.sopName, a.sopSteps,
        a.freqLabel, a.freqDesc, a.volatility, bool(a.peak), a.monthlyCount, a.minutes, a.people, bool(a.standardProcess),
        a.participant, a.participantDepartment || '', a.bizObject, a.systems, a.dataUsed, a.deliverable, a.dataForm, bool(a.sensitive), bool(a.included),
        a.source, ts, ts);
    });
    src.requirements.filter(r=>!r.focusCard).forEach((r, i) => {
      this.db.prepare(`
        INSERT INTO requirements (id, survey_id, seq, name, activity_id, form, has_sop, problem, input, output, acceptance, ref_case_json, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(newId('rq'), nid, i + 1, r.name, r.activityId ? (actIdMap.get(r.activityId) || null) : null,
        r.form, r.hasSop || '不确定', r.problem, r.input, r.output, r.acceptance, r.refCase ? JSON.stringify(r.refCase) : null, ts, ts);
    });
    if(src.form?.integrated){
      const f=structuredClone(src.form);
      f.activities.forEach(a => {
        a.id = actIdMap.get(a.id);
        a.surveyId = nid;
      });
      for (const scenario of f.aiScenarios || []) {
        if (scenario.linkedActivityId) scenario.linkedActivityId = actIdMap.get(scenario.linkedActivityId) || '';
      }
      Object.assign(f,{revision:0,status:'草稿',signed:false,times:[0,0,0,0,0,0]});
      saveFields(this,nid,f);
    }
    return this.aggregate(nid);
  }

  /* ------------------------------ activities ------------------------------ */

  insertActivity(surveyId, data, seq, ts) {
    const id = data.id || newId('ac');
    this.db.prepare(`
      INSERT INTO activities (id, survey_id, seq, name, category, description, has_sop, sop_type, sop_name, sop_steps,
        freq_label, freq_desc, volatility, peak, monthly_count, minutes, people, standard_process, participant, participant_department, biz_object,
        systems, data_used, deliverable, data_form, sensitive, included, source, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, surveyId, seq, str(data.name, 300), str(data.category, 100), str(data.description),
      bool(data.hasSop), str(data.sopType, 20), str(data.sopName, 300), str(data.sopSteps),
      str(data.freqLabel, 20) || '中频', str(data.freqDesc, 300), str(data.volatility, 20) || '稳定', bool(data.peak),
      toNum(data.monthlyCount), toNum(data.minutes), toNum(data.people), bool(data.standardProcess),
      str(data.participant, 300), str(data.participantDepartment, 300), str(data.bizObject, 300), str(data.systems, 1000), str(data.dataUsed, 2000),
      str(data.deliverable, 600), str(data.dataForm, 20) || 'export', bool(data.sensitive), bool(data.included),
      str(data.source, 20) || 'manual', ts, ts
    );
    return id;
  }

  addActivity(id, payload = {}) {
    this.requireEditable(id);
    const data = Object.assign({}, ACTIVITY_DEFAULTS, payload);
    data.name = str(data.name).trim();
    if (!data.name) throw unprocessable('业务活动名称不能为空', [{ field: 'name', message: '请填写任务名称' }]);
    this.validateActivityNumbers(data);
    const max = this.db.prepare('SELECT COALESCE(MAX(seq), 0) AS m FROM activities WHERE survey_id = ?').get(id).m;
    const activityId = this.insertActivity(id, data, max + 1, now());
    this.assignActivityDuty(id, activityId, data);
    return this.aggregate(id);
  }

  assignActivityDuty(surveyId, activityId, activity = {}) {
    const saved = this.db.prepare('SELECT payload FROM survey_details WHERE survey = ?').get(surveyId);
    if (!saved) return;
    const form = parseJson(saved.payload, {});
    const duties = parseJson(this.db.prepare('SELECT duties_json FROM surveys WHERE id = ?').get(surveyId)?.duties_json, []);
    if (!duties.length) return;
    const list = form.activities ||= [];
    let item = list.find((row) => row.id === activityId);
    if (!item) {
      item = { id: activityId, duty: '' };
      list.push(item);
    }
    const text = [activity.name, activity.description, activity.deliverable, activity.bizObject || activity.biz_object].filter(Boolean).join(' ');
    const matched = nearestDutyId(text, duties) || duties[0].id;
    if (!matched || item.duty === matched) return;
    item.duty = matched;
    delete item.dutyExplicit;
    this.db.prepare('UPDATE survey_details SET payload = ? WHERE survey = ?').run(JSON.stringify(form), surveyId);
  }

  validateActivityNumbers(data) {
    for (const k of NUM_FIELDS) {
      if (data[k] === null || data[k] === undefined || data[k] === '') { data[k] = null; continue; }
      const n = Number(data[k]);
      if (!Number.isFinite(n) || n < 0 || n > MAX_ACTIVITY_NUMBER) {
        throw unprocessable('工时数字必须在 0–1000000 之间', [{ field: k, message: '请输入 0 到 1000000 之间的数字' }]);
      }
      data[k] = n;
    }
  }

  updateActivity(id, aid, patch = {}) {
    this.requireEditable(id);
    const row = this.db.prepare('SELECT * FROM activities WHERE id = ? AND survey_id = ?').get(aid, id);
    if (!row) throw notFound('业务活动不存在');
    const sets = [];
    const vals = [];
    for (const f of STRING_FIELDS) {
      if (patch[f] !== undefined) {
        const col = { name: 'name', category: 'category', description: 'description', sopType: 'sop_type', sopName: 'sop_name', sopSteps: 'sop_steps', freqLabel: 'freq_label', freqDesc: 'freq_desc', volatility: 'volatility', participant: 'participant', participantDepartment: 'participant_department', bizObject: 'biz_object', systems: 'systems', dataUsed: 'data_used', deliverable: 'deliverable', dataForm: 'data_form', source: 'source' }[f];
        let v = str(patch[f], f === 'source' ? 20 : 20000);
        if (f === 'name') v = v.trim();
        if (f === 'name' && !v) throw unprocessable('业务活动名称不能为空', [{ field: 'name', message: '请填写任务名称' }]);
        sets.push(`${col} = ?`); vals.push(v);
      }
    }
    for (const [f, col] of Object.entries(BOOL_FIELDS)) {
      if (patch[f] !== undefined) { sets.push(`${col} = ?`); vals.push(bool(patch[f])); }
    }
    for (const f of NUM_FIELDS) {
      if (patch[f] !== undefined) {
        let v = patch[f];
        if (v === '' || v === null || v === undefined) v = null;
        else {
          const n = Number(v);
          if (!Number.isFinite(n) || n < 0 || n > MAX_ACTIVITY_NUMBER) {
            throw unprocessable('工时数字必须在 0–1000000 之间', [{ field: f, message: '请输入 0 到 1000000 之间的数字' }]);
          }
          v = n;
        }
        const col = { monthlyCount: 'monthly_count', minutes: 'minutes', people: 'people' }[f];
        sets.push(`${col} = ?`); vals.push(v);
      }
    }
    if (!sets.length) return this.aggregate(id);
    sets.push('updated_at = ?'); vals.push(now());
    vals.push(aid, id);
    this.db.prepare(`UPDATE activities SET ${sets.join(', ')} WHERE id = ? AND survey_id = ?`).run(...vals);
    const updated = this.db.prepare('SELECT * FROM activities WHERE id = ? AND survey_id = ?').get(aid, id);
    const matchingFields = ['name', 'description', 'deliverable', 'bizObject', 'systems', 'dataUsed'];
    if (updated && matchingFields.some((key) => patch[key] !== undefined))
      this.assignActivityDuty(id, aid, updated);
    return this.aggregate(id);
  }

  deleteActivity(id, aid) {
    this.requireEditable(id);
    const row = this.db.prepare('SELECT id FROM activities WHERE id = ? AND survey_id = ?').get(aid, id);
    if (!row) throw notFound('业务活动不存在');
    this.db.prepare('DELETE FROM activities WHERE id = ? AND survey_id = ?').run(aid, id);
    this.db.prepare('UPDATE requirements SET activity_id = NULL, updated_at = ? WHERE survey_id = ? AND activity_id = ?').run(now(), id, aid);
    return this.aggregate(id);
  }

  bulkInclude(id, included, quality=false) {
    this.requireEditable(id);
    if (quality || this.aggregate(id).form?.qualityOnly) return atomic(this.db,()=>{
      const selected=qualityActivities(this.aggregate(id).activities);
      const update=this.db.prepare('UPDATE activities SET included=?, updated_at=? WHERE survey_id=? AND id=?');
      for (const a of selected) update.run(bool(included),now(),id,a.id);
      return this.aggregate(id);
    });
    this.db.prepare('UPDATE activities SET included = ?, updated_at = ? WHERE survey_id = ?').run(bool(included), now(), id);
    return this.aggregate(id);
  }

  /* ------------------------------ requirements ------------------------------ */

  draftFromActivity(activity, roleLabel) {
    const ev = activity;
    const form = ev.suggestedForm !== '—' ? ev.suggestedForm : 'AI 助手 / 问答';
    const suffix = form === '批处理 Agent' ? '批处理助手' : form === '嵌入系统自动化' ? '自动化执行' : '智能助手';
    const name = `${activity.name}${suffix}`;
    const problem = `当前「${activity.name}」主要靠人工：${activity.description || '按固定步骤收集信息、整理并产出结果'}${activity.deliverable ? `，产出为${activity.deliverable}` : ''}。希望 AI 接手信息整理与初稿生成，减少重复劳动并统一口径。`;
    const inputParts = [];
    if (activity.systems) inputParts.push(`系统/工具：${activity.systems}`);
    if (activity.dataUsed) inputParts.push(`数据：${activity.dataUsed}`);
    if (activity.deliverable) inputParts.push(`历史产出：${activity.deliverable}`);
    const input = inputParts.length ? inputParts.join('；') : '相关业务字段、历史记录与依据文档';
    const output = `${activity.deliverable || '结果初稿'}（草稿 + 依据说明，人工确认后使用）`;
    const acceptance = `输出与源数据一致、可追溯到出处；按「${form}」交付；涉及对外发布、生产写操作或最终口径须人工确认`;
    return { name, form, hasSop: activity.hasSop ? '有' : '没有', problem, input, output, acceptance };
  }

  addRequirement(id, payload = {}) {
    const row = this.requireEditable(id);
    let data;
    if (payload.fromActivityId) {
      const actRow = this.db.prepare('SELECT * FROM activities WHERE id = ? AND survey_id = ?').get(payload.fromActivityId, id);
      if (!actRow) throw notFound('关联的业务活动不存在');
      const activity = this.mapActivity(actRow);
      data = Object.assign(this.draftFromActivity(activity, row.role), { activityId: activity.id });
    } else {
      if (demandFields.some(k=>payload[k]!=null && typeof payload[k]!=='string'))
        throw badRequest('需求内容必须为文本');
      let activityId = null;
      if (payload.activityId) {
        const a = this.db.prepare('SELECT id FROM activities WHERE id = ? AND survey_id = ?').get(payload.activityId, id);
        if (!a) throw notFound('关联的业务活动不存在');
        activityId = a.id;
      }
      data = {
        name: str(payload.name, 300), form: str(payload.form, 50), activityId,
        hasSop: requirementSop(payload.hasSop),
        problem: str(payload.problem), input: str(payload.input), output: str(payload.output),
        acceptance: str(payload.acceptance), refCase: cleanRefCase(payload.refCase)
      };
    }
    if (!hasDemand(data)) throw unprocessable('请先填写需求名称或需求内容');
    data.activityId ||= this.matchRequirementActivity(id, data);
    const max = this.db.prepare('SELECT COALESCE(MAX(seq), 0) AS m FROM requirements WHERE survey_id = ?').get(id).m;
    const ts = now();
    this.db.prepare(`
      INSERT INTO requirements (id, survey_id, seq, name, activity_id, form, has_sop, problem, input, output, acceptance, ref_case_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(newId('rq'), id, max + 1, data.name, data.activityId || null, data.form || '', data.hasSop || '不确定', data.problem || '', data.input || '',
      data.output || '', data.acceptance || '', data.refCase ? JSON.stringify(data.refCase) : null, ts, ts);
    return this.aggregate(id);
  }

  updateRequirement(id, rid, patch = {}) {
    this.requireEditable(id);
    const row = this.db.prepare('SELECT * FROM requirements WHERE id = ? AND survey_id = ?').get(rid, id);
    if (!row) throw notFound('AI 需求不存在');
    const sets = [];
    const vals = [];
    if (demandFields.some(k=>patch[k]!=null && typeof patch[k]!=='string'))
      throw badRequest('需求内容必须为文本');
    const revised = {...row};
    for (const f of [...demandFields,'form']) {
      if (patch[f] !== undefined) revised[f] = str(patch[f], f === 'name' ? 300 : 20000);
    }
    if (patch.name !== undefined && !revised.name.trim())
      throw unprocessable('需求名称不能为空', [{ field: 'name', message: '请填写需求名称' }]);
    if (!hasDemand(revised)) throw unprocessable('不能清空整条需求。请填写内容，或使用删除按钮移除需求');
    for (const f of [...demandFields,'form']) {
      if (patch[f] !== undefined) { sets.push(`${f} = ?`); vals.push(revised[f]); }
    }
    if (patch.hasSop !== undefined) {
      sets.push('has_sop = ?');
      vals.push(requirementSop(patch.hasSop));
    }
    if (patch.activityId !== undefined) {
      if (patch.activityId) {
        const a = this.db.prepare('SELECT id FROM activities WHERE id = ? AND survey_id = ?').get(patch.activityId, id);
        if (!a) throw notFound('关联的业务活动不存在');
        sets.push('activity_id = ?'); vals.push(a.id);
      } else {
        sets.push('activity_id = NULL');
      }
    }
    if (patch.refCase !== undefined) {
      const rc = cleanRefCase(patch.refCase);
      sets.push('ref_case_json = ?'); vals.push(rc ? JSON.stringify(rc) : null);
    }
    if (!sets.length) return this.aggregate(id);
    sets.push('updated_at = ?'); vals.push(now());
    vals.push(rid, id);
    this.db.prepare(`UPDATE requirements SET ${sets.join(', ')} WHERE id = ? AND survey_id = ?`).run(...vals);
    if (patch.activityId === undefined && !row.activity_id && demandFields.some((key) => patch[key] !== undefined)) {
      const activityId = this.matchRequirementActivity(id, revised);
      if (activityId)
        this.db.prepare('UPDATE requirements SET activity_id = ? WHERE id = ? AND survey_id = ?').run(activityId, rid, id);
    }
    return this.aggregate(id);
  }

  matchRequirementActivity(id, requirement = {}) {
    const text = [requirement.name, requirement.problem, requirement.input, requirement.output]
      .filter(Boolean)
      .join(' ');
    if (!text.trim()) return null;
    const activities = this.db.prepare('SELECT * FROM activities WHERE survey_id = ?').all(id).map((row) => this.mapActivity(row));
    return nearestActivityId(text, activities);
  }

  deleteRequirement(id, rid) {
    this.requireEditable(id);
    const row = this.db.prepare('SELECT id FROM requirements WHERE id = ? AND survey_id = ?').get(rid, id);
    if (!row) throw notFound('AI 需求不存在');
    this.db.prepare('DELETE FROM requirements WHERE id = ? AND survey_id = ?').run(rid, id);
    return this.aggregate(id);
  }

  /* ------------------------------ case matching ------------------------------ */

  casesFor(id, { activityId, top = 5 } = {}) {
    const agg = this.aggregate(id);
    const n = Math.max(1, Math.min(20, Number(top) || 5));
    if (activityId) {
      const acts = this.db.prepare('SELECT * FROM activities WHERE survey_id = ?').all(id).map(r => this.mapActivity(r));
      const act = acts.find(a => a.id === activityId);
      if (!act) throw notFound('业务活动不存在');
      const items = this.matcher.forActivity(act, agg.profile.role, n);
      return { mode: 'activity', activityId, total: this.matcher.total, libUrl: this.matcher.libUrl, items };
    }
    const q = [agg.profile.role, agg.positioning, agg.profile.summary, ...agg.duties.map(d => d.name)].join(' ');
    const items = this.matcher.forRole(agg.profile.role, q, n);
    return { mode: 'role', activityId: null, total: this.matcher.total, libUrl: this.matcher.libUrl, items };
  }

  /* ------------------------------ submit ------------------------------ */

  reopen(id, submittedAt) {
    return atomic(this.db, () => {
      const row = this.db.prepare('SELECT status,submitted_at,snapshot_json FROM surveys WHERE id=?').get(id);
      if (!row) throw notFound('调研记录不存在或已被删除');
      if (row.status !== 'submitted' || submittedAt !== row.submitted_at)
        throw conflict('这份调研已发生变化，请刷新记录后再操作');
      const ts = now();
      const snapshot = row.snapshot_json || JSON.stringify(this.aggregate(id));
      this.db.prepare('INSERT INTO survey_versions(survey_id,submitted_at,reopened_at,snapshot_json) VALUES(?,?,?,?)')
        .run(id, submittedAt, ts, snapshot);
      this.db.prepare(`UPDATE surveys SET status='draft',step=1,submitted_at=NULL,updated_at=?,snapshot_json=? WHERE id=?`)
        .run(ts, snapshot, id);
      // Invalidate form saves from tabs opened before the last submission.
      const saved = this.db.prepare('SELECT payload FROM survey_details WHERE survey=?').get(id);
      if (saved) {
        const form = JSON.parse(saved.payload);
        form.revision = (form.revision || 0) + 1;
        form.status = '草稿';
        form.signed = false;
        this.db.prepare('UPDATE survey_details SET payload=? WHERE survey=?').run(JSON.stringify(form), id);
      }
      return this.aggregate(id);
    });
  }

  submit(id) {
    return atomic(this.db,()=>this.freeze(id));
  }
  freeze(id) {
    const row = this.db.prepare('SELECT * FROM surveys WHERE id = ?').get(id);
    if (!row) throw notFound('调研记录不存在或已被删除');
    if (row.status === 'submitted') throw conflict('该调研已经提交过了', 'ALREADY_SUBMITTED');
    const agg = this.aggregate(id);
    const errors = [];
    const p = agg.profile;
    if (!p.employeeNo.trim() || !p.name.trim() || !p.department.trim() || !p.role.trim()) {
      errors.push({ field: 'profile', message: '第一阶段未完成：工号、姓名、部门、岗位为必填' });
    }
    const workItems = Array.isArray(agg.form?.workItems) ? agg.form.workItems : [];
    if (!workItems.some((item) => String(item?.title || '').trim()))
      errors.push({ field: 'position', message: '第二阶段未完成：请填写日常工作与具体事项，拆出工作事项并生成业务活动' });
    if (agg.metrics.includedCount < 1) {
      errors.push({ field: 'activities', message: '第三阶段未完成：请至少纳入 1 条业务活动' });
    }
    const f=agg.form;
    if(f?.integrated){
      const checks=issues(f);

      for(const message of checks.flat())errors.push({field:'form',message});
    }
    if (agg.requirements.some((item) => !item.focusCard && !item.complete))
      errors.push({ field: 'requirements', message: '第四阶段有尚未填写的 AI 需求，请补全或删除空白需求' });
    if (errors.length) throw unprocessable('提交前还有未完成的必填项，请按提示补齐', errors);
    const ts = now();
    this.db.prepare("UPDATE surveys SET status = 'submitted', submitted_at = ?, updated_at = ?, step = 6 WHERE id = ?").run(ts, ts, id);
    if (f?.qualityOnly) this.db.prepare("UPDATE survey_details SET payload=json_set(payload,'$.qualityOnly',json('true')) WHERE survey=?").run(id);
    const finalAgg = this.aggregate(id);
    this.db.prepare('UPDATE surveys SET snapshot_json = ? WHERE id = ?').run(JSON.stringify(finalAgg), id);
    return finalAgg;
  }

  /* ------------------------------ listing ------------------------------ */

  *matchingSurveys({ q = '', status = '' } = {}) {
    const rows = this.db.prepare('SELECT id, status FROM surveys ORDER BY updated_at DESC').all();
    const kw = String(q || '').trim().toLowerCase();
    for (const r of rows) {
      if (status && r.status !== status) continue;
      const a = this.aggregate(r.id);
      const hay = [a.profile.name, a.profile.department, a.profile.role, a.profile.employeeNo, a.id, a.form?.section, a.form?.batch].join(' ').toLowerCase();
      if (kw && !hay.includes(kw)) continue;
      yield a;
    }
  }

  listSurveys(filters) {
    const out = [];
    for (const a of this.matchingSurveys(filters)) {
      out.push({
        id: a.id, status: a.status, step: a.step, section:a.form?.section, batch:a.form?.batch, paused:a.form?.status==='待补充',
        profile: { name: a.profile.name, department: a.profile.department, role: a.profile.role, employeeNo: a.profile.employeeNo, surveyDate: a.profile.surveyDate },
        createdAt: a.createdAt, updatedAt: a.updatedAt, submittedAt: a.submittedAt,
        fillSeconds: Math.max(0, Math.round(Number(a.form?.seconds) || 0)),
        metrics: a.metrics, progress: a.progress
      });
    }
    return {
      total: out.length,
      items: out,
      overall: {
        surveys: out.length,
        submitted: out.filter(x => x.status === 'submitted').length,
        drafts: out.filter(x => x.status === 'draft').length,
        totalAnnualHours: Math.round(out.reduce((s, x) => s + (x.metrics.totalAnnualHours || 0), 0) * 10) / 10,
        totalFocus: out.reduce((s, x) => s + (x.metrics.focusCount || 0), 0),
        totalRequirements: out.reduce((s, x) => s + (x.metrics.requirementCount || 0), 0)
      }
    };
  }
}
