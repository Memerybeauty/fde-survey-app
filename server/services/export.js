const md = (value) => String(value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');
const cell = (value) => {
  let output = String(value ?? '');
  if (typeof value === 'string' && /^\s*[=+@-]/.test(output)) output = "'" + output;
  return /[",\r\n]/.test(output) ? '"' + output.replace(/"/g, '""') + '"' : output;
};
const csv = (rows) => '\ufeff' + rows.map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';

function workItemNames(agg, activity) {
  const map = new Map((agg.form?.workItems || []).map((item) => [item.id, item.title || '']));
  const ids = Array.isArray(activity?.workItemIds) && activity.workItemIds.length
    ? activity.workItemIds
    : activity?.duty ? [activity.duty] : [];
  return ids.map((id) => map.get(id)).filter(Boolean);
}

function requirementRows(agg) {
  const activities = new Map((agg.activities || []).map((activity) => [activity.id, activity]));
  return (agg.requirements || []).map((requirement) => {
    const activity = activities.get(requirement.activityId);
    return [
      requirement.code,
      requirement.focusCard ? '重点场景' : requirement.complete ? '完整需求' : '待补齐',
      requirement.name || '',
      requirement.focusCard ? '重点场景' : '独立需求',
      requirement.activityName || '',
      requirement.hasSop || '不确定',
      requirement.problem || '',
      requirement.input || '',
      requirement.output || '',
      requirement.acceptance || '',
      activity ? workItemNames(agg, activity) : []
    ];
  });
}

export function buildMarkdown(agg) {
  const profile = agg.profile;
  const metrics = agg.metrics;
  const nowText = new Date().toLocaleString('zh-CN', { hour12: false });
  const workItems = Array.isArray(agg.form?.workItems) ? agg.form.workItems : [];
  const activities = agg.activities || [];
  const scenarios = agg.form?.aiScenarioUse === '有' ? agg.form?.aiScenarios || [] : [];
  const lines = [];

  lines.push('# 九典 AI 业务调研（V3）· 岗位调研报告', '');
  lines.push(`> 调研编号：\`${agg.id}\` ｜ 状态：${agg.status === 'submitted' ? '已提交' : '草稿'} ｜ 导出时间：${nowText}`, '');

  lines.push('## 一、填写人与岗位', '');
  lines.push('| 项目 | 内容 |', '| --- | --- |');
  lines.push(`| 工号 | ${md(profile.employeeNo)} |`);
  lines.push(`| 姓名 | ${md(profile.name)} |`);
  lines.push(`| 部门 | ${md(profile.department)} |`);
  lines.push(`| 岗位 | ${md(profile.role)} |`);
  lines.push(`| 填写日期 | ${md(profile.surveyDate || '—')} |`);
  lines.push(`| AI 使用频率 | ${md(agg.form?.usage || '—')} |`);
  lines.push(`| AI 工具 | ${md((profile.aiTools || []).join('、') || '—')} |`);
  lines.push(`| 使用模型 | ${md((profile.models || []).join('、') || '—')} |`);
  lines.push(`| 日常工作与具体事项 | ${md(profile.summary || '—')} |`, '');

  lines.push('## 二、工作事项', '');
  lines.push('| # | 工作事项 | 具体操作 | 原文依据 |', '| --- | --- | --- | --- |');
  if (workItems.length) {
    workItems.forEach((item, index) => {
      lines.push(`| ${String(index + 1).padStart(2, '0')} | ${md(item.title)} | ${md(item.description || '—')} | ${md(item.sourceQuote || '—')} |`);
    });
  } else {
    lines.push('| — | — | — | — |');
  }
  lines.push('');

  lines.push('## 三、盘点概览', '');
  lines.push('| 指标 | 数值 |', '| --- | --- |');
  lines.push(`| 业务活动（全部 / 已纳入 / 希望改善） | ${metrics.totalActivities} / ${metrics.includedCount} / ${metrics.focusCount} 条 |`);
  lines.push(`| 预计年工时合计（已纳入且已填工时） | ${Number(metrics.totalAnnualHours || 0).toFixed(1)} h / 年 |`);
  lines.push(`| 预计耗时未填（选填） | ${activities.filter((activity) => activity.included && !activity.hoursFilled).length} 条 |`);
  lines.push(`| AI 需求 | ${metrics.requirementCount} 条（完整 ${metrics.completeRequirementCount} 条） |`);
  lines.push(`| 在用 AI 场景 | ${scenarios.length} 项 |`, '');

  lines.push('## 四、业务活动矩阵', '');
  for (const activity of activities) {
    const focus = agg.form?.activities?.find((item) => item.id === activity.id)?.focus;
    lines.push(`- ${activity.included ? '已纳入' : '未纳入'}${focus ? ' · 希望改善' : ''}：${md(activity.name)}；交付物：${md(activity.deliverable || '—')}；预计年工时：${activity.hoursFilled ? Number(activity.annualHours).toFixed(1) + ' h' : '未填'}`);
  }
  lines.push('');

  lines.push('## 五、明确的 AI 需求', '');
  const requirements = agg.requirements || [];
  if (requirements.length) {
    requirements.forEach((requirement) => {
      lines.push(`### ${requirement.code || ''} ${requirement.name || '（未命名需求）'}`, '');
      lines.push(`- 需求来源：${requirement.focusCard ? '重点场景' : '独立需求'}`);
      lines.push(`- 关联活动：${requirement.activityName || '未关联活动'}`);
      lines.push(`- 是否有 SOP：${requirement.hasSop || '不确定'}`);
      lines.push(`- 完整性：${requirement.complete ? '完整' : requirement.threeReady ? '缺需求名称' : '待补齐'}`);
      lines.push(`- 现有流程、痛点和目标：${requirement.problem || '—'}`);
      lines.push(`- 输入资料及来源：${requirement.input || '—'}`);
      lines.push(`- 输出成果及使用人：${requirement.output || '—'}`);
      lines.push(`- 验收标准、预期收益与人工复核：${requirement.acceptance || '—'}`, '');
    });
  } else {
    lines.push('_暂无 AI 需求。_', '');
  }

  lines.push('## 六、在用 AI 场景', '');
  if (agg.form?.aiScenarioUse === '无') {
    lines.push('填写人已确认当前暂无投入实际使用的 AI 场景。', '');
  } else if (scenarios.length) {
    scenarios.forEach((item, index) => {
      lines.push(`### AI-${String(index + 1).padStart(2, '0')} ${item.name || '（未命名场景）'}`, '');
      lines.push(`- 使用状态：${item.status || '—'}`);
      lines.push(`- 场景内容：${item.content || '—'}`);
      lines.push(`- 是否有 SOP：${item.hasSop || '—'}`);
      lines.push(`- 是否智能体：${item.isAgent || '—'}${item.agentMode ? `；工作方式：${item.agentMode}` : ''}`);
      lines.push(`- 是否 Skill：${item.isSkill || '—'}`);
      lines.push(`- 是否软硬件结合：${item.hardwareSoftware || '—'}${item.hardwareDetails ? `；组成：${item.hardwareDetails}` : ''}`);
      lines.push(`- 是否嵌入业务系统：${item.embeddedInSystem || '—'}`, '');
    });
  } else {
    lines.push('_尚未填写在用 AI 场景。_', '');
  }

  lines.push('## 附录 A：全部业务活动清单', '');
  lines.push('| # | 业务活动 | 工作内容描述 | 主要交付成果 | 纳入 | 希望改善 | 预计年工时 | 来源工作事项 |', '| --- | --- | --- | --- | --- | --- | --- | --- |');
  activities.forEach((activity, index) => {
    const focus = agg.form?.activities?.find((item) => item.id === activity.id)?.focus;
    lines.push(`| ${index + 1} | ${md(activity.name)} | ${md(activity.description)} | ${md(activity.deliverable || '—')} | ${activity.included ? '是' : '否'} | ${focus ? '是' : '否'} | ${activity.hoursFilled ? Number(activity.annualHours).toFixed(1) + ' h' : '未填'} | ${md(workItemNames(agg, activity).join('、') || '—')} |`);
  });
  lines.push('');

  lines.push('## 附录 B：口径说明', '');
  lines.push('- 预计年工时 = 月发生次数 × 单次耗时（分钟） ÷ 60 × 12。V3 统一按本人投入计算。');
  lines.push('- 未填写预计耗时的已纳入活动不冒充 0，汇总中单独标明为未填。');
  lines.push('- AI 需求包含重点场景形成的需求和独立新增需求；重点场景必须具备痛点、资料、AI 动作、预期结果和 SOP 判断。');
  lines.push('');
  return lines.join('\n');
}

function activityRows(agg) {
  return (agg.activities || []).map((activity, index) => {
    const focus = agg.form?.activities?.find((item) => item.id === activity.id)?.focus;
    return [
      index + 1,
      activity.name,
      activity.description,
      activity.deliverable,
      activity.included ? '是' : '否',
      focus ? '是' : '否',
      activity.monthlyCount ?? '',
      activity.minutes ?? '',
      activity.hoursFilled ? Number(activity.annualHours).toFixed(1) : '',
      activity.hoursFilled ? '是' : '否',
      activity.aiGenerated ? '是' : '否',
      workItemNames(agg, activity)
    ];
  });
}

function activitiesTable(agg) {
  return {
    headers: ['序号', '业务活动', '工作内容描述', '主要交付成果', '纳入盘点', '希望改善', '月发生次数', '单次耗时(分)', '预计年工时(h)', '工时是否已填', 'AI 生成', '来源工作事项'],
    rows: activityRows(agg)
  };
}

export function buildActivitiesCsv(agg) {
  const { headers, rows } = activitiesTable(agg);
  return csv([headers, ...rows]);
}

function requirementsTable(agg) {
  return {
    headers: ['编号', '需求状态', '需求名称', '需求来源', '关联活动', '是否有 SOP', '现有流程、痛点和目标', '输入资料及来源', '输出成果及使用人', '验收标准、预期收益与人工复核', '来源工作事项'],
    rows: requirementRows(agg)
  };
}

export function buildRequirementsCsv(agg) {
  const { headers, rows } = requirementsTable(agg);
  return csv([headers, ...rows]);
}

function aiScenariosTable(agg) {
  const items = agg.form?.aiScenarioUse === '有' ? agg.form?.aiScenarios || [] : [];
  const rows = items.length
    ? items.map((item, index) => [
      '有',
      index + 1,
      item.name,
      item.status,
      item.content,
      item.hasSop,
      item.isAgent,
      item.agentMode,
      item.isSkill,
      item.hardwareSoftware,
      item.hardwareDetails,
      item.embeddedInSystem
    ])
    : [['', '', '', '', '', '', '', '', '', '', '', '']];
  return {
    headers: ['是否有在用场景', '场景序号', '场景名称', '使用状态', '场景内容', '是否有 SOP', '是否智能体', '智能体工作方式', '是否 Skill', '是否软硬件结合', '软硬件组成', '是否嵌入业务系统'],
    rows
  };
}

export function buildAiScenariosCsv(agg) {
  const { headers, rows } = aiScenariosTable(agg);
  return csv([headers, ...rows]);
}

export function exportFilename(agg, ext) {
  const safeName = (agg.profile.name || '未命名').replace(/[\\/:*?"<>|\s]+/g, '');
  const role = (agg.profile.role || '岗位').replace(/[\\/:*?"<>|\s]+/g, '');
  return `FDE调研_${safeName}_${role}_${agg.id.slice(-6)}.${ext}`;
}

function summaryTable(agg) {
  const metrics = agg.metrics;
  const profile = agg.profile;
  return {
    headers: ['提交时间', '更新时间', 'AI 使用频率', 'AI 工具', '模型', '业务活动总数', '已纳入', '预计年工时(h)', '工时未填', 'AI 需求数', '完整需求数', '在用 AI 场景数', '科室', '批次', '填写秒数'],
    rows: [[
      agg.submittedAt,
      agg.updatedAt,
      agg.form?.usage || '',
      (profile.aiTools || []).join('、'),
      (profile.models || []).join('、'),
      metrics.totalActivities,
      metrics.includedCount,
      Number(metrics.totalAnnualHours || 0).toFixed(1),
      (agg.form?.activities || []).filter((activity) => activity.included && !activity.hoursFilled).length,
      metrics.requirementCount,
      metrics.completeRequirementCount,
      agg.form?.aiScenarioUse === '有' ? (agg.form?.aiScenarios || []).length : 0,
      agg.form?.section || '',
      agg.form?.batch || '',
      agg.form?.seconds || ''
    ]]
  };
}

export function buildAnalysisCsv(surveys, format) {
  const table = { summary: summaryTable, activities: activitiesTable, requirements: requirementsTable, aiScenarios: aiScenariosTable }[format];
  const output = [];
  for (const agg of surveys) {
    const { headers, rows } = table(agg);
    if (!output.length) output.push(['调研编号', '状态', '填写日期', '工号', '姓名', '部门', '岗位', ...headers]);
    const profile = agg.profile;
    const prefix = [agg.id, agg.form?.status, profile.surveyDate, profile.employeeNo, profile.name, profile.department, profile.role];
    for (const row of rows) output.push([...prefix, ...row]);
  }
  return output.length ? csv(output) : null;
}
