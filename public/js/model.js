import { aiScenarioIssues } from './ai-scenarios.js';

// Shared by the browser, submission validation and analysis exports.
export const stages = ['个人画像', '工作确认', '工作量与痛点', '重点场景', '在用 AI 场景', '确认提交'];
export const units = ['每天', '每周', '每月', '每季度', '每年', '每项目', '不定期'];
export const sources = ['本人估算', '系统统计', '历史记录', '模板核定', '待核定'];
export const impacts=['个人工作效率','团队工作效率','跨部门业务协同','关键业务运行','生产经营与合规安全'];
export const levels = ['轻微', '一般', '明显', '严重', '非常严重'];
export const benefits = ['10%以内', '10%～30%', '30%～50%', '50%以上', '无法判断'];
export const statuses = ['本人确认', '修改确认', '暂不需要', '待沟通', '自动生成'];
export const dataChoices = ['直接获取', '需申请', '无法获取', '不清楚'];
export const risks = ['不涉及', '涉及', '不确定'];
export const rules = ['明确', '部分明确', '没有', '不清楚'];
export const roles = ['主要负责', '协助', '不涉及'];
export const usage = ['从未使用', '偶尔', '每周', '每天', '固定工作流程'];
export const defaults = {
  department: '系统运维部',
  section: '顾问运维室',
  batch: '顾问运维室首轮',
  target: 0,
  days: 250,
  weeks: 50,
  hours: 8,
  systems: ['OA', 'U9', 'ERP', 'HR', 'MES', 'LIMS', 'WMS', '云诊疗', '海典', '时空', '企业微信'],
  pains: [
    '重复劳动',
    '反复沟通',
    '容易出错',
    '资料查找',
    '数据整理',
    '多系统切换',
    '依赖经验',
    '等待反馈',
    '规则复杂',
    '文档编写',
    '其他'
  ],
  steps: ['接收需求', '资料整理', '沟通确认', '规则判断', '系统配置', '测试核对', '编写文档', '跟踪反馈'],
  inputs: ['工作联络单', '业务表单', '历史记录', 'Excel 数据', '文档', '聊天记录', '数据库', '其他'],
  actions: [
    '提取信息',
    '检查遗漏',
    '查询知识',
    '生成方案',
    '生成测试用例',
    '整理文档',
    '执行固定操作',
    '尚不明确'
  ],
  outputs: ['需求清单', '异常提醒', '方案文档', '数据报表', '测试用例', '操作建议', '其他']
};
export function workload(a, c) {
  const times = [c.days, c.weeks, 12, 4, 1, +a.projects, 1][units.indexOf(a.unit)];
  const n = (times * a.count * a.minutes) / 60;
  return a.source !== '待核定' && Number.isFinite(n) && n > 0 ? Math.round(n * 10) / 10 : null;
}
export function savingRange(hours, benefit) {
  const band = [[0,.1],[.1,.3],[.3,.5],[.5,1]][benefits.indexOf(benefit)];
  return band && hours>0 ? band.map(v=>+(v*hours).toFixed(1)) : [null,null];
}
export const active = (s) =>
  s.activities.filter((a) => a.included && s.duties.some((d) => d.id === a.duty));
export const focus = (s) => active(s).filter((a) => a.focus);
export const verified = (a) => ['本人确认','修改确认','自动生成'].includes(a.response);
export const confirmedHours = (a, c) => (a.checked ? workload(a, c) : null);
export const total = (s) =>
  Math.round(active(s).reduce((n, a) => n + (confirmedHours(a, s.config) || 0), 0) * 10) / 10;

export const sceneTextKeys = ['pains', 'inputs', 'actions', 'outputs'];

function sceneTextValues(a, key) {
  return Array.isArray(a?.[key])
    ? [...new Set(a[key].map((value) => String(value || '').trim()).filter(Boolean))]
    : [];
}

function allowedScenePresets(a, key, config = {}) {
  return {
    pains: config.pains || defaults.pains,
    inputs: [...(config.inputs || defaults.inputs), a.materials].filter(Boolean),
    actions: config.actions || defaults.actions,
    outputs: [...(config.outputs || defaults.outputs), a.deliverable].filter(Boolean)
  }[key] || [];
}

export function isPresetSceneText(a, key, config = {}) {
  if (a?.sceneTextEdited?.[key]) return false;
  const values = sceneTextValues(a, key);
  if (!values.length) return false;
  const allowed = allowedScenePresets(a, key, config);
  return values.every((value) => allowed.includes(value));
}

export function sceneInputValue(a, key, config = {}) {
  return isPresetSceneText(a, key, config) ? '' : sceneTextValues(a, key).join('；');
}

export function sceneTextValue(a, key, config = {}) {
  const values = sceneTextValues(a, key);
  if (!values.length) return '';
  if (!isPresetSceneText(a, key, config)) return values.join('；');
  const list = values.join('、');
  if (key === 'pains') return `当前主要痛点是${list}，希望优先改善这一环节。`;
  if (key === 'inputs') return `需要用到${list}等资料。`;
  if (key === 'actions') return `希望 AI 能${list}，并保留必要的人工确认。`;
  if (key === 'outputs') return `希望产出${list}，由填写人复核后使用。`;
  return values.join('；');
}

