import {qualityActivities} from '../../public/js/activity-quality.js';
import {hasDemand} from '../../public/js/requirement-content.js';
import {isAiScenarioListShape} from '../../public/js/ai-scenarios.js';
import {isThreeReady,isRequirementComplete,computeMetrics,progressOf} from './calc.js';
import { randomUUID } from 'node:crypto';
import { badRequest, conflict } from '../errors.js';
import {
  impacts, newActivity,
  proposal,
  verified,
  focus,
  workload,
  total,
  units,
  sources
} from '../../public/js/model.js';

export function atomic(db, action) {
  if (db.isTransaction) return action();
  db.exec('BEGIN IMMEDIATE');
  try {
    const value = action();
    db.exec('COMMIT');
    return value;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
export function monthly(a, c) {
  if (a.source === '待核定' || !a.count) return null;
  return (a.count * [c.days, c.weeks, 12, 4, 1, a.projects, 1][units.indexOf(a.unit)]) / 12;
}
function activityData(a, c) {
  return {
    ...a,
    monthlyCount: monthly(a, c),
    minutes: a.minutes || null,
    people: a.people || 1,
    source: a.preset ? 'preset' : 'manual',
    dataUsed: a.materials,
    standardProcess: a.rule !== '没有',
    sensitive: a.risk === '涉及',
    dataForm: a.access === '无法获取' ? 'none' : a.access === '需申请' ? 'apply' : 'export'
  };
}
export function initialize(service, config) {
  const db = service.db;
  service.settings = config;
  db.exec(`CREATE TABLE IF NOT EXISTS survey_details(survey TEXT PRIMARY KEY REFERENCES surveys(id) ON DELETE CASCADE, payload TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS survey_reviews(survey TEXT REFERENCES surveys(id) ON DELETE CASCADE, activity TEXT, payload TEXT NOT NULL, PRIMARY KEY(survey,activity));
    CREATE TABLE IF NOT EXISTS imported_surveys(source_id TEXT PRIMARY KEY);`);
  if (service.isTrial) return;
  // Retain the source documents. The ledger also prevents a deleted import reappearing.
  atomic(db, () => {
    for (const { payload } of db
      .prepare('SELECT payload FROM quick_surveys WHERE id NOT IN (SELECT source_id FROM imported_surveys)')
      .all()) {
      const f = JSON.parse(payload);
      if (!/^[a-zA-Z0-9_-]+$/.test(f.id)) throw badRequest('历史编号无效');
      const ts = f.updatedAt,
        submitted = f.status === '已提交';
      db.prepare(
        `INSERT INTO surveys(id,status,step,employee_no,name,department,role,survey_date,positioning,duties_json,ai_tools_json,models_json,created_at,updated_at,submitted_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
      ).run(
        f.id,
        submitted ? 'submitted' : 'draft',
        f.step + 1,
        f.employeeNo,
        f.name,
        f.department,
        f.role,
        ts.slice(0, 10),
        f.positioning || '',
        JSON.stringify(f.duties),
        JSON.stringify(f.tools || []),
        JSON.stringify(f.models || []),
        ts,
        ts,
        f.submittedAt || null
      );
      f.activities.forEach((a, i) => {
        const old = a.id;
        a.id = 'ac_' + randomUUID();
        service.insertActivity(f.id, activityData(a, f.config), i + 1, ts);
        db.prepare(
          'INSERT INTO survey_reviews SELECT survey,?,payload FROM quick_reviews WHERE survey=? AND activity=?'
        ).run(a.id, f.id, old);
      });
      f.integrated = true;
      db.prepare('INSERT INTO survey_details VALUES(?,?)').run(f.id, JSON.stringify(f));
      if (submitted)
        db.prepare('UPDATE surveys SET snapshot_json=? WHERE id=?').run(
          JSON.stringify(service.aggregate(f.id)),
          f.id
        );
      db.prepare('INSERT INTO imported_surveys VALUES(?)').run(f.id);
    }
  });
}
// Legacy templates shipped without activity-to-duty IDs. Resolve by original names.
const dutyNumbers = {
  content:[1,6,2,2,3,3,4,5,6], ecommerce:[1,1,2,2,3,3,4,5,6],
  generic:[1,2,3,4,5,6], sre:[1,2,4,1,3,3,1,3,2,1,3,1,2,4,1,4,1,1,4,4]
};
export function enrich(service, s) {
  const row = service.db.prepare('SELECT payload FROM survey_details WHERE survey=?').get(s.id);
  const f = row ? JSON.parse(row.payload) : {};
  const { templates, ...defaults } = service.settings();
  const template = templates.find((t) => t.id === s.rolePresetId);
  const config = {...defaults,...f.config};
  for (const k of ['usage','uses','blocks']) config[k]=defaults[k];
  const role = service.roles.find(r=>r.id===s.rolePresetId);
  const legacy = dutyNumbers[s.rolePresetId];
  const unlinked = legacy && s.status !== 'submitted' &&
    !f.activities?.some(a=>a.dutyExplicit || (a.duty && a.duty!==(s.duties[0]?.id || 'd0')));
  if (f.usage && f.config?.usage?.includes(f.usage) && !config.usage.includes(f.usage))
    config.usage=[...config.usage,f.usage];
  if (f.integrated) for (const a of s.activities) a.priority = null;
  // Keep incomplete rows editable without counting them or rewriting historical submissions.
  const qualityOnly = f.integrated && (s.status==='draft' || f.qualityOnly);
  if (qualityOnly) {
    const eligible=qualityActivities(s.activities);
    const accepted=new Set(eligible);
    for (const a of s.activities) if (!accepted.has(a)) {
      a.outsideInventory=true;
      a.originalIncluded=a.included;
      a.included=false;
    }
    s.metrics=computeMetrics(eligible,s.requirements);
    s.progress=progressOf(s,eligible,s.requirements);
  }
  const old = new Map((f.activities || []).map((a) => [a.id, a]));
  const duties = s.duties.map((d, i) => {
    const id = d.id || template?.duties.find((x) => x.name === d.name)?.id || 'd' + i;
    return { ...d, id, owner: f.duties?.find((x) => x.id === id)?.owner || d.owner || '' };
  });
  const activities = s.activities.map((a) => {
    const previous = old.get(a.id);
    const preset = template?.activities.find((x) => x.name === a.name);
    const x = {
      ...newActivity(a.id, preset?.duty || duties[0]?.id || '', a.name),
      ...previous,
      name: a.name,
      category: a.category,
      participant:a.participant, participantDepartment:a.participantDepartment,
      materials: a.dataUsed,
      description: a.description,
      systems: a.systems,
      hints: preset?.hints || [],
      deliverable: a.deliverable,
      included: a.included,
      teamHours: a.hoursFilled ? a.annualHours : null
    };
    if (unlinked) {
      const n=legacy[role.activities.findIndex(v=>v.name===a.name)];
      const match=duties.find(d=>d.name===role.duties[n-1]?.name);
      if(match) x.duty=match.id;
    }
    if (!duties.some((d) => d.id === x.duty)) x.duty = duties[0]?.id || '';
    if (
      !previous ||
      previous.minutes !== (a.minutes ?? '') ||
      previous.people !== (a.people ?? '') ||
      Math.abs((monthly(x, config) || 0) - (a.monthlyCount || 0)) > 1e-6
    ) {
      Object.assign(x, {
        unit: '每月',
        count: a.monthlyCount ?? '',
        minutes: a.minutes ?? '',
        people: a.people ?? 1,
        checked: false,
        source: !previous && preset ? '模板核定' : '本人估算',
        reason: ''
      });
    }
    if (!a.included && !a.outsideInventory) x.focus = false;
    return x;
  });
  const form = {
    section: '',
    batch: '',
    systems: [],
    uses: [],
    blocks: [],
    aiScenarioUse: '',
    aiScenarios: [],
    noAiScenarioNote: '',
    workItems: [],
    generatedActivitySignature: '',
    times: [0, 0, 0, 0, 0, 0],
    seconds: 0,
    revision: 0,
    ...f,
    qualityOnly,
    ...s.profile,
    tools: s.profile.aiTools,
    officeTools: s.profile.tools,
    id: s.id,
    step: s.step - 1,
    roleId: s.rolePresetId,
    status: s.status === 'submitted' ? '已提交' : f.status === '待补充' ? '待补充' : '草稿',
    updatedAt: s.updatedAt,
    submittedAt: s.submittedAt,
    duties,
    activities,
    config,
    positioning: s.positioning
  };
  form.times = Array.from({ length: 6 }, (_, i) => Number.isFinite(Number(form.times?.[i])) ? Number(form.times[i]) : 0);
  form.seconds = Math.round(form.times.reduce((x, y) => x + y, 0));
  form.systems = [...new Set([
    ...(Array.isArray(form.systems) ? form.systems : []),
    ...activities.flatMap((a) => String(a.systems || '').split(/[、,，;；/]+/).map((x) => x.trim()).filter(Boolean))
  ])];
  s.form = form;
  s.duties = duties;
  s.metrics.personalHours = total(form);
  s.metrics.focusCount = focus(form).length;
  for (const a of focus(form).filter(verified)) {
    const card = a.card || proposal(a);
    if (!hasDemand({...card,name:card.title})) continue;
    const complete=isRequirementComplete({...card,name:card.title});
    s.requirements.push({
      id: 'focus_' + a.id,
      focusCard: true,
      code: 'F' + (s.requirements.length + 1),
      activityId: a.id,
      activityName: a.name,
      name: card.title,
      form: a.actions.join('、'),
      hasSop: a.sopStatus || '不确定',
      problem: card.problem,
      input: card.input,
      output: card.output,
      acceptance: card.acceptance,
      threeReady: isThreeReady(card),
      complete
    });
    s.metrics.requirementCount++;
    if (complete) s.metrics.completeRequirementCount++;
  }
  if (form.skip || focus(form).some((a) => a.response)) {
    s.progress.step4 = true;
    s.progress.completed[3] = true;
  }
  s.progress = progressOf(s, qualityOnly ? qualityActivities(s.activities) : s.activities, s.requirements);
  return s;
}
export function saveFields(service, id, f) {
  const db = service.db,
    before = service.aggregate(id);
  if (!f || f.revision !== before.form.revision) throw conflict('其他窗口已更新这份调研，请先核对修改');
  const times = Array.isArray(f.times) && f.times.length === 5 ? [...f.times, 0] : f.times;
  if (
    !Array.isArray(times) ||
    times.length !== 6 ||
    !times.every((n) => Number.isFinite(n) && n >= 0) ||
    !Array.isArray(f.activities) ||
    !Array.isArray(f.duties) ||
    !isAiScenarioListShape(f.aiScenarios || []) ||
    (f.aiScenarioUse != null && !['', '有', '无'].includes(f.aiScenarioUse)) ||
    (f.noAiScenarioNote != null && typeof f.noAiScenarioNote !== 'string') ||
    (f.generatedActivitySignature != null && typeof f.generatedActivitySignature !== 'string') ||
    (f.workItems != null && (!Array.isArray(f.workItems) || !f.workItems.every((item) =>
      item && typeof item.id === 'string' && typeof item.title === 'string' &&
      (item.description == null || typeof item.description === 'string') &&
      (item.sourceQuote == null || typeof item.sourceQuote === 'string'))))
  )
    throw badRequest('调研数据格式不正确');
  const config = before.form.config;
  if (
    !f.duties.every((d) => d && typeof d.id === 'string') ||
    typeof f.section !== 'string' ||
    typeof f.batch !== 'string'
  )
    throw badRequest('科室、批次或职责格式错误');
  for (const k of ['uses', 'blocks', 'systems'])
    if (!Array.isArray(f[k]) || !f[k].every((v) => typeof v === 'string')) throw badRequest('选项格式错误');
  const found = new Map(before.activities.map((a) => [a.id, a]));
  if (found.size !== f.activities.length || new Set(f.activities.map((a) => a.id)).size !== found.size)
    throw conflict('工作范围已改变，请刷新');
  for (const a of f.activities) {
    if (
      !found.has(a.id) || (a.impact && !impacts.includes(a.impact)) ||
      ['productionSystem','productionFields','productionApi'].some(k=>a[k]!=null && (typeof a[k]!=='string'||a[k].length>2000)) ||
      (a.workItemIds != null && (!Array.isArray(a.workItemIds) || !a.workItemIds.every((id) => typeof id === 'string'))) ||
      !units.includes(a.unit) ||
      !sources.includes(a.source) ||
      !['pains', 'steps', 'inputs', 'actions', 'outputs', 'sensitiveTypes'].every(
        (k) => Array.isArray(a[k]) && a[k].every((v) => typeof v === 'string')
      ) ||
      ![a.count, a.minutes, a.projects, a.people].every(
        (v) => v === '' || (Number.isFinite(v) && v >= 0 && v <= 1000000)
      )
    )
      throw badRequest('工时或场景字段无效');
    if (a.checked && a.source !== '待核定' && (!workload(a, config) || !(a.people > 0)))
      throw badRequest('请核对活动工时');
    if (
      a.card != null &&
      !['title', 'problem', 'input', 'output', 'acceptance'].every((k) => typeof a.card[k] === 'string')
    )
      throw badRequest('需求内容格式错误');
    if (typeof a.included !== 'boolean' || typeof a.focus !== 'boolean' || typeof a.checked !== 'boolean')
      throw badRequest('活动选择状态错误');
    const old = found.get(a.id);
    const included = old.outsideInventory ? old.originalIncluded : a.included;
    if(old.outsideInventory) {
      const prior=before.form.activities.find(v=>v.id===a.id);
      a.focus=prior.focus;
    }
    db.prepare(
      'UPDATE activities SET monthly_count=?,minutes=?,people=?,included=?,systems=?,deliverable=?,sensitive=?,standard_process=?,data_form=? WHERE survey_id=? AND id=?'
    ).run(
      monthly(a, config),
      a.minutes || null,
      a.people || null,
      +included,
      a.systems || '',
      a.deliverable || '',
      +(a.focus && a.risk ? a.risk !== '不涉及' : old.sensitive),
      +(a.focus && a.rule ? a.rule === '明确' : old.standardProcess),
      a.focus && a.access
        ? a.access === '直接获取'
          ? old.dataForm === 'api'
            ? 'api'
            : 'export'
          : a.access === '需申请'
            ? 'apply'
            : 'none'
        : old.dataForm,
      id,
      a.id
    );
  }
  const data = { config, integrated: true, qualityOnly:true, revision: f.revision + 1 };
  for (const key of [
    'duties',
    'activities',
    'section',
    'batch',
    'years',
    'systems',
    'usage',
    'uses',
    'blocks',
    'times',
    'aiScenarioUse',
    'aiScenarios',
    'noAiScenarioNote',
    'workItems',
    'generatedActivitySignature',
    'status',
    'skip',
    'signed',
    'scope'
  ])
    data[key] = f[key];
  data.times = times;
  data.aiScenarioUse ||= '';
  data.aiScenarios ||= [];
  data.noAiScenarioNote ||= '';
  db.prepare(
    'INSERT INTO survey_details VALUES(?,?) ON CONFLICT(survey) DO UPDATE SET payload=excluded.payload'
  ).run(id, JSON.stringify(data));
  db.prepare('UPDATE surveys SET updated_at=? WHERE id=?').run(new Date().toISOString(), id);
}
