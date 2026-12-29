import { icons } from '../icons.js';
import { esc } from '../ui.js';

export const STEPS = [
  { key: 's01', num: '01', label: '基础信息', en: 'PROFILE', desc: '谁、在哪个部门、有什么工具', output: '→ 画像 meta' },
  { key: 's02', num: '02', label: '工作事项', en: 'WORK', desc: '填写日常工作，由 AI 拆工作事项并生成业务活动', output: '→ 工作事项与业务活动' },
  { key: 's03', num: '03', label: '业务矩阵', en: 'MATRIX', desc: '纳入实际活动并填写预计耗时', output: '→ 盘点表 acts' },
  { key: 's04', num: '04', label: 'AI 需求', en: 'REQ', desc: '问题 · 输入 · 输出三件事，由 AI 生成草案', output: '→ 需求卡片 reqs' },
  { key: 's05', num: '05', label: '在用 AI', en: 'ADOPTED', desc: '盘点已使用 AI 场景、SOP、智能体与 Skill', output: '→ 在用场景 adopted' },
  { key: 's06', num: '06', label: '汇总提交', en: 'SUBMIT', desc: '查看岗位、业务活动、AI 需求与在用场景，提交并导出', output: '→ 交付包' }
];

export function stepIndex(key) {
  return STEPS.findIndex(s => s.key === key);
}

export function brand() {
  return `<a class="brand" href="#/home" data-action="home" aria-label="返回首页">
    <span class="brand__mark">典</span>
    <span class="brand__name">九典 AI 业务调研</span>
  </a>`;
}

export function saveStatusHtml(saveState = 'idle', saveAt = null) {
  const cls = saveState === 'saving' ? 'is-saving' : saveState === 'error' ? 'is-error' : 'is-saved';
  let text = saveState === 'saving' ? '保存中…' : saveState === 'error' ? '保存失败 · 点击重试' : saveAt ? `已自动保存 · ${saveAt}` : '已自动保存';
  return `<span class="save-status ${cls}" id="saveStatus" data-action="retry-save" role="status" aria-live="polite" title="改动会自动保存到服务端">
    <i class="save-dot"></i><span>${esc(text)}</span>
  </span>`;
}

export function themeToggleHtml() {
  const light = document.documentElement.dataset.theme === 'light';
  const label = light ? '切换到暗色模式' : '切换到明亮模式';
  return `<button type="button" class="icon-btn theme-btn" data-action="toggle-theme" title="${label}" aria-label="${label}">${light ? icons.moon(16) : icons.sun(16)}</button>`;
}

export function stepper(survey, activeStep) {
  const done = survey?.progress?.completed || [];
  return `<ol class="stepper" aria-label="调研步骤">
    ${STEPS.map((s, i) => {
      const isDone = !!done[i] && s.key !== activeStep;
      const isActive = s.key === activeStep;
      return `<li>
        <button type="button" class="step ${isActive ? 'is-active' : ''} ${isDone ? 'is-done' : ''}" data-action="goto-step" data-step="${s.key}" ${survey?.status === 'submitted' ? 'disabled' : ''} ${isActive ? 'aria-current="step"' : ''} title="${esc(s.label)} · ${esc(s.desc)}">
          <span class="step__num">${isDone ? icons.check(12) : s.num}</span>
          <span class="step__label">${esc(s.label)}</span>
        </button>
      </li>`;
    }).join('')}
  </ol>`;
}

