export const aiScenarioUseOptions = ['有', '无'];
export const aiScenarioStatuses = ['稳定使用', '试点使用', '阶段性使用'];
export const aiScenarioSopOptions = ['有完整 SOP', '有部分 SOP', '没有 SOP', '不清楚'];
export const aiAgentModes = ['问答或建议辅助', '调用工具执行', '多步骤自主执行', '不确定'];
export const aiTriStates = ['是', '否', '不确定'];

export const scenarioTextFields = [
  'name',
  'status',
  'content',
  'hasSop',
  'isAgent',
  'agentMode',
  'isSkill',
  'hardwareSoftware',
  'hardwareDetails',
  'embeddedInSystem'
];

export function newAiScenario(id = 'sc_' + crypto.randomUUID()) {
  return {
    id,
    name: '',
    status: '',
    content: '',
    hasSop: '不清楚',
    isAgent: '不确定',
    agentMode: '',
    isSkill: '不确定',
    hardwareSoftware: '不确定',
    hardwareDetails: '',
    embeddedInSystem: '不确定'
  };
}

const filled = (value) => typeof value === 'string' && !!value.trim();
const oneOf = (value, options) => options.includes(value);

export function scenarioError(scenario = {}) {
  scenario ||= {};
  if (!filled(scenario.name)) return '场景名称不能为空';
  if (!oneOf(scenario.status, aiScenarioStatuses)) return `${scenario.name} · 请选择使用状态`;
  if (!filled(scenario.content)) return `${scenario.name} · 请说明场景内容`;
  if (!oneOf(scenario.hasSop, aiScenarioSopOptions)) return `${scenario.name} · 请选择是否有 SOP`;
  if (!oneOf(scenario.isAgent, aiTriStates)) return `${scenario.name} · 请选择是否为智能体`;
  if (scenario.isAgent === '是' && !oneOf(scenario.agentMode, aiAgentModes))
    return `${scenario.name} · 请选择智能体工作方式`;
  if (!oneOf(scenario.isSkill, aiTriStates)) return `${scenario.name} · 请选择是否为 Skill`;
  if (!oneOf(scenario.hardwareSoftware, aiTriStates)) return `${scenario.name} · 请选择是否软硬件结合`;
  if (scenario.hardwareSoftware === '是' && !filled(scenario.hardwareDetails))
    return `${scenario.name} · 请说明软硬件组成`;
  if (!oneOf(scenario.embeddedInSystem, aiTriStates)) return `${scenario.name} · 请选择是否嵌入业务系统`;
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
    scenarioTextFields.every((key) => scenario[key] === undefined || typeof scenario[key] === 'string')
  );
}
