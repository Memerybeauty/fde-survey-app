export const aiScenarioUseOptions = ['有', '无'];
export const aiScenarioStatuses = ['稳定使用', '试点使用', '阶段性使用'];
export const aiScenarioScopes = ['本人', '团队', '跨部门', '全公司'];
export const aiScenarioFrequencies = ['每天', '每周', '每月', '不定期'];
export const aiScenarioSopOptions = ['有完整 SOP', '有部分 SOP', '没有 SOP', '不清楚'];
export const aiProductForms = [
  '对话助手 / 问答',
  '办公助手 / Copilot',
  '工作流 / 自动化',
  'RPA + AI',
  '专用模型 / 算法',
  '自研应用 / 平台',
  '第三方 SaaS',
  '其他'
];
export const aiPrimaryProductForms = [
  '对话助手 / 问答',
  '办公助手 / Copilot',
  '智能体（Agent）',
  '工作流 / 自动化',
  'RPA + AI',
  '专用模型 / 算法',
  '自研应用 / 平台',
  '第三方 SaaS',
  '其他'
];
export const aiAgentModes = ['问答或建议辅助', '调用工具执行', '多步骤自主执行', '不确定'];
export const aiTriStates = ['是', '否', '不确定'];
export const aiIntegrationModes = [
  '系统原生功能',
  '插件 / 侧边栏 / 浮窗',
  'API 接口',
  '数据同步 / 批处理',
  '独立客户端',
  '硬件接口',
  '其他',
  '不确定'
];

export const scenarioTextFields = [
  'name', 'status', 'content', 'scope', 'frequency', 'linkedActivityId',
  'hasSop', 'sopName', 'sopSteps', 'primaryForm', 'productOther', 'isAgent', 'agentMode',
  'hardwareSoftware', 'hardwareDetails', 'embeddedInSystem', 'embeddedSystems',
  'integrationMode', 'toolPlatform', 'effect', 'limitations'
];

export function newAiScenario(id = 'sc_' + crypto.randomUUID()) {
  return {
    id,
    name: '',
    status: '',
    content: '',
    scope: '',
    frequency: '',
    linkedActivityId: '',
    hasSop: '不清楚',
    sopName: '',
    sopSteps: '',
    primaryForm: '',
    secondaryForms: [],
    productForms: [],
    productOther: '',
    isAgent: '',
    agentMode: '',
    hardwareSoftware: '不确定',
    hardwareDetails: '',
    embeddedInSystem: '不确定',
    embeddedSystems: '',
    integrationMode: '',
    toolPlatform: '',
    effect: '',
    limitations: ''
  };
}

const filled = (value) => typeof value === 'string' && !!value.trim();
const oneOf = (value, options) => options.includes(value);
const hasDetailedSop = (value) => value === '有完整 SOP' || value === '有部分 SOP';

export function scenarioError(scenario = {}) {
  scenario ||= {};
  const primaryForm = scenario.primaryForm || scenario.productForms?.[0] || '';
  const secondaryForms = scenario.secondaryForms || scenario.productForms?.slice(1) || [];
  const allForms = [primaryForm, ...secondaryForms].filter(Boolean);
  const agent = primaryForm === '智能体（Agent）' || scenario.isAgent === '是';
  if (!filled(scenario.name)) return '场景名称不能为空';
  if (!oneOf(scenario.status, aiScenarioStatuses)) return `${scenario.name} · 请选择使用状态`;
  if (!filled(scenario.content)) return `${scenario.name} · 请说明场景内容`;
  if (!oneOf(scenario.hasSop, aiScenarioSopOptions)) return `${scenario.name} · 请选择是否有 SOP`;
  if (hasDetailedSop(scenario.hasSop) && !filled(scenario.sopName) && !filled(scenario.sopSteps))
    return `${scenario.name} · 请填写 SOP 名称或关键步骤`;
  if (!primaryForm) return `${scenario.name} · 请选择主要产品形态`;
  if (!oneOf(primaryForm, aiPrimaryProductForms)) return `${scenario.name} · 主要产品形态选项无效`;
  if (!Array.isArray(secondaryForms) || !secondaryForms.every((value) => oneOf(value, aiProductForms)))
    return `${scenario.name} · 产品形态选项无效`;
  if (allForms.includes('其他') && !filled(scenario.productOther))
    return `${scenario.name} · 请补充其他产品形态`;
  if (agent && !oneOf(scenario.agentMode, aiAgentModes))
    return `${scenario.name} · 请选择智能体工作方式`;
  if (!oneOf(scenario.hardwareSoftware, aiTriStates))
    return `${scenario.name} · 请选择是否软硬件结合`;
  if (scenario.hardwareSoftware === '是' && !filled(scenario.hardwareDetails))
    return `${scenario.name} · 请说明软硬件组成`;
  if (!oneOf(scenario.embeddedInSystem, aiTriStates))
    return `${scenario.name} · 请选择是否嵌入业务系统`;
  if (scenario.embeddedInSystem === '是' && !filled(scenario.embeddedSystems))
    return `${scenario.name} · 请填写嵌入的业务系统`;
  if (scenario.embeddedInSystem === '是' && !oneOf(scenario.integrationMode, aiIntegrationModes))
    return `${scenario.name} · 请选择系统集成方式`;
  return '';
}

export function aiScenarioIssues(form = {}) {
  const use = form.aiScenarioUse;
  if (!oneOf(use, aiScenarioUseOptions)) return ['请选择当前是否有正在使用的 AI 场景'];
  if (use === '无') return [];
  const scenarios = Array.isArray(form.aiScenarios) ? form.aiScenarios : [];
  if (!scenarios.length) return ['已选择有在用 AI 场景，请至少添加 1 项'];
  return scenarios.map((scenario) => scenarioError(scenario || {})).filter(Boolean);
}

export function aiScenarioProgress(form = {}) {
  return aiScenarioIssues(form).length === 0;
}

export function isAiScenarioListShape(value) {
  return Array.isArray(value) && value.every((scenario) =>
    scenario && typeof scenario === 'object' && !Array.isArray(scenario) &&
    typeof scenario.id === 'string' &&
    scenarioTextFields.every((key) => scenario[key] === undefined || typeof scenario[key] === 'string') &&
    Array.isArray(scenario.productForms) && scenario.productForms.every((item) => typeof item === 'string') &&
    (scenario.secondaryForms === undefined ||
      (Array.isArray(scenario.secondaryForms) && scenario.secondaryForms.every((item) => typeof item === 'string')))
  );
}