export function proposal(a) {
  const painText = sceneTextValue(a, 'pains');
  const inputText = sceneTextValue(a, 'inputs');
  const outputText = sceneTextValue(a, 'outputs');
  const rawAction = a.actions.join('、');
  const actionTitle = rawAction
    .replace(/^希望 AI 能/, '')
    .replace(/，并保留必要的人工确认。?$/, '')
    .slice(0, 30);
  return {
    title: a.name + ' · ' + actionTitle,
    problem: painText || `${a.name}中存在${a.pains.join('、')}，希望改善${a.goal || '当前工作效率'}。`,
    input: inputText || a.inputs.join('、'),
    output: outputText || a.outputs.join('、'),
    acceptance: '对照原始资料抽查输出，由本人复核并记录' + (a.goal || '改善效果')
  };
}
export function direction(a) {
  if (a.risk === '涉及' || a.production === '是') return '风险专项评估';
  if (a.risk === '不确定' || a.production === '不确定') return '待补充调研';
  if (!['不涉及', '否'].includes(a.risk) || !['不涉及', '否'].includes(a.production)) return '待补充调研';
  if (a.access && a.access !== '直接获取') return '数据准备';
  if (!a.access || !a.rule) return '待补充调研';
  if (a.actions.some((value) => value.includes('尚不明确'))) return '待补充调研';
  if (a.rule === '没有' && a.pains.some((value) => value.includes('反复沟通'))) return '流程优化';
  if (a.actions.some((value) => value.includes('执行固定操作'))) {
    const multiple = a.actions.length > 1 || /、/.test(a.actions[0] || '');
    return multiple ? 'AI + 自动化' : '传统自动化';
  }
  return 'AI 辅助办公';
}
const filled = (v) => typeof v === 'string' && !!v.trim();
const list = (v) => Array.isArray(v) && v.length > 0 && v.every(filled);
export function sceneError(a) {
    if (a.production==='是' && (!filled(a.productionSystem) || !(filled(a.productionFields)||filled(a.productionApi))))
      return (a.name+' · 请填写生产系统名称，并提供字段表或接口说明');
    if (!list(a.pains) || a.pains.length > 3)
      return (a.name + ' · 请选择主要痛点');
    if (
      ![a.inputs, a.actions, a.outputs].every(list) ||
      a.actions.length > 3 ||
      (a.access && !dataChoices.includes(a.access)) ||
      (a.rule && !rules.includes(a.rule)) ||
      (a.risk && !risks.includes(a.risk)) ||
      (a.production && !['是', '否', '不确定'].includes(a.production)) ||
      (a.risk === '涉及' && !list(a.sensitiveTypes)) ||
      (a.benefit && !benefits.includes(a.benefit)) ||
      (a.card && (!a.response || verified(a)) &&
        !['title', 'problem', 'input', 'output', 'acceptance'].every((k) =>
          filled(a.card[k])
        ))
    )
      return (a.name + ' · 请补全场景问题');
    return '';
}
export function issues(s) {
  const errors = Array.from({ length: 6 }, () => []);
  if (
    ![s.name, s.employeeNo, s.department, s.role].every(filled) ||
    !(s.config.usage || usage).includes(s.usage)
  )
    errors[0].push('请填写工号、姓名、部门、岗位和 AI 使用频率');
  const items = active(s),
    selected = focus(s);
  const workItems = Array.isArray(s.workItems) ? s.workItems : [];
  const newFlowReady = workItems.some((item) => filled(item?.title));
  const legacyReady = !workItems.length && !!String(s.positioning || '').trim() && (s.duties || []).length > 0;
  if (!newFlowReady && !legacyReady)
    errors[1].push(workItems.length ? '请至少保留 1 条有名称的工作事项' : '请填写日常工作与具体事项，并先用 AI 拆出工作事项');
  if (!items.length) errors[2].push('请至少纳入一项工作');
  for (const a of items) {
    if (a.checked && (a.source === '待核定' ? !filled(a.reason) : !workload(a, s.config)))
      errors[2].push(a.name + ' · 请修改工时或补充待核定原因');
  }
  for (const a of selected) {
    const error = sceneError(a);
    if (error) errors[3].push(error);
    else if (!statuses.includes(a.response)) errors[3].push(a.name + ' · 请补全改善场景');
  }
  errors[4].push(...aiScenarioIssues(s));

  return errors;
}
export function warnings(s) {
  const out = [];
  if (total(s) > s.config.days * s.config.hours) out.push('年工时超过配置容量，请核对是否重复');
  for (const a of active(s)) {
    if (!confirmedHours(a, s.config)) out.push(a.name + ' · 工时待核定');
    else if (a.minutes > 720 || workload(a, s.config) > s.config.days * s.config.hours)
      out.push(a.name + ' · 请复核耗时单位');
    if (
      a.focus &&
      (a.access !== '直接获取' ||
        a.risk !== '不涉及' ||
        a.production !== '否' ||
        a.response === '待沟通' ||
        a.benefit === '无法判断')
    )
      out.push(a.name + ' · 需复核数据、风险或收益');
  }
  return out;
}
export function newActivity(id, duty, name) {
  return {
    id,
    duty,
    name,
    included: true,
    unit: '每月',
    count: '',
    minutes: '',
    people: 1,
    projects: 1,
    source: '本人估算',
    checked: false,
    focus: false,
    pains: [],
    inputs: [],
    steps: [],
    actions: [],
    outputs: [],
    sensitiveTypes: []
  };
}
