import { hasDemand } from '../../public/js/requirement-content.js';
import { verified } from '../../public/js/model.js';

const round1 = (n) => Math.round(Number(n || 0) * 10) / 10;
const text = (value) => String(value || '').trim();

export function analyze(surveys) {
  const tabs = {
    调研概览: [['指标', '结果']],
    人员画像: [['调研编号', '批次', '部门', '科室', '岗位', '工号', '姓名', '状态', 'AI 使用频率', 'AI 工具', '使用模型', '填写秒数', '各阶段秒数', '提交时间']],
    工作事项: [['调研编号', '工作事项编号', '工作事项', '具体操作', '原文依据', '关联业务活动']],
    业务活动明细: [['调研编号', '活动编号', '业务活动', '工作内容描述', '主要交付成果', '纳入盘点', '希望改善', '月发生次数', '单次耗时(分)', '预计年工时', '工时是否已填', 'AI 生成', '来源工作事项', '是否关联需求']],
    工作量分析: [['调研编号', '岗位', '姓名', '纳入项', '已填工时项', '未填工时项', '预计年工时合计', '年度容量(h)', '工时占比%', '重点改善项']],
    业务痛点: [['调研编号', '活动编号', '活动', '痛点描述']],
    AI需求池: [['调研编号', '活动编号', '需求状态', '名称', '问题', '输入', '输出', '验收', '是否有 SOP', '需求来源', '来源工作事项', '关联活动']],
    在用AI场景: [['调研编号', '是否有在用场景', '场景序号', '场景名称', '使用状态', '场景内容', '是否有 SOP', '是否智能体', '智能体工作方式', '是否 Skill', '是否软硬件结合', '软硬件组成', '是否嵌入业务系统']],
    待补充事项: [['调研编号', '岗位', '待补充或核对内容']],
    指标口径: [
      ['指标', '说明'],
      ['预计年工时', '月发生次数 × 单次耗时（分钟） ÷ 60 × 12。V3 不再采集参与人数，统一按本人投入计算。'],
      ['纳入活动', '填写人确认纳入本人实际工作盘点的业务活动；未纳入活动不进入工作量合计和 AI 需求池。'],
      ['AI 需求', '包含重点活动形成的需求和独立新增需求；重点活动必须有痛点、资料、AI 动作和预期结果。'],
      ['在用 AI 场景', '只统计已经投入实际使用的场景；同一调研可记录多个场景。'],
      ['AI 机会评估', '由 DeepSeek 基于 V3 活动内容、四段需求描述和工时独立评分；模型结果仅用于初筛，需人工复核。'],
      ['填写时间', '前台可见且近期有操作的累计时间，隐藏页面及连续无操作超过 90 秒后的时段不计。']
    ]
  };

  const timed = surveys.filter((survey) => survey.seconds > 0);
  let submittedActivityCount = 0;
  let submittedHourTotal = 0;
  let submittedCompleteRequirements = 0;
  let submittedAdoptedScenarios = 0;

  for (const survey of surveys) {
    const id = survey.id;
    const activities = Array.isArray(survey.activities) ? survey.activities : [];
    const workItems = Array.isArray(survey.workItems) ? survey.workItems : [];
    const workItemNames = new Map(workItems.map((item) => [item.id, item.title || '未命名工作事项']));
    const activityById = new Map(activities.map((activity) => [activity.id, activity]));
    const included = activities.filter((activity) => activity.included);
    const focus = included.filter((activity) => activity.focus);
    const activityWorkItems = (activity) => {
      const ids = Array.isArray(activity.workItemIds) && activity.workItemIds.length
        ? activity.workItemIds
        : activity.duty ? [activity.duty] : [];
      return ids.map((itemId) => workItemNames.get(itemId)).filter(Boolean);
    };

    tabs.人员画像.push([
      id,
      survey.batch || '',
      survey.department || '',
      survey.section || '',
      survey.role || '',
      survey.employeeNo || '',
      survey.name || '',
      survey.status || '',
      survey.usage || '',
      Array.isArray(survey.aiTools) ? survey.aiTools : [],
      Array.isArray(survey.models) ? survey.models : [],
      survey.seconds || 0,
      Array.isArray(survey.times) ? survey.times : [],
      survey.submittedAt || ''
    ]);

    for (const item of workItems) {
      const linked = activities
        .filter((activity) => (activity.workItemIds || []).includes(item.id) || activity.duty === item.id)
        .map((activity) => activity.name)
        .filter(Boolean);
      tabs.工作事项.push([
        id,
        item.id,
        item.title || '',
        item.description || '',
        item.sourceQuote || '',
        linked
      ]);
    }

    for (const activity of activities) {
      const sourceItems = activityWorkItems(activity);
      const linkedRequirement = (survey.requirements || []).some((requirement) => requirement.activityId === activity.id) || !!activity.focus;
      tabs.业务活动明细.push([
        id,
        activity.id,
        activity.name || '',
        activity.description || '',
        activity.deliverable || '',
        activity.included ? '是' : '否',
        activity.focus ? '是' : '否',
        activity.monthlyCount ?? '',
        activity.minutes ?? '',
        activity.hoursFilled ? round1(activity.annualHours) : '',
        activity.hoursFilled ? '是' : '否',
        activity.aiGenerated ? '是' : '否',
        sourceItems,
        linkedRequirement ? '是' : '否'
      ]);
    }

    const filled = included.filter((activity) => activity.hoursFilled);
    const hours = round1(filled.reduce((sum, activity) => sum + (Number(activity.annualHours) || 0), 0));
    const capacity = round1(Number(survey.config?.days || 0) * Number(survey.config?.hours || 0));
    tabs.工作量分析.push([
      id,
      survey.role || '',
      survey.name || '',
      included.length,
      filled.length,
      included.length - filled.length,
      hours,
      capacity || '',
      capacity ? round1(hours * 100 / capacity) : '',
      focus.length
    ]);
    if (survey.status === '已提交') {
      submittedActivityCount += included.length;
      submittedHourTotal += hours;
    }

    for (const activity of focus) {
      for (const pain of Array.isArray(activity.pains) ? activity.pains : []) {
        if (text(pain)) tabs.业务痛点.push([id, activity.id, activity.name || '', pain]);
      }
    }

    let requirementComplete = 0;
    for (const requirement of survey.requirements || []) {
      if (requirement.focusCard) continue;
      if (!hasDemand(requirement)) continue;
      const linked = requirement.activityId ? activityById.get(requirement.activityId) : null;
      if (requirement.complete) requirementComplete++;
      tabs.AI需求池.push([
        id,
        requirement.activityId || '',
        requirement.complete ? '完整需求' : '待补齐',
        requirement.name || '',
        requirement.problem || '',
        requirement.input || '',
        requirement.output || '',
        requirement.acceptance || '',
        requirement.hasSop || '不确定',
        '独立需求',
        linked ? activityWorkItems(linked) : [],
        requirement.activityName || linked?.name || ''
      ]);
    }

    const focusCards = new Map((survey.raw?.requirements || [])
      .filter((requirement) => requirement.focusCard)
      .map((requirement) => [requirement.activityId, requirement]));
    for (const activity of focus.filter(verified)) {
      const problem = (activity.pains || []).map(text).filter(Boolean).join('；');
      const input = (activity.inputs || []).map(text).filter(Boolean).join('；');
      const action = (activity.actions || []).map(text).filter(Boolean).join('；');
      const output = (activity.outputs || []).map(text).filter(Boolean).join('；');
      const card = focusCards.get(activity.id);
      const complete = !!(text(activity.name) && problem && input && action && output);
      if (complete) requirementComplete++;
      tabs.AI需求池.push([
        id,
        activity.id,
        activity.response || '自动生成',
        activity.name || '',
        problem,
        input,
        output,
        card?.acceptance || action,
        activity.sopStatus || card?.hasSop || '不确定',
        '重点场景',
        activityWorkItems(activity),
        activity.name || ''
      ]);
      if (!complete) tabs.待补充事项.push([id, survey.role || '', `${activity.name || '未命名活动'} · AI 需求描述待补齐`]);
    }
    if (survey.status === '已提交') submittedCompleteRequirements += requirementComplete;

    const scenarios = survey.aiScenarioUse === '有' && Array.isArray(survey.aiScenarios) ? survey.aiScenarios : [];
    if (survey.aiScenarioUse === '有' && scenarios.length) {
      scenarios.forEach((scenario, index) => {
        tabs.在用AI场景.push([
          id,
          '有',
          index + 1,
          scenario.name || '',
          scenario.status || '',
          scenario.content || '',
          scenario.hasSop || '',
          scenario.isAgent || '',
          scenario.agentMode || '',
          scenario.isSkill || '',
          scenario.hardwareSoftware || '',
          scenario.hardwareDetails || '',
          scenario.embeddedInSystem || ''
        ]);
      });
      if (survey.status === '已提交') submittedAdoptedScenarios += scenarios.length;
    } else {
      tabs.在用AI场景.push([id, survey.aiScenarioUse || '', '', '', '', '', '', '', '', '', '', '', '']);
    }

    for (const activity of included) {
      if (!activity.hoursFilled) {
        tabs.待补充事项.push([id, survey.role || '', `${activity.name || '未命名活动'} · 预计耗时未填（选填）`]);
      }
    }
    for (const requirement of survey.requirements || []) {
      if (hasDemand(requirement) && !requirement.complete) {
        tabs.待补充事项.push([id, survey.role || '', `${requirement.name || requirement.code || '未命名需求'} · 需求信息待补齐`]);
      }
    }
  }

  const submitted = surveys.filter((survey) => survey.status === '已提交');
  tabs.调研概览.push(
    ['调研份数', surveys.length],
    ['去重人数', new Set(surveys.map((survey) => survey.employeeNo).filter(Boolean)).size],
    ['纳入业务活动', submittedActivityCount],
    ['预计年工时合计', submittedHourTotal.toFixed(1)],
    ['完整 AI 需求', submittedCompleteRequirements],
    ['在用 AI 场景', submittedAdoptedScenarios],
    ['平均填写分钟', timed.length ? round1(timed.reduce((sum, survey) => sum + survey.seconds, 0) / 60 / timed.length) : null]
  );

  const seconds = submitted
    .filter((survey) => survey.seconds > 0)
    .map((survey) => survey.seconds)
    .sort((a, b) => a - b);
  if (seconds.length) {
    const count = seconds.length;
    const median = (seconds[Math.floor((count - 1) / 2)] + seconds[Math.floor(count / 2)]) / 2;
    tabs.调研概览.push(
      ['提交用时中位数（分钟）', round1(median / 60)],
      ['超过20分钟的提交', seconds.filter((value) => value > 1200).length]
    );
    const stages = ['基础信息', '工作事项', '业务矩阵', 'AI 需求', '在用 AI 场景', '汇总提交'];
    stages.forEach((name, index) => {
      tabs.指标口径.push([
        name + '平均秒数',
        Math.round(submitted.reduce((sum, survey) => sum + (survey.times?.[index] || 0), 0) / count)
      ]);
    });
  }
  return tabs;
}
