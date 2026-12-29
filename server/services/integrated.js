import {qualityActivities} from '../../public/js/activity-quality.js';
import {hasDemand} from '../../public/js/requirement-content.js';
import {isAiScenarioListShape} from '../../public/js/ai-scenarios.js';
import {isThreeReady,isRequirementComplete,computeMetrics,progressOf} from './calc.js';
import { badRequest, conflict } from '../errors.js';
import {
  impacts, newActivity,
  proposal,
  verified,
  focus,
  workload,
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
export function initialize(service, config) {
  const db = service.db;
  service.settings = config;
  db.exec(`CREATE TABLE IF NOT EXISTS survey_details(survey TEXT PRIMARY KEY REFERENCES surveys(id) ON DELETE CASCADE, payload TEXT NOT NULL);`);
}
function currentScenarios(items) {
  if (!Array.isArray(items)) return [];
  return items
    .filter((item) => item && typeof item === 'object' && !Array.isArray(item))
    .map(({ agentMode, hardwareDetails, ...scenario }) => scenario);
}

export function enrich(service, s) {
  const row = service.db.prepare('SELECT payload FROM survey_details WHERE survey=?').get(s.id);
  const f = row ? JSON.parse(row.payload) : {};
  const defaults = service.settings();
  const config = {...defaults};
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
    const id = d.id || 'd' + i;
    return { ...d, id, owner: f.duties?.find((x) => x.id === id)?.owner || d.owner || '' };
  });
  const activities = s.activities.map((a) => {
    const previous = old.get(a.id);
    const x = {
      ...newActivity(a.id, duties[0]?.id || '', a.name),
      ...previous,
      ...a,
      name: a.name,
      category: a.category,
      participant:a.participant, participantDepartment:a.participantDepartment,
      materials: a.dataUsed,
      description: a.description,
      systems: a.systems,
      deliverable: a.deliverable,
      included: a.included,
      teamHours: a.hoursFilled ? a.annualHours : null
    };
    if (!duties.some((d) => d.id === x.duty)) x.duty = duties[0]?.id || '';
    Object.assign(x, {
      unit: '每月',
      count: a.monthlyCount ?? null,
      minutes: a.minutes ?? null,
      people: 1,
      checked: previous?.checked ?? false,
      source: previous?.source || '本人估算',
      reason: previous?.reason || ''
    });
    if (!a.included && !a.outsideInventory) x.focus = false;
    return x;
  });
  const form = {
    section: '',
    batch: '',
    systems: [],
    aiScenarioUse: '',
    aiScenarios: [],
    workItems: [],
    generatedActivitySignature: '',
    times: [0, 0, 0, 0, 0, 0],
    seconds: 0,
    revision: 0,
    ...f,
    qualityOnly,
    ...s.profile,
    id: s.id,
    step: s.step - 1,
    roleId: s.rolePresetId,
    status: s.status === 'submitted' ? '已提交' : f.status === '待补充' ? '待补充' : '草稿',
    updatedAt: s.updatedAt,
    submittedAt: s.submittedAt,
    duties,
    activities,
    config
  };
  form.aiScenarios = currentScenarios(form.aiScenarios);
  for (const key of ['uses', 'blocks', 'noAiScenarioNote', 'positioning', 'officeTools', 'tools', 'years', 'scope', 'signed'])
    delete form[key];
  form.times = Array.from({ length: 6 }, (_, i) => Number.isFinite(Number(form.times?.[i])) ? Number(form.times[i]) : 0);
  form.seconds = Math.round(form.times.reduce((x, y) => x + y, 0));
  form.systems = [...new Set([
    ...(Array.isArray(form.systems) ? form.systems : []),
    ...activities.flatMap((a) => String(a.systems || '').split(/[、,，;；/]+/).map((x) => x.trim()).filter(Boolean))
  ])];
  s.form = form;
  s.duties = duties;
  s.activities = activities;
  s.metrics.personalHours = s.metrics.totalAnnualHours;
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
  if (f.systems != null && (!Array.isArray(f.systems) || !f.systems.every((v) => typeof v === 'string')))
    throw badRequest('选项格式错误');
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
        (v) => v === '' || v == null || (Number.isFinite(v) && v >= 0 && v <= 1000000)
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
    'systems',
    'usage',
    'times',
    'aiScenarioUse',
    'workItems',
    'generatedActivitySignature',
    'status',
    'skip'
  ])
    data[key] = f[key];
  data.times = times;
  data.aiScenarioUse ||= '';
  data.aiScenarios = currentScenarios(f.aiScenarios);
  db.prepare(
    'INSERT INTO survey_details VALUES(?,?) ON CONFLICT(survey) DO UPDATE SET payload=excluded.payload'
  ).run(id, JSON.stringify(data));
  db.prepare('UPDATE surveys SET updated_at=? WHERE id=?').run(new Date().toISOString(), id);
}