/** variant: home | survey | records */
export function topbar({ variant = 'home', survey = null, step = 's01', saveState = 'idle', saveAt = null } = {}) {
  let center = '';
  if (variant === 'survey') center = stepper(survey, step);
  if (variant === 'records') center = `<span class="topbar__title">调研记录</span>`;
  let actions = '';
  if (variant === 'home') {
    actions = `
      <button class="btn btn--pill btn--ghost" data-action="open-logic">${icons.info(14)}<span>填写说明</span></button>
      <button class="btn btn--pill btn--ghost" data-action="go-records">${icons.doc(14)}<span>调研记录</span></button>
      <button class="btn btn--pill btn--surface" data-action="load-sample">${icons.spark(14)}<span>载入示例</span></button>
      ${themeToggleHtml()}`;
  } else if (variant === 'survey') {
    actions = `
      ${survey?.demo ? '<button class="btn btn--pill btn--primary-soft" data-action="home">退出体验</button>' : survey?.status === 'submitted' ? '' : saveStatusHtml(saveState, saveAt)}
      <button class="btn btn--pill btn--ghost" data-action="open-logic" title="查看填写说明">${icons.info(14)}<span class="hide-sm">填写说明</span></button>
      <button class="btn btn--pill btn--ghost" data-action="go-records" title="调研记录">${icons.doc(14)}<span class="hide-sm">记录</span></button>
      ${themeToggleHtml()}`;
  } else if (variant === 'records') {
    actions = `
      <button class="btn btn--pill btn--ghost" data-action="open-logic">${icons.info(14)}<span class="hide-sm">填写说明</span></button>
      <button class="btn btn--pill btn--ghost" data-action="home">${icons.home(14)}<span class="hide-sm">首页</span></button>
      <button class="btn btn--pill btn--primary" data-action="new-survey">${icons.plus(14)}<span>新建调研</span></button>
      ${themeToggleHtml()}`;
  }
  return `<header class="topbar topbar--${variant}">
    ${brand()}
    ${center ? `<div class="topbar__center">${center}</div>` : '<div class="topbar__spacer"></div>'}
    <div class="topbar__actions">${actions}</div>
  </header>`;
}

export function pageHeader({ eyebrow = '', title, desc = '', right = '' }) {
  return `<div class="page-head">
    <div class="page-head__main">
      ${eyebrow ? `<div class="eyebrow">${esc(eyebrow)}</div>` : ''}
      <h1 class="h1">${esc(title)}</h1>
      ${desc ? `<p class="lead">${esc(desc)}</p>` : ''}
    </div>
    ${right ? `<div class="page-head__right">${right}</div>` : ''}
  </div>`;
}

export function formField({ label, required = false, hint = '', control, className = '' }) {
  return `<label class="field ${className}">
    <span class="field__label">${esc(label)}${required ? '<i class="req">*</i>' : ''}${hint ? `<span class="field__hint">${esc(hint)}</span>` : ''}</span>
    ${control}
  </label>`;
}

export function emptyState({ icon = 'doc', title, desc = '', action = '' }) {
  return `<div class="empty">
    <div class="empty__ico">${icons[icon] ? icons[icon](22) : icons.doc(22)}</div>
    <div class="empty__title">${esc(title)}</div>
    ${desc ? `<div class="empty__desc">${esc(desc)}</div>` : ''}
    ${action ? `<div class="empty__action">${action}</div>` : ''}
  </div>`;
}

export function logicModalBody(guide, step) {
  const [intro, ...sections] = guide.trim().split(/^## /m);
  // Keep the current step visible above the fold on small screens.
  const active = step ? sections.findIndex(section => section.startsWith(step.slice(1))) : 0;
  if (active > 0) sections.unshift(...sections.splice(active, 1));
  return `<div class="logic">
    <div class="logic__core"><span class="logic__tag">六阶段 · 目标 20 分钟</span>
      <p>${esc(intro.split('\n').slice(1).join('').trim())}</p>
    </div>
    ${sections.map((section, index) => {
      const [title, ...lines] = section.trim().split('\n');
      const open = index === 0;
      return `<details class="logic__sec" ${open ? 'open' : ''}>
        <summary>${esc(title)}</summary>
        ${lines.filter(Boolean).map(line => '<p>'+esc(line).replace(/^\*\*(.+?)\*\*/, '<b>$1</b>')+'</p>').join('')}
      </details>`;
    }).join('')}
  </div>`;
}
