import {confirmedHours} from '../../public/js/model.js';
import { THRESHOLDS } from './calc.js';

export const CHECK_LABELS = {
  hoursFilled: '工时三数已填',
  minHours: '年工时 ≥ 40 h/年',
  notSensitive: '未标记对外 / 涉敏',
  dataAccessible: '数据形态可获取',
  standardProcess: '标准流程 = 是',
  deliverable: '有主要交付成果'
};

const DATA_FORM_LABEL = { api: '系统可导出(API)', export: '可导出文件', apply: '需申请 / 走流程', none: '不可得' };

const md = v => String(v ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');
const cell = v => {
  let s = String(v ?? '');
  // Keep spreadsheet applications from interpreting free text as formulas.
  if (typeof v === 'string' && /^\s*[=+@-]/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};

export function buildMarkdown(agg) {
  const p = agg.profile;
  const nowText = new Date().toLocaleString('zh-CN', { hour12: false });
  const m = agg.metrics;

  const allTools = [...p.tools, ...p.aiTools, ...p.models];
  const L = [];
  L.push('# 九典 AI 业务调研（FDE 版）· 岗位调研报告', '');
  L.push(`> 调研编号：\`${agg.id}\` ｜ 状态：${agg.status === 'submitted' ? '已提交' : '草稿'} ｜ 导出时间：${nowText}`, '');

  L.push('## 一、填写人与岗位', '');
  L.push('| 项目 | 内容 |', '| --- | --- |');
  L.push(`| 工号 | ${md(p.employeeNo)} |`);
  L.push(`| 姓名 | ${md(p.name)} |`);
  L.push(`| 部门 | ${md(p.department)} |`);
  L.push(`| 岗位 | ${md(p.role)} |`);
  if (p.supervisor) L.push(`| 上级岗位 | ${md(p.supervisor)} |`);
  L.push(`| 填写日期 | ${md(p.surveyDate || '—')} |`);
  L.push(`| 一句话岗位说明 | ${md(p.summary || '—')} |`);
  L.push(`| 工具与模型现状 | 办公工具：${md(p.tools.join('、') || '—')}；AI 工具：${md(p.aiTools.join('、') || '—')}；使用模型：${md(p.models.join('、') || '—')}（共 ${allTools.length} 项） |`, '');

  const workItems = Array.isArray(agg.form?.workItems) ? agg.form.workItems : [];
  if (workItems.length) {
    L.push('## 二、工作事项', '');
    L.push('| # | 工作事项 | 说明 | 原文依据 |', '| --- | --- | --- | --- |');
    workItems.forEach((item, i) => L.push(`| ${String(i + 1).padStart(2, '0')} | ${md(item.title)} | ${md(item.description || '—')} | ${md(item.sourceQuote || '—')} |`));
  } else {
    L.push('## 二、历史岗位信息', '');
    L.push(`**岗位定位**：${agg.positioning || '—'}`, '');
    L.push('| # | 职责 | 职责说明 | 关键交付物 |', '| --- | --- | --- | --- |');
    if (agg.duties.length) {
      agg.duties.forEach((d, i) => L.push(`| ${String(i + 1).padStart(2, '0')} | ${md(d.name)} | ${md(d.desc)} | ${md(d.deliverable)} |`));
    } else {
      L.push('| — | — | — | — |');
    }
  }
  L.push('');

  L.push('## 三、盘点概览', '');
  L.push('| 指标 | 数值 |', '| --- | --- |');
  L.push(`| 已盘点的业务活动（全部 / 已纳入） | ${m.totalActivities} / ${m.includedCount} 条 |`);
  L.push(`| 进入候选的 AI 场景 | ${m.candidateCount} 条 |`);
  L.push(`| 年工时上界合计（已纳入） | ${m.totalAnnualHours.toFixed(1)} h / 年 |`);
  L.push(`| 待补全工时的活动 | ${m.pendingCount} 条 |`);
  L.push(`| 明确的 AI 需求 | ${m.requirementCount} 条（三件事写齐 ${m.completeRequirementCount} 条） |`, '');

  L.push('## 四、业务矩阵概览', '');
  L.push('全部活动及未纳入事项见附录 A。', '');
  for (const a of agg.form?.activities || []) {
    if (a.focus) L.push(`- 希望改善：${md(a.name)} · ${md(a.pains.join('、'))} · ${md(a.level)}`);
  }
  L.push('');
  L.push('## 五、明确的 AI 需求', '');
  if (agg.requirements.length) {
    agg.requirements.forEach(r => {
      L.push(`### ${r.code} ${r.name || '（未命名需求）'}`, '');
      L.push(`- 关联活动：${r.activityName || '未关联活动'}`);
      L.push(`- 是否有 SOP：${r.hasSop || '不确定'}`);
      L.push(`- 完整性：${r.complete ? '三件事已写齐' : r.threeReady ? '三件事已写齐（缺需求名称）' : '三件事待补齐'}`);
      L.push(`- ① 要解决的问题：${r.problem || '—'}`);
      L.push(`- ② 输入：${r.input || '—'}`);
      L.push(`- ③ 输出：${r.output || '—'}`);
      L.push(`- 验收标准：${r.acceptance || '—'}`);
      if (r.refCase) L.push(`- 参考案例：${r.refCase.t || '—'}（相似度 ${r.refCase.rel || '—'} · ${r.refCase.ratio ?? '—'}）${r.refCase.src ? ` — ${r.refCase.src}` : ''}`);
      L.push('');
    });
  } else {
    L.push('_暂无 AI 需求。_', '');
  }

  L.push('## 六、在用 AI 场景', '');
  const adopted = agg.form?.aiScenarios || [];
  if (agg.form?.aiScenarioUse === '无') {
    L.push(`当前暂无在用 AI 场景。${agg.form.noAiScenarioNote ? ` 说明：${agg.form.noAiScenarioNote}` : ''}`, '');
  } else if (adopted.length) {
    adopted.forEach((item, i) => {
      const linked = agg.activities.find((a) => a.id === item.linkedActivityId)?.name;
      L.push(`### AI-${String(i + 1).padStart(2, '0')} ${item.name || '（未命名场景）'}`, '');
      L.push(`- 使用状态：${item.status || '—'}`);
      L.push(`- 场景内容：${item.content || '—'}`);
      L.push(`- 使用范围 / 频率：${item.scope || '—'} / ${item.frequency || '—'}`);
      L.push(`- 关联已盘点活动：${linked || '未关联'}`);
      L.push(`- 是否有 SOP：${item.hasSop || '—'}${item.sopName ? `；名称：${item.sopName}` : ''}${item.sopSteps ? `；关键步骤：${item.sopSteps}` : ''}`);
      if (item.productForms?.length || item.productOther)
        L.push(`- 产品形态：${item.productForms?.join('、') || '—'}${item.productOther ? `（${item.productOther}）` : ''}`);
      L.push(`- 是否智能体：${item.isAgent || '—'}${item.agentMode ? `；工作方式：${item.agentMode}` : ''}`);
      L.push(`- 是否 Skill：${item.isSkill || '—'}`);
      L.push(`- 是否软硬件结合：${item.hardwareSoftware || '—'}${item.hardwareDetails ? `；组成：${item.hardwareDetails}` : ''}`);
      L.push(`- 是否嵌入业务系统：${item.embeddedInSystem || '—'}${item.embeddedSystems ? `；系统：${item.embeddedSystems}` : ''}${item.integrationMode ? `；集成方式：${item.integrationMode}` : ''}`);
      L.push(`- 工具 / 模型 / 平台：${item.toolPlatform || '—'}`);
      L.push(`- 实际效果：${item.effect || '—'}`);
      L.push(`- 问题与限制：${item.limitations || '—'}`, '');
    });
  } else {
    L.push('_尚未填写在用 AI 场景。_', '');
  }

  L.push('## 附录 A：全部业务活动清单', '');
  L.push('| # | 业务活动 | 类别 | 纳入盘点 | 年工时上界 | 有 SOP | 初筛结论 | 未通过项 | 建议 AI 形态 | 改善意愿 |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  agg.activities.forEach((a, i) => {
    const failed = a.failed.map(k => CHECK_LABELS[k] || k).join('、') || '—';
    L.push(`| ${i + 1} | ${md(a.name)} | ${md(a.category || '—')} | ${a.included ? '是' : '否'} | ${a.hoursFilled ? a.annualHours.toFixed(1) + ' h' : '未填'} | ${a.hasSop ? '有' : '无'} | ${a.isCandidate ? '进入候选' : '未进入候选'} | ${md(failed)} | ${md(a.suggestedForm)} | ${a.included && agg.form?.activities.find(x=>x.id===a.id)?.focus ? '希望改善' : '—'} |`);
  });
  L.push('');

  L.push('## 附录 B：口径说明', '');
  L.push(`- 年工时上界 = 月发生次数 × 单次耗时（分钟） × 参与人数 ÷ ${THRESHOLDS.monthlyWorkHours} × ${THRESHOLDS.monthsPerYear}（上界估算，全部按月折算为年）。`);
  L.push('- 初筛进入候选需六项全部通过：工时三数已填；年工时 ≥ 40 h/年；未标记对外 / 涉敏；数据形态可获取（非「不可得」）；有标准流程；有主要交付成果。');
  L.push('- 建议 AI 形态：有 SOP 且年工时 ≥ 120 h → 嵌入系统自动化；数据 / 报告 / 分析类 → 批处理 Agent；其余 → AI 助手 / 问答。');
  L.push(`- 案例匹配：本地已落地实践库（共 ${agg.reference.casesTotal} 条），主题词扩展 + 字符二元组 BM25 + 岗位先验加权；不联网、不调模型。`);
  L.push('');
  return L.join('\n');
}

function activitiesTable(agg, analysis = false) {
  const headers = ['序号', '业务活动', '业务类别', '描述', '是否纳入', '月发生次数', '单次耗时(分)', '参与人数', '年工时上界(h)', '工时是否已填', '有无 SOP', 'SOP 名称', 'SOP 类型', '标准流程', '数据形态', '是否涉敏', '外部参与人员（不含本人）', '业务对象', '使用系统', '使用数据', '主要交付成果', '频率分类', '参与部门', '工作量波动', '集中处理时段', '初筛结论', '未通过项', '建议 AI 形态', '改善意愿', 'SOP 细则'];
  const rows = agg.activities.map((a, i) => [
    i + 1, a.name, a.category, a.description, a.included ? '是' : '否',
    a.monthlyCount ?? '', a.minutes ?? '', a.people ?? '', a.hoursFilled ? a.annualHours.toFixed(1) : '',
    a.hoursFilled ? '是' : '否', a.hasSop ? '有' : '无', a.sopName, a.sopType, a.standardProcess ? '是' : '否',
    DATA_FORM_LABEL[a.dataForm] || a.dataForm, a.sensitive ? '是' : '否', a.participant, a.bizObject,
    a.systems, a.dataUsed, a.deliverable, a.freqLabel, a.participantDepartment, a.volatility, a.peak ? '是' : '否',
    a.isCandidate ? '进入候选' : '未进入候选', a.failed.map(k => CHECK_LABELS[k] || k).join('、'),
    a.suggestedForm, a.included && agg.form?.activities.find(x=>x.id===a.id)?.focus ? '希望改善' : '', a.sopSteps
  ]);
  if (analysis) {
    headers.unshift('活动编号');
    rows.forEach((row, i) => row.unshift(agg.activities[i].id));
  }
  if (!analysis) return { headers, rows };
  headers.push('周期','原始次数','年项目数','确认来源','个人已确认年工时','痛点','影响','重点场景','需求确认');
  rows.forEach((row,i)=>{
    const a=agg.form.activities[i];
    row.push(a.unit,a.count,a.unit==='每项目'?a.projects:'',a.checked?a.source:'待确认',a.included?confirmedHours(a,agg.form.config):'',a.focus?a.pains.join('、'):'',a.focus?a.level:'',a.focus?'是':'否',a.focus?a.response:'');
  });
  return { headers, rows };
}

export function buildActivitiesCsv(agg) {
  const { headers, rows } = activitiesTable(agg);
  return csv([headers, ...rows]);
}

function requirementsTable(agg, analysis = false) {
  const headers = ['编号', '需求名称', '关联活动', '是否有 SOP', '①要解决的问题', '②输入', '③输出', '验收标准', '三件事已齐', '完整性', '参考案例', '参考案例链接'];
  const rows = agg.requirements.map(r => [
    r.code, r.name, r.activityName || '', r.hasSop || '不确定', r.problem, r.input, r.output, r.acceptance,
    r.threeReady ? '是' : '否', r.complete ? '三件事已写齐' : r.threeReady ? '缺需求名称' : '待补齐',
    r.refCase?.t || '', r.refCase?.src || ''
  ]);
  if (analysis) {
    headers.unshift('活动编号');
    rows.forEach((row, i) => row.unshift(agg.requirements[i].activityId));
  }
  return { headers, rows };
}

export function buildRequirementsCsv(agg) {
  const { headers, rows } = requirementsTable(agg);
  return csv([headers, ...rows]);
}

function aiScenariosTable(agg, analysis = false) {
  const headers = [
    '是否有在用场景', '场景序号', '场景名称', '使用状态', '场景内容', '关联业务活动',
    '使用范围', '使用频率', '是否有 SOP', 'SOP 名称', 'SOP 关键步骤', '产品形态', '其他产品形态',
    '是否智能体', '是否 Skill', '智能体工作方式', '是否软硬件结合', '软硬件组成', '是否嵌入业务系统',
    '嵌入的业务系统', '系统集成方式', '工具 / 模型 / 平台', '实际效果', '问题与限制', '暂无场景说明'
  ];
  const items = agg.form?.aiScenarioUse === '有' ? agg.form?.aiScenarios || [] : [];
  const activityName = new Map((agg.activities || []).map((a) => [a.id, a.name]));
  const rows = items.length ? items.map((item, i) => [
    agg.form?.aiScenarioUse || '', i + 1, item.name, item.status, item.content,
    activityName.get(item.linkedActivityId) || '', item.scope, item.frequency, item.hasSop,
    item.sopName, item.sopSteps, item.productForms, item.productOther, item.isAgent, item.isSkill, item.agentMode,
    item.hardwareSoftware, item.hardwareDetails, item.embeddedInSystem, item.embeddedSystems,
    item.integrationMode, item.toolPlatform, item.effect, item.limitations, ''
  ]) : [[
    agg.form?.aiScenarioUse || '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '',
    agg.form?.noAiScenarioNote || ''
  ]];
  if (analysis) {
    headers.unshift('调研编号');
    rows.forEach((row) => row.unshift(agg.id));
  }
  return { headers, rows };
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

function csv(rows) {
  return '\uFEFF' + rows.map(row => row.map(cell).join(',')).join('\r\n') + '\r\n';
}

function summaryTable(agg) {
  const p = agg.profile;
  const m = agg.metrics;
  return {
    headers: ['提交时间', '更新时间', '上级岗位', '岗位说明', '岗位定位', '职责', '办公工具', 'AI 工具', '模型',
      '活动总数', '已纳入', '待补工时', '候选场景', '年工时上界(h)', 'AI 需求数', '完整需求数','科室','批次','使用系统','AI 使用频率','个人已确认年工时','重点场景数','填写秒数'],
    rows: [[agg.submittedAt, agg.updatedAt, p.supervisor, p.summary, agg.positioning,
      agg.duties.map(d => d.name).join('、'), p.tools.join('、'), p.aiTools.join('、'), p.models.join('、'),
      m.totalActivities, m.includedCount, m.pendingCount, m.candidateCount, m.totalAnnualHours,
      m.requirementCount, m.completeRequirementCount,agg.form.section,agg.form.batch,agg.form.systems.join('、'),agg.form.usage,agg.form.integrated?m.personalHours:'',m.focusCount,agg.form.seconds||'']]
  };
}

export function buildAnalysisCsv(surveys, format) {
  const table = { summary: summaryTable, activities: activitiesTable, requirements: requirementsTable, aiScenarios: aiScenariosTable }[format];
  const output = [];
  for (const agg of surveys) {
    const { headers, rows } = table(agg, true);
    if (!output.length) output.push(['调研编号', '状态', '填写日期', '工号', '姓名', '部门', '岗位', ...headers]);
    const p = agg.profile;
    const prefix = [agg.id, agg.form.status, p.surveyDate, p.employeeNo, p.name, p.department, p.role];
    for (const row of rows) output.push([...prefix, ...row]);
  }
  return output.length ? csv(output) : null;
}
