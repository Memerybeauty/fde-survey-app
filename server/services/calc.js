import { aiScenarioProgress } from '../../public/js/ai-scenarios.js';

/**
 * Deterministic domain calculations shared by API, exports and tests.
 * All rules here are mirrored in the "业务逻辑" sheet on the frontend.
 */
export const THRESHOLDS = {
  minAnnualHours: 40,
  p0: 120,
  p1: 60,
  monthlyWorkHours: 60,
  monthsPerYear: 12
};

export function toNum(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function hasHours(a) {
  return toNum(a.monthlyCount) > 0 && toNum(a.minutes) > 0 && toNum(a.people) > 0;
}

/** 年工时上界 = 月次数 × 单次耗时 × 人数 ÷ 60 × 12 */
export function annualHours(a) {
  if (!hasHours(a)) return 0;
  const raw = (Number(a.monthlyCount) * Number(a.minutes) * Number(a.people) / 60) * 12;
  return Math.round(raw * 10) / 10;
}

export function suggestForm(a, hours) {
  const text = `${a.category || ''} ${a.name || ''}`;
  if (a.hasSop && hours >= 120) return '嵌入系统自动化';
  if (/数据|报告|报表|分析|复盘|统计/.test(text)) return '批处理 Agent';
  if (hours >= 120) return '嵌入系统自动化';
  return 'AI 助手 / 问答';
}

export function priorityOf(hours) {
  if (hours >= THRESHOLDS.p0) return 'P0';
  if (hours >= THRESHOLDS.p1) return 'P1';
  return 'P2';
}

/**
 * 初筛（六项清单全过才「进入候选」）：
 * 1 工时三数已填  2 年工时 ≥ 40h  3 未标记对外/涉敏
 * 4 数据形态可获取（非「不可得」） 5 有标准流程  6 有主要交付成果
 */
export function evaluateActivity(a) {
  const hours = annualHours(a);
  const hoursFilled = hasHours(a);
  const checklist = {
    hoursFilled,
    minHours: hoursFilled && hours >= THRESHOLDS.minAnnualHours,
    notSensitive: !a.sensitive,
    dataAccessible: a.dataForm !== 'none' && !!a.dataForm,
    standardProcess: !!a.standardProcess,
    deliverable: !!(a.deliverable || '').trim()
  };
  const isCandidate = Object.values(checklist).every(Boolean);
  const failed = Object.entries(checklist).filter(([, ok]) => !ok).map(([k]) => k);
  return {
    annualHours: hours,
    hoursFilled,
    missingHours: !hoursFilled,
    checklist,
    failed,
    isCandidate,
    suggestedForm: isCandidate ? suggestForm(a, hours) : '—',
    priority: isCandidate ? priorityOf(hours) : null
  };
}

export function isThreeReady(r) {
  return !!(String(r.problem || '').trim() && String(r.input || '').trim() && String(r.output || '').trim());
}

export function isRequirementComplete(r) {
  return !!(String(r.name || '').trim() && isThreeReady(r));
}

export function computeMetrics(activities, requirements) {
  const included = activities.filter(a => a.included);
  const candidates = included.filter(a => a.isCandidate);
  const totalAnnualHours = Math.round(included.reduce((s, a) => s + (a.annualHours || 0), 0) * 10) / 10;
  return {
    totalActivities: activities.length,
    includedCount: included.length,
    notIncludedCount: activities.length - included.length,
    candidateCount: candidates.length,
    pendingCount: activities.filter(a => a.missingHours).length,
    totalAnnualHours,
    requirementCount: requirements.length,
    completeRequirementCount: requirements.filter(r => r.complete).length,
    filters: {
      all: activities.length,
      included: included.length,
      excluded: activities.length - included.length,
      candidates: candidates.length,
      pending: activities.filter(a => a.missingHours).length
    }
  };
}

export function progressOf(survey, activities, requirements) {
  const p = survey.profile || {};
  const step1 = !!(p.employeeNo && p.name && p.department && p.role);
  const workItems = Array.isArray(survey.form?.workItems) ? survey.form.workItems : [];
  const newFlowReady = workItems.some((item) => String(item?.title || '').trim());
  const legacyReady = !workItems.length && !!(String(survey.positioning || '').trim() && (survey.duties || []).length >= 1);
  const submitted = survey.status === 'submitted';
  const step2 = submitted || newFlowReady || legacyReady;
  const step3 = activities.filter(a => a.included).length >= 1;
  const focusItems = (survey.form?.activities || []).filter((a) => a.included && a.focus);
  const step4 = step1 && step2 && step3 && !requirements.some((r) => !r.complete) &&
    (!focusItems.length || focusItems.every((a) => ['本人确认','修改确认','自动生成'].includes(a.response)));
  const step5 = submitted || aiScenarioProgress(survey.form || {});
  const step6 = submitted;
  return { step1, step2, step3, step4, step5, step6, completed: [step1, step2, step3, step4, step5, step6] };
}
