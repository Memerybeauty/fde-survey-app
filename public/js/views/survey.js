import { issues, sceneInputValue } from '../model.js';
import {
  aiAgentModes,
  aiScenarioSopOptions,
  aiScenarioStatuses,
  aiTriStates
} from '../ai-scenarios.js';
import { qualityActivities } from '../activity-quality.js';
import { dutyEditor } from './duties.js';
import { icons } from '../icons.js';
import { esc, fmt1, fmtDate } from '../ui.js';
import { CHECK_LABELS } from '../calc.js';
import { exportUrl } from '../api.js';
import { topbar, pageHeader, emptyState, logicModalBody, STEPS } from './partials.js';

/* ------------------------------- helpers ------------------------------- */

export function currentRole(state) {
  const s = state.survey;
  if (!s || !state.meta) return null;
  return state.meta.roles.find(r => r.id === s.rolePresetId) || null;
}

const surveyGuides = {
  s01: {
    step: '01',
    title: '先确认填写人，再记录 AI 使用情况',
    intro: '这一页只建立岗位画像，不评价 AI 使用水平。',
    items: [
      ['工号', '已有调研档案时，会自动带出姓名、部门和岗位；未匹配可手工填写。'],
      ['姓名、部门、岗位', '自动带出后按实际情况核对。岗位匹配后会作为下一阶段模板起点。'],
      ['AI 使用频率', '选择最接近日常实际情况的一项；没有用过就选「从未使用」。'],
      ['AI 工具与模型', '选填，直接勾选当前实际使用的工具和模型，不清楚可以留空。']
    ],
    output: '填写人画像 + 岗位模板起点'
  },
  s02: {
    step: '02',
    title: '一条职责，就是一件能交付的事',
    intro: '只描述这个岗位长期负责的工作，具体怎么做留到业务活动阶段。',
    items: [
      ['岗位定位', '说明这个岗位为谁解决什么问题，以及承担的核心责任。'],
      ['职责描述', '写清负责什么、做到什么程度；避免只写「沟通」「支持」等抽象词。'],
      ['关键交付物', '写这项职责最终产生的结果，例如清单、方案、报告或已完成的处理记录。'],
      ['智能拆解', '可粘贴脱敏后的日常工作说明，先预览、勾选，再添加到职责表。']
    ],
    output: '岗位定位 + 职责与交付物清单'
  },
  s03: {
    step: '03',
    title: '只标记真正希望改善的活动',
    intro: '不必逐项细填。先纳入本人实际承担的工作，再选出最希望 AI 介入的活动。',
    items: [
      ['纳入盘点', '只保留本人实际承担且确有交付结果的活动；其他活动可以取消纳入。'],
      ['希望改善', '每张卡片都可标记，数量不限；后续只针对这些活动填写 AI 需求和预计耗时。'],
      ['预计耗时填写', '填写月发生次数和单次耗时，系统自动折算年工时；无法估算时可暂时留空。'],
      ['工时换算', '每周约 4.3 次/月，每天约 22 次/月；年工时 = 月次数 × 单次耗时 ÷ 60 × 12。']
    ],
    output: '业务活动范围 + 希望改善的重点场景'
  },
  s04: {
    step: '04',
    title: '用四句话说明希望 AI 解决什么',
    intro: '每个重点活动填写四段文字。写具体动作、资料和结果，不要只写「重复劳动」「提效」这类结论。',
    items: [
      ['痛点描述', '写清在哪个环节、做什么时耗时或容易出错，以及当前做法。'],
      ['用到哪些资料', '写出来源、文件或记录名称、关键字段，以及资料由谁提供。'],
      ['希望 AI 做什么', '用动词写清 AI 接手的具体动作，例如提取、核对、筛选、汇总或生成初稿。'],
      ['希望得到什么结果', '写清产出形式、异常怎么标出、交给谁，以及哪些内容必须人工复核。']
    ],
    output: '重点场景描述 + 自动生成的 AI 需求',
    exampleTitle: '需求描述示例',
    examples: [
      ['痛点描述', 'Agent 上线前要逐条运行评测集并比对预期答案，重复操作多，异常样本和评分口径容易漏记。'],
      ['用到哪些资料', '评测集（业务提供）、Agent 回复记录、预期答案、评分规则、历史缺陷清单。'],
      ['希望 AI 做什么', '整理每题的回答和耗时，按评分规则检查遗漏与异常，归类问题并生成初稿。'],
      ['希望得到什么结果', 'Agent 评估报告和测试用例清单，标明未通过项、判断依据及需人工复核的异常。']
    ]
  },
  s05: {
    step: '05',
    title: '只记录已经投入使用的 AI 场景',
    intro: '计划尝试、临时问答或没有形成业务用途的试用，不计入这一页。',
    items: [
      ['使用范围', '先选择当前是否有在用场景；没有就选「暂无在用场景」。'],
      ['场景内容', '写清谁在什么触发条件下使用、输入什么、AI 处理什么、结果交给谁。'],
      ['流程与 SOP', '只判断是否已有 SOP：有完整 SOP、有部分、没有或不清楚。'],
      ['智能体与 Skill', '根据实际能力分别判断是否为智能体、是否为 Skill；不确定可明确选择「不确定」。'],
      ['软硬件与系统嵌入', '软硬件结合选择“是”时补充组成；业务系统嵌入只判断是否嵌入，不再填写系统名称或集成方式。']
    ],
    output: '当前在用 AI 场景清单'
  }
};

function surveyGuideHtml(step, context = {}) {
  let guide = surveyGuides[step];
  if (!guide) return '';
  if (step === 's04' && context.requirement) {
    const requirement = context.requirement;
    guide = {
      ...guide,
      exampleTitle: `${requirement.code || 'R01'} 需求描述示例`,
      exampleContext: requirement.name || '新增 AI 需求',
      examples: [
        ['① 现有流程、痛点和目标', requirement.problem],
        ['② 输入资料及来源', requirement.input],
        ['③ 输出成果及使用人', requirement.output],
        ['验收标准与人工复核', requirement.acceptance]
      ]
    };
  }
  return `<aside class="survey-guide" data-guide-step="${step}" aria-label="${esc(guide.title)}">
    <div class="survey-guide__eyebrow">${icons.info(14)}<span>本页填写说明</span></div>
    <div class="survey-guide__step">${guide.step}</div>
    <h2>${esc(guide.title)}</h2>
    <p class="survey-guide__intro">${esc(guide.intro)}</p>
    <div class="survey-guide__items">
      ${guide.items.map(([label, text]) => `<div class="survey-guide__item"><b>${esc(label)}</b><span>${esc(text)}</span></div>`).join('')}
    </div>
    ${guide.examples ? `<div class="survey-guide__examples">
      <b>${esc(guide.exampleTitle || '填写示例')}</b>
      ${guide.exampleContext ? `<small>${esc(guide.exampleContext)}</small>` : ''}
      ${guide.examples.map(([label, text]) => `<div><span>${esc(label)}</span><p>${esc(text)}</p></div>`).join('')}
    </div>` : ''}
    <div class="survey-guide__output"><b>本页产出</b><span>${esc(guide.output)}</span></div>
  </aside>`;
}

function roleHitKeyword(state, role) {
  if (!role) return '';
  const s = state.survey;
  const hay = `${s.profile.role} ${s.profile.summary} ${s.profile.department}`;
  return (role.keywords || []).find(k => hay.includes(k)) || (role.keywords || [])[0] || '';
}

const opt = (value, label, current, extra = '') =>
  `<option value="${esc(value)}" ${String(value) === String(current ?? '') ? 'selected' : ''} ${extra}>${esc(label)}</option>`;

function activityCardHtml(a,s) {
  return `<article class="act-card ${a.included ? 'is-in' : ''}" data-action="open-activity" data-id="${a.id}" tabindex="0" role="button" aria-label="细填 ${esc(a.name)}">
    <div class="act-card__head">
      <h4 class="act-card__name">${esc(a.name || '未命名活动')}</h4>
    </div>
    <p class="act-card__desc" title="${esc(a.description)}"><b>业务说明</b>　${esc(a.description || '待补充')}</p>
    <div class="act-card__desc"><b>交付物</b>　${esc(a.deliverable || '待补充')}</div>
    <div class="activity-options quick" data-activity-options="${esc(a.id)}"></div>
    <div class="act-card__foot">
      <button type="button" class="toggle-btn ${a.included ? 'is-on' : ''}" data-action="toggle-activity" data-id="${a.id}" aria-pressed="${a.included}">
        ${a.included ? icons.check(13) + ' 已纳入' : '纳入盘点'}
      </button>
      <span data-improve></span>
      <button type="button" class="link-btn c-red" style="margin-right:auto" data-action="delete-activity" data-id="${esc(a.id)}">删除</button>
      <button type="button" class="link-btn" data-action="open-activity" data-id="${a.id}" data-focus-time="1">预计耗时填写 →</button>
    </div>
  </article>`;
}

export function filterActivities(activities, filter) {
  activities=qualityActivities(activities);
  switch (filter) {

    case 'included': return activities.filter(a => a.included);
    case 'excluded': return activities.filter(a => !a.included);

    case 'pending': return activities.filter(a => a.missingHours);
    default: return activities;
  }
}

function tabsHtml(metrics, active, activities) {
  const eligible=qualityActivities(activities);
  const count=eligible.filter(a=>a.included).length;
  const tabs=[['all','全部',eligible.length],['included','已纳入',count],['excluded','未纳入',eligible.length-count],['pending','未填工时',eligible.filter(a=>a.missingHours).length]];
  return tabs.map(([k, label, n]) => `<button type="button" class="tab ${active === k ? 'is-active' : ''}" data-action="filter-activity" data-filter="${k}" role="tab" aria-selected="${active === k}">${label} <span class="tab__n">${n}</span></button>`).join('');
}

function statCardsHtml(s) {
  const eligible=qualityActivities(s.activities);
  const included=eligible.filter(a=>a.included);
  const focused=new Set(s.form.activities.filter(a=>a.focus).map(a=>a.id));
  const m={includedCount:included.length,focusCount:included.filter(a=>focused.has(a.id)).length,
    totalAnnualHours:included.reduce((sum,a)=>sum+(a.annualHours||0),0)};

  return `
    <div class="stat"><span class="stat__label">已纳入盘点的业务活动</span><div class="stat__val"><b>${m.includedCount}</b><small>条</small></div></div>
    <div class="stat stat--green"><span class="stat__label">迫切希望改善的 AI 场景</span><div class="stat__val"><b>${m.focusCount}</b><small>条</small></div></div>
    <div class="stat"><span class="stat__label">团队年工时上界</span><div class="stat__val"><b>${fmt1(m.totalAnnualHours)}</b><small>h / 年</small></div></div>
    <div class="stat"><span class="stat__label">工时未填 · 选填</span><div class="stat__val"><b>${included.filter(a=>a.missingHours).length}</b><small>条</small></div></div>`;
}

/* ------------------------------- S01 ------------------------------- */

export function profileCardHtml(state) {
  const s = state.survey;
  const p = s.profile;
  const reqKeys = ['employeeNo', 'name', 'department', 'role'];
  const done = reqKeys.filter(k => (p[k] || '').trim()).length;
  const pct = Math.round(done / reqKeys.length * 100);
  const name = (p.name || '').trim();
  const sub = [p.department, p.role].filter(x => x && x.trim()).join(' · ');
  return `<div class="profile-card__inner">
    <div class="avatar avatar--lg">${esc(name ? name.slice(0, 1) : '·')}</div>
    <div class="profile-card__name">${esc(name || '待填姓名')}</div>
    <div class="profile-card__sub">${esc(sub || '部门 · 岗位')}</div>
    <div class="profile-card__rows">
      <div><span>工号</span><b>${esc(p.employeeNo || '—')}</b></div>
      <div><span>AI 工具</span><b>${p.aiTools.length} 项</b></div>
      <div><span>使用模型</span><b>${p.models.length} 项</b></div>
    </div>
    <div class="profile-card__progress">
      <div class="profile-card__progress-row"><span>必填项完成</span><b>${done} / ${reqKeys.length}</b></div>
      <div class="bar"><i style="width:${pct}%"></i></div>
    </div>
  </div>`;
}

export function roleHintHtml(state) {
  const s = state.survey;
  // 输入岗位时即时按「label 或别名」匹配，无需等待保存返回 rolePresetId
  const local = (s.profile.role || '').trim();
  const options=state.meta.roles.filter(r=>{
    const list=state.meta.roleDepartments?.[r.id];
    return !list?.length || !state.survey.profile.department || list.includes(state.survey.profile.department);
  });
  const role = (local && (state.meta.roles || []).find(r => r.label === local || (r.names || []).includes(local))) || null;
  if (role) {
    return `<div class="role-hint is-on">${icons.check(13)} 已匹配岗位模板：<b>${esc(role.label)}</b> · 将带入 ${role.duties.length} 条职责与 ${role.activityCount} 条候选业务活动</div>
      ${role.notice ? `<p class="role-hint">${esc(role.notice)}</p>` : ''}
      ${role.qualifications?.length ? `<details class="role-spec">
        <summary>${esc(role.deptHint)} · 查看任职资格</summary>
        <ul>${role.qualifications.map(q => `<li>${esc(q)}</li>`).join('')}</ul>
        <p>活动模板中的频率、工时、数据形态和涉敏选项，请按实际工作核定。</p>
      </details>` : ''}`;
  }
  if ((s.profile.role || '').trim()) {
    return `<div class="role-hint">未匹配到预设岗位模板：仍可继续，第二阶段可手写职责，第三阶段手动添加业务活动（也可在岗位中选用模板岗位：${esc(options.map(r => r.label).join(' / '))}）。</div>`;
  }
  return `<div class="role-hint">选择或输入岗位后，系统会自动匹配岗位模板（${esc(options.map(r => r.label).join(' / '))}）。</div>`;
}

function s01Html(state) {
  const s = state.survey;
  const p = s.profile;
  const meta = state.meta;
  const chipGroup = (title, hint, group, values, list) => `
    <div class="chip-group">
      <div class="chip-group__title">${esc(title)}${hint ? `<span class="chip-group__hint">${esc(hint)}</span>` : ''}</div>
      <div class="chips">${[...new Set([...list,...values])].map(v => `<button type="button" class="chip ${values.includes(v) ? 'is-on' : ''}" data-action="toggle-chip" data-group="${group}" data-value="${esc(v)}" aria-pressed="${values.includes(v)}">${esc(v)}</button>`).join('')}</div>
    </div>`;

  return `
  <section class="screen screen--survey">
    ${topbar({ variant: 'survey', survey: s, step: 's01', saveState: state.saveState, saveAt: state.saveAt })}
    <div class="page page--survey page--guided">
      ${surveyGuideHtml('s01')}
      <div class="survey-flow">
      ${pageHeader({
        eyebrow: '第一阶段 · 基础信息',
        title: '先认识一下填写人和岗位',
        desc: '先完成必填信息和 AI 使用频率；AI 工具与模型可按需补充。'
      })}
      <div class="s01-grid">
        <div class="s01-main">
          <section class="card pad">
            <div class="card-title-row">
              <h3 class="card-title">填写人</h3>
              <span class="hint">带 <b class="req">*</b> 的为必填</span>
            </div>
            <div class="form-grid form-grid--3">
              <label class="field"><span class="field__label">工号<i class="req">*</i></span>
                <input class="input" type="text" data-bind="profile.employeeNo" value="${esc(p.employeeNo)}" placeholder="如 2026071601" autocomplete="off">
              </label>
              <label class="field"><span class="field__label">姓名<i class="req">*</i></span>
                <input class="input" type="text" data-bind="profile.name" value="${esc(p.name)}" placeholder="填写人姓名" autocomplete="off">
              </label>
              <label class="field"><span class="field__label">部门<i class="req">*</i></span>
                <span class="dept-picker"><input class="input" type="text" data-bind="profile.department" value="${esc(p.department)}" placeholder="选择或输入部门" aria-controls="deptOptions" aria-expanded="false" autocomplete="off">
                  <span id="deptOptions" hidden>${(meta.departments || []).map(d => `<button type="button" data-dept="${esc(d)}">${esc(d)}</button>`).join('')}</span>
                </span>
              </label>
              <label class="field"><span class="field__label">岗位<i class="req">*</i></span>
                <span class="dept-picker"><input class="input" type="text" data-bind="profile.role" value="${esc(p.role)}" placeholder="选择或输入岗位" aria-controls="roleOptions" aria-expanded="false" autocomplete="off">
                  <span id="roleOptions" hidden>${meta.roles.map(r => `<button type="button" data-role-id="${esc(r.id)}" data-role="${esc(r.label)}">${esc(r.label)}</button>`).join('')}</span>
                </span>
              </label>
              <label class="field"><span class="field__label">填写日期</span>
                <input class="input" type="date" data-bind="profile.surveyDate" value="${esc(p.surveyDate)}">
              </label>
            </div>
            <div id="roleHint">${roleHintHtml(state)}</div>
          </section>

          <div id="usageFrequencySlot"></div>

          <section class="card pad">
            <div class="card-title-row">
              <h3 class="card-title">AI 工具与模型现状</h3>
              <span class="hint">选填，可多选</span>
            </div>
            ${chipGroup('AI 工具', '', 'aiTools', p.aiTools, meta.aiTools)}
            ${chipGroup('使用模型', '', 'models', p.models, meta.models)}
          </section>
        </div>

        <aside class="s01-aside">
          <div class="card profile-card" id="profileCard">${profileCardHtml(state)}</div>
          <div class="aside-note">${icons.info(14)}<span>${s.demo ? '示例可自由试填，退出后清除，不进入调研记录、统计或 AI 需求池。' : '填写内容自动保存；下一步会按岗位模板预填第二阶段与第三阶段的候选活动，你仍可逐条修改。'}</span></div>
        </aside>
      </div>

      <footer class="step-bar">
        <div class="step-bar__hint">请确认 AI 使用频率。下一步：进入第二阶段，按岗位预设补全岗位说明书</div>
        <div class="step-bar__actions">
          <button type="button" class="btn btn--ghost" data-action="home">上一步</button>
          <button type="button" class="btn btn--primary" data-action="next-step" data-from="s01">确认无误，进入第二阶段 ${icons.chevronRight(14)}</button>
        </div>
      </footer>
      </div>
    </div>
  </section>`;
}

/* ------------------------------- S02 ------------------------------- */

function s02Html(state) {
  const s = state.survey;
  const role = currentRole(state);
  const duties = s.duties || [];
  const kw = roleHitKeyword(state, role);
  return `
  <section class="screen screen--survey">
    ${topbar({ variant: 'survey', survey: s, step: 's02', saveState: state.saveState, saveAt: state.saveAt })}
    <div class="page page--survey page--guided">
      ${surveyGuideHtml('s02')}
      <div class="survey-flow">
      ${pageHeader({
        eyebrow: '第二阶段 · 岗位描述',
        title: '把这个岗位的活，逐条拆开说清楚',
        desc: '一条职责 = 一件能交付的事。系统按岗位预设给一版草稿，你按实际改、删、补；拆得越具体，第三阶段越容易对上业务活动。'
      })}
      <section class="card pad s02-card">
        ${dutyEditor(s, role, '', new Set(), `
        <label class="field field--block"><span class="field__label">日常工作与具体事项<span class="field__hint">选填，可直接粘贴岗位说明</span></span>
        <textarea class="input" rows="3" data-bind="profile.summary" placeholder="例如：每天核对订单，整理异常清单，每周编写运营周报">${esc(s.profile.summary)}</textarea></label>
        <div class="row-actions duty-suggest"><button type="button" class="btn btn--primary-soft" data-action="suggest-duties">${icons.spark(14)} 智能拆解职责与事项</button><span class="hint">${s.demo ? "体验模式使用本地拆解" : state.meta.deepseek ? "点击后将岗位、定位、职责与工作描述发送至 DeepSeek，请勿填写敏感信息" : "本地拆解 · 未配置 DeepSeek"}，预览后添加</span></div>
        <div id="dutyPreview"></div>`)}

        <div class="tip-strip">${icons.info(15)}<span>拆不动的地方就是「说不清怎么干」的地方：这类职责在第三阶段会被判为待补 SOP。</span></div>
        <div class="template-note">${role ? `模板：${esc(role.label)}${kw ? ` · 命中「${esc(kw)}」` : ''}` : '当前岗位未命中专属模板：可直接手写职责，或在第一阶段把岗位改成模板内岗位。'}</div>
      </section>

      <footer class="step-bar">
        <div class="step-bar__hint">过关条件：岗位定位非空 + 至少 1 条职责；已拆 <b id="dutyFootCount">${duties.length}</b> 条</div>
        <div class="step-bar__actions">
          <button type="button" class="btn btn--ghost" data-action="goto-step" data-step="s01">上一步</button>
          <button type="button" class="btn btn--primary" data-action="next-step" data-from="s02">职责确认，进入第三阶段：业务矩阵 ${icons.chevronRight(14)}</button>
        </div>
      </footer>
      </div>
    </div>
  </section>`;
}

/* ------------------------------- S03 ------------------------------- */

function groupedCards(s, rows) {
  const links = new Map(s.form.activities.map(a=>[a.id,a.duty]));
  const groups = new Map(s.duties.map(d=>[d.id,[]]));
  groups.set('',[]);
  for (const a of rows) (groups.get(links.get(a.id)) || groups.get('')).push(a);
  return [...s.duties,{id:'',name:'待关联职责'}].map(d=>{
    const list=groups.get(d.id);
    return list.length ? `<h3 class="card-title duty-group" style="grid-column:1/-1;margin:10px 0 0">${esc(d.name)} · ${list.length} 项</h3>` + list.map(a=>activityCardHtml(a,s)).join('') : '';
  }).join('');
}
export function refreshMatrix(state,grid,stats) {
  const s=state.survey;
  stats.innerHTML=statCardsHtml(s);
  const filtered=filterActivities(s.activities,state.ui.activityFilter||'all');
  grid.innerHTML=filtered.length ? groupedCards(s,filtered) : '<div class="act-grid__empty">当前筛选下没有业务活动</div>';
  const foot=document.getElementById('footIncluded');
  if(foot) foot.textContent=qualityActivities(s.activities).filter(a=>a.included).length;
  const tabs=document.getElementById('matrixTabs');
  if(tabs)tabs.innerHTML=tabsHtml(s.metrics,state.ui.activityFilter||'all',s.activities);
}
function s03Html(state) {
  const s = state.survey;
  const meta = state.meta;
  const role = currentRole(state);
  const kw = roleHitKeyword(state, role);
  const f = state.ui.activityFilter || 'all';
  const filtered = filterActivities(s.activities, f);
  const eligible=qualityActivities(s.activities);
  const m = s.metrics;
  const drafts=s.activities.filter(a=>state.ui.incompleteActivities?.has(a.id) && !eligible.includes(a));
  const hasPreset = !!role;
  const grid = filtered.length
    ? groupedCards(s,filtered)
    : `<div class="act-grid__empty">${emptyState({
        icon: 'search',
        title: eligible.length ? '当前筛选下没有业务活动' : '暂无符合条件的业务活动',
        desc: eligible.length ? '可切换筛选条件。' : '请返回岗位描述重新拆解，或添加有明确动作和交付物的工作。',
        action: eligible.length
          ? `<button class="btn btn--ghost btn--sm" data-action="filter-activity" data-filter="all">查看全部</button>`
          : `${hasPreset ? `<button class="btn btn--primary btn--sm" data-action="apply-preset">${icons.spark(14)} 套用岗位预设</button>` : ''}<button class="btn btn--ghost btn--sm" data-action="add-activity">${icons.plus(14)} 手动添加一条任务</button>`
      })}</div>`;

  return `
  <section class="screen screen--survey">
    ${topbar({ variant: 'survey', survey: s, step: 's03', saveState: state.saveState, saveAt: state.saveAt })}
    <div class="page page--survey page--guided">
      ${surveyGuideHtml('s03')}
      <div class="survey-flow">
      ${pageHeader({
        eyebrow: '第三阶段 · 业务矩阵',
        title: '把岗位的活拆成一条条可盘点的业务活动',
        desc: '不需要逐项补全所有活动。先浏览并标记「希望改善」的重点活动，后续只为这些重点场景填写 AI 需求。',
        right: role
          ? `<div class="head-chip">模板：${esc(role.label)}${kw ? ` · 命中「${esc(kw)}」` : ''} · 带入职责 ${s.duties.length} 条</div>`
          : `<div class="head-chip head-chip--dim">未匹配岗位模板 · 可手动添加业务活动</div>`
      })}

      <div class="stat-grid stat-grid--4" id="matrixStats">${statCardsHtml(s)}</div>


      ${drafts.length ? `<details><summary>继续补充暂存内容 · ${drafts.length} 项（未计入盘点）</summary>
        ${drafts.map(a=>`<button class="btn btn--ghost btn--sm" data-action="open-activity" data-id="${esc(a.id)}">${esc(a.name)}</button>`).join('')}</details>` : ''}
      <div class="matrix-bar">
        <div class="tabs tabs--pill" id="matrixTabs" role="tablist" aria-label="筛选业务活动">${tabsHtml(m, f, s.activities)}</div>
        <div class="matrix-actions">
          <button type="button" class="btn btn--ghost btn--sm" data-action="bulk-include" data-value="1" ${!eligible.length ? 'disabled' : ''}>全部纳入</button>
          <button type="button" class="btn btn--ghost btn--sm" data-action="bulk-include" data-value="0" ${!eligible.length ? 'disabled' : ''}>全部取消纳入</button>
          <button type="button" class="btn btn--primary-soft btn--sm" data-action="add-activity">${icons.plus(14)} 手动添加一条任务</button>
        </div>
      </div>

      <div class="act-grid" id="actGrid">${grid}</div>

      <footer class="step-bar">
        <div class="step-bar__hint">可标记任意数量的改善场景。已纳入 <b id="footIncluded">${eligible.filter(a=>a.included).length}</b> 条</div>
        <div class="step-bar__actions">
          <button type="button" class="btn btn--ghost" data-action="goto-step" data-step="s02">上一步</button>
          <button type="button" class="btn btn--primary" data-action="next-step" data-from="s03">进入第四阶段：写 AI 需求 ${icons.chevronRight(14)}</button>
        </div>
      </footer>
      </div>
    </div>
  </section>`;
}

/* ------------------------------- Activity modal ------------------------------- */

export function modalLiveHtml(a, meta) {
  const th = meta.thresholds;
  const checks = Object.entries(a.checklist || {}).map(([k, ok]) => `
    <li class="${ok ? 'is-ok' : 'is-no'}">
      <span class="check-ico">${ok ? icons.check(12) : icons.close(12)}</span>
      <span>${esc(CHECK_LABELS[k] || k)}</span>
    </li>`).join('');
  return `<div class="live">
    <div class="live__head"><span class="live__tag">实时初筛</span><span class="live__hint">${a.hoursFilled ? '已按公式计算' : '待填工时三数'}</span></div>
    <div class="live__num">${a.hoursFilled ? fmt1(a.annualHours) : '—'} <small>h / 年</small></div>
    <div class="live__sub">${a.hoursFilled ? `月工时 ${fmt1(a.annualHours / 12)} h/月` : '补齐月次数和单次耗时后自动计算'}</div>
    <div class="live__badges">
      <span class="badge ${a.isCandidate ? 'badge--green' : 'badge--dim'}">${a.isCandidate ? '进入候选' : '未进入候选'}</span>
      ${a.isCandidate ? `<span class="live__form">建议：${esc(a.suggestedForm)}</span>` : ''}
    </div>
    <div class="live__formula">年工时上界 = 月次数 × 单次耗时 ÷ 60 × 12</div>
    <div class="live__sep"></div>
    <div class="live__check-title">初筛清单 <span>阈值 ${th.minAnnualHours} h/年</span></div>
    <ul class="check-list">${checks}</ul>
    ${!a.isCandidate && (a.failed || []).length ? `<div class="live__fail">未通过：${esc((a.failed || []).map(k => CHECK_LABELS[k] || k).join('、'))}</div>` : ''}
  </div>`;
}

function boolSel(field, value, yes = '是', no = '否') {
  return `<select class="input" data-act-field="${field}" data-act-bool="1">
    ${opt('1', yes, value ? '1' : '0')}${opt('0', no, value ? '1' : '0')}
  </select>`;
}

function actField(label, control, cls = '') {
  return `<label class="field ${cls}"><span class="field__label">${esc(label)}</span>${control}</label>`;
}

export function renderActivityModal(state, modal) {
  const s = state.survey;
  const meta = state.meta;
  const a = s.activities.find(x => x.id === modal.id);
  if (!a) return '';
  const template = !!modal.template;
  const ro = !!modal.readOnly;
  const dis = ro ? 'disabled' : '';
  const secNum = n => `<span class="sec-no">${n}</span>`;
  const overview = `<section class="msec">
    <div class="msec__head">${secNum(modal.focusTime ? '02' : '01')}<h4>活动概况</h4></div>
    ${template ? `<div class="form-grid form-grid--2">${actField('默认纳入业务矩阵', boolSel('included', a.included))}</div>` : ''}
    ${actField('工作内容描述', `<textarea class="input" rows="3" data-act-field="description" placeholder="从哪里取得资料？经过哪些步骤、反复做什么、最终交给谁？" ${dis}>${esc(a.description)}</textarea>`, 'field--block')}
    ${actField('主要交付成果', `<input class="input" type="text" placeholder="如提交给科室负责人的图文操作手册" data-act-field="deliverable" value="${esc(a.deliverable)}" ${dis}>`, 'field--block')}
  </section>`;
  const workload = `<section class="msec">
    <div class="msec__head">${secNum(modal.focusTime ? '01' : '02')}<h4>预计耗时</h4></div>
    <div class="form-grid form-grid--2">
      ${actField('月发生次数', `<div class="input-unit"><input class="input" type="number" min="0" step="1" data-act-field="monthlyCount" data-act-num="1" value="${a.monthlyCount ?? ''}" placeholder="如 66" ${dis}><span>次 / 月</span></div>`)}
      ${actField('单次耗时', `<div class="input-unit"><input class="input" type="number" min="0" step="1" data-act-field="minutes" data-act-num="1" value="${a.minutes ?? ''}" placeholder="如 15" ${dis}><span>分钟</span></div>`)}
    </div>
    <div class="hint-line">${icons.info(13)}<span>月发生次数可把日均 / 周均折算进来：每天 ≈ 22 次/月，每周 ≈ 4.3 次/月；年工时 = 月次数 × 单次耗时 ÷ 60 × 12。</span></div>
  </section>`;

  const body = `
    <div class="modal__body">
      <div class="modal__main">
        ${modal.focusTime ? workload + overview : overview + workload}
      </div>

      <aside class="modal__aside" id="modalLive">${modalLiveHtml(a, meta)}</aside>
    </div>`;

  return `<div class="modal-backdrop" data-action="close-modal-backdrop">
    <div class="modal modal--activity" role="dialog" aria-modal="true" aria-label="${modal.focusTime ? '预计耗时填写' : '细填业务活动'}">
      <header class="modal__head">
        <div class="modal__eyebrow">${modal.focusTime ? 'WORKLOAD · 预计耗时填写' : 'DETAIL · 活动细节'}<span class="sep">·</span>来源：${a.source === 'manual' ? '手动添加' : '岗位模板'}<span class="sep">·</span>${template ? '模板编辑 · 保存配置后生效' : ro ? '只读查看' : '改动实时保存 · 关闭后卡片概览同步刷新'}</div>
        <button type="button" class="icon-btn" data-action="close-modal" aria-label="关闭">${icons.close(18)}</button>
      </header>
      <div class="modal__title-row">
        <input class="modal__title-input" type="text" data-act-field="name" value="${esc(a.name)}" placeholder="业务活动名称" aria-label="业务活动名称" ${dis}>
        ${ro ? `<span class="badge badge--dim">${icons.lock(12)} 只读</span>` : `<span class="modal__seq">编号 ${String(a.seq).padStart(2, '0')}</span>`}
      </div>
      ${body}
      <footer class="modal__foot">
        <div class="modal__foot-hint">${template ? '完成后请保存配置，已有调研保持原样。' : ro ? '详情只读。如需修改，请返回业务矩阵或在汇总页选择「修改调研」。' : '改动实时保存；关闭后卡片概览同步更新'}</div>
        <div class="modal__foot-actions">
          ${template ? '<button type="button" class="btn btn--ghost" data-action="close-modal">取消</button>' : !ro ? `<button type="button" class="btn btn--ghost btn--danger-text" data-action="delete-activity"  data-id="${a.id}">${icons.trash(14)} 删除活动</button>` : ''}
          <button type="button" class="btn btn--primary" data-action="${template ? 'accept-work' : 'close-modal'}">${template ? '完成，返回模板' : ro ? '关闭' : '完成，回矩阵'}</button>
        </div>
      </footer>
    </div>
  </div>`;
}

/* ------------------------------- S04 ------------------------------- */

export function casePanelInner(state) {
  return casePanelHtml(state);
}

function casePanelHtml(state) {
  const meta = state.meta;
  const cr = state.ui.caseResult;
  const loading = state.ui.caseLoading;
  const err = state.ui.caseError;
  const roleFallback = cr && cr.mode === 'role';
  const title = roleFallback ? '按岗位匹配案例 Top5' : '本地案例匹配 Top5';
  const head = `<div class="case-panel__head">
    <div><h3 class="card-title">${title}</h3><span class="sub">${meta.casesTotal} 条已落地实践 · 主题词扩展 1.6 + BM25 + 岗位加权 1.45</span></div>
    ${roleFallback ? '<span class="badge badge--amber">尚未选择活动，按岗位推荐</span>' : ''}
  </div>`;
  if (loading) {
    return `${head}<div class="case-grid">${Array.from({ length: 5 }).map(() => '<div class="case-card case-card--skeleton"><i></i><i></i><i></i></div>').join('')}</div>`;
  }
  if (err) {
    return `${head}<div class="case-error">${icons.warn(15)} <span>案例匹配失败：${esc(err)}</span><button class="link-btn" data-action="reload-cases">重试</button></div>`;
  }
  if (!cr || !cr.items || !cr.items.length) {
    return `${head}<div class="case-empty">暂无可匹配的本地案例，可直接手写需求或调整活动描述。</div>`;
  }
  const items = cr.items.slice(0, 5);
  return `${head}<div class="case-grid">${items.map(c => {
    const theme = (c.hits || []).slice(0, 2).join(' / ') || c.ind || '实践案例';
    const relCls = c.rel === '高' ? 'rel--high' : c.rel === '中' ? 'rel--mid' : 'rel--low';
    return `<a class="case-card" href="/case.html?id=${encodeURIComponent(c.sid)}" target="_blank" rel="noopener noreferrer" title="查看案例详情：${esc(c.t)}">
      <div class="case-card__title">${esc(c.t)} ${icons.external(12)}</div>
      ${c.solution || c.effect ? `<div class="hint">${esc([c.solution,c.effect].filter(Boolean).join(' · '))}</div>` : ''}
      <div class="case-card__meta"><span>${esc(theme)}</span><span class="dot">·</span><span>已落地</span>${c.roleHit ? '<span class="dot">·</span><span>岗位对口</span>' : ''}</div>
      <div class="case-card__rel"><span class="badge ${relCls}">相似度 ${esc(c.rel)} · ${Number(c.ratio).toFixed(2)}</span> <span class="link-btn">查看案例 ↗</span></div>
    </a>`;
  }).join('')}</div>`;
}

function reqCardHtml(state, r) {
  const cr = state.ui.caseResult;
  const caseItems = cr && cr.activityId === r.activityId && cr.items ? cr.items : [];
  const refCls = r.refCase?.rel === '高' ? 'badge--green' : r.refCase?.rel === '中' ? 'badge--amber' : 'badge--dim';
  const refSelect = caseItems.length ? `<label class="mini-select mini-select--inline" title="从本地案例匹配结果中选择参考案例">
      <select class="mini-select__el" data-change="req-ref" data-rid="${r.id}" aria-label="选择参考案例">
        <option value="">${r.refCase ? '更换参考案例…' : '挂为参考案例…'}</option>
        ${caseItems.map((c, i) => `<option value="${i}">${esc(c.t.length > 24 ? c.t.slice(0, 24) + '…' : c.t)} · ${esc(c.rel)} ${Number(c.ratio).toFixed(2)}</option>`).join('')}
      </select>
    </label>` : '';
  return `<article class="card pad req-card" data-req-card="${r.id}">
    <div class="req-head">
      <span class="req-code">${r.code}</span>
      <input class="input req-name" type="text" data-bind="req.name" data-rid="${r.id}" value="${esc(r.name)}" placeholder="需求名称（未命名）" aria-label="需求名称">
      <span class="badge ${r.complete ? 'badge--green' : 'badge--amber'}" data-req-badge="${r.id}">${r.complete ? '三件事已写齐' : (r.threeReady ? '缺需求名称' : '三件事待补齐')}</span>
      <div class="req-controls">
        <button type="button" class="icon-btn icon-btn--danger" data-action="delete-req" data-rid="${r.id}" title="删除这条需求" aria-label="删除需求 ${r.code}">${icons.trash(15)}</button>
      </div>
    </div>
    <div class="req-grid">
      <label class="req-field"><span class="req-field__label">① 现有流程、痛点和目标</span>
        <textarea class="input" rows="3" data-bind="req.problem" data-rid="${r.id}" placeholder="谁在什么情况下做什么？哪里耗时或容易出错？希望 AI 处理哪一步？">${esc(r.problem)}</textarea>
      </label>
      <label class="req-field"><span class="req-field__label">② 输入资料及来源</span>
        <textarea class="input" rows="3" data-bind="req.input" data-rid="${r.id}" placeholder="来源系统、文件格式、关键字段、获取权限">${esc(r.input)}</textarea>
      </label>
      <label class="req-field"><span class="req-field__label">③ 输出成果及使用人</span>
        <textarea class="input" rows="3" data-bind="req.output" data-rid="${r.id}" placeholder="给谁使用、交付格式、内容与异常处理方式">${esc(r.output)}</textarea>
      </label>
    </div>
    <label class="req-field req-field--full"><span class="req-field__label">验收标准、预期收益与人工复核</span>
      <textarea class="input" rows="2" data-bind="req.acceptance" data-rid="${r.id}" placeholder="例如：每单节省 10 分钟，抽查 20 条核对准确率，异常由负责人复核">${esc(r.acceptance)}</textarea>
    </label>
    <div class="req-ref">
      <span class="req-ref__label">${icons.spark(13)} 参考案例</span>
      ${r.refCase ? `<span class="req-ref__title">${esc(r.refCase.t)}</span>
        <span class="badge ${refCls}">相似度 ${esc(r.refCase.rel || '—')} · ${Number(r.refCase.ratio ?? 0).toFixed(2)}</span>
        ${r.refCase.src ? `<a class="link-btn" href="${r.refCase.sid != null ? '/case.html?id='+encodeURIComponent(r.refCase.sid) : esc(r.refCase.src)}" target="_blank" rel="noopener noreferrer">查看案例 ${icons.external(12)}</a>` : ''}
        <button type="button" class="link-btn link-btn--danger" data-action="remove-ref" data-rid="${r.id}">移除</button>` : `<span class="muted">未挂参考案例</span>`}
      ${r.activityName ? `<span class="req-ref__label">自动关联活动</span><span class="req-ref__title">${esc(r.activityName)}</span>` : ''}
      <span class="req-ref__spacer"></span>
      ${refSelect}
    </div>
  </article>`;
}

function reqFooterText(s) {
  const m = s.metrics;
  return `共 ${m.requirementCount} 条 AI 需求 · 三件事已写齐 ${m.completeRequirementCount} 条`;
}

function s04Html(state) {
  const s = state.survey;
  const reqs = (s.requirements || []).filter(r=>!r.focusCard);
  const m = s.metrics;
  return `
  <section class="screen screen--survey">
    ${topbar({ variant: 'survey', survey: s, step: 's04', saveState: state.saveState, saveAt: state.saveAt })}
    <div class="page page--survey page--guided">
      ${surveyGuideHtml('s04', { requirement: reqs[0] })}
      <div class="survey-flow">
      ${pageHeader({
        eyebrow: '第四阶段 · 明确的 AI 需求清单',
        title: '把值得做的场景，逐条加进 AI 需求清单',
        desc: '填齐改善场景后自动汇总。其他需求可用一段话生成草案，或手动新增。'
      })}

      <div class="kp-grid">
        <div class="kp"><span class="kp__num">①</span><div><b>AI 要解决的问题</b><p>谁在什么情况下做什么？哪里耗时或容易出错？希望 AI 处理哪一步？</p></div></div>
        <div class="kp"><span class="kp__num">②</span><div><b>输入</b><p>来源系统、文件格式、关键字段、获取权限。</p></div></div>
        <div class="kp"><span class="kp__num">③</span><div><b>输出</b><p>给谁使用、交付格式、内容与异常处理方式。</p></div></div>
      </div>

      <section class="card pad case-panel" id="casePanel">${casePanelHtml(state)}</section>

      <section class="card pad draft-card">
        <label class="field field--block">
          <span class="field__label">用一段话描述需求</span>
          <textarea class="input" id="draftText" rows="3" maxlength="4000" placeholder="例如：每周人工核对订单很耗时，希望 AI 根据 ERP 订单明细和发货记录，自动生成异常清单，标明差异原因，交给业务员复核。">${esc(state.ui.draftText || '')}</textarea>
        </label>
        <div class="draft-row">
          <button type="button" class="btn btn--primary" data-action="generate-draft">${icons.spark(16)} 生成需求草案</button>
        </div>
        <p class="hint">系统会根据描述和岗位上下文自动关联业务活动。点击生成会将描述发送给 DeepSeek（含示例体验），请勿填写敏感信息。</p>
      </section>

      <div class="req-list" id="reqList">
        ${reqs.length ? reqs.map(r => reqCardHtml(state, r)).join('') : `<div class="card card--empty">${emptyState({
          icon: 'spark',
          title: '还没有单独添加的需求',
          desc: '可在上方描述需求生成草案，或在下方手动新增。'
        })}</div>`}
      </div>

      <button type="button" class="btn btn--primary-soft wide-add" data-action="add-req">${icons.plus(18)} 新增 AI 需求</button>
      <footer class="step-bar">
        <div class="step-bar__hint" id="reqFoot">${reqFooterText(s)}</div>
        <div class="step-bar__actions">
          <button type="button" class="btn btn--ghost" data-action="goto-step" data-step="s03">上一步</button>

          <button type="button" class="btn btn--primary" data-action="next-step" data-from="s04">进入第五阶段：在用 AI 场景 ${icons.chevronRight(14)}</button>
        </div>
      </footer>
      </div>
    </div>
  </section>`;
}

/* ------------------------------- S05 ------------------------------- */

function scenarioLabel(label) {
  const required = label.endsWith(' *');
  return `${esc(required ? label.slice(0, -2) : label)}${required ? ' <i class="req">*</i>' : ''}`;
}

function scenarioSelect(index, field, label, values, current, empty = '请选择') {
  return `<label class="field"><span class="field__label">${scenarioLabel(label)}</span>
    <select class="input" data-bind="aiScenario.${field}" data-index="${index}" aria-label="${esc(label)}">
      <option value="">${esc(empty)}</option>
      ${values.map((value) => `<option value="${esc(value)}" ${value === current ? 'selected' : ''}>${esc(value)}</option>`).join('')}
    </select>
  </label>`;
}

function scenarioText(index, field, label, value, placeholder = '', multiline = false, hint = '') {
  const control = multiline
    ? `<textarea class="input scenario-textarea" rows="3" data-bind="aiScenario.${field}" data-index="${index}" placeholder="${esc(placeholder)}">${esc(value || '')}</textarea>`
    : `<input class="input" type="text" data-bind="aiScenario.${field}" data-index="${index}" value="${esc(value || '')}" placeholder="${esc(placeholder)}">`;
  return `<label class="field ${multiline ? 'field--block' : ''}"><span class="field__label">${scenarioLabel(label)}${hint ? `<span class="field__hint">${esc(hint)}</span>` : ''}</span>${control}</label>`;
}

function scenarioChoice(index, field, label, options, current) {
  return `<div class="scenario-choice"><span class="field__label">${scenarioLabel(label)}</span>
    <div class="chips">${options.map((value) => `<button type="button" class="chip ${current === value ? 'is-on' : ''}" data-action="set-scenario-attr" data-index="${index}" data-field="${field}" data-value="${esc(value)}" aria-pressed="${current === value}">${esc(value)}</button>`).join('')}</div>
  </div>`;
}

function scenarioCardHtml(scenario, index, state) {
  const isAgent = scenario.isAgent || '不确定';
  const isSkill = scenario.isSkill || '不确定';
  return `<article class="card scenario-card" data-scenario-card="${esc(scenario.id)}">
    <header class="scenario-card__head">
      <div class="scenario-card__title">
        <span class="req-code">AI-${String(index + 1).padStart(2, '0')}</span>
        <div><h3>在用场景 ${index + 1}</h3><span class="hint">按实际使用情况填写，不确定项请明确选择「不确定」</span></div>
      </div>
      <button type="button" class="link-btn link-btn--danger" data-action="delete-scenario" data-index="${index}">删除场景</button>
    </header>

    <section class="scenario-section">
      <div class="scenario-section__head"><span class="sec-no">01</span><h4>场景概况</h4></div>
      <div class="form-grid form-grid--2">
        ${scenarioText(index, 'name', '场景名称 *', scenario.name, '例如：合同条款自动审查')}
        ${scenarioSelect(index, 'status', '使用状态 *', aiScenarioStatuses, scenario.status)}
      </div>
      ${scenarioText(index, 'content', '场景内容 *', scenario.content, '写清楚谁在什么触发条件下使用、AI 具体处理什么、输入是什么、产出交给谁。', true, '这是本次调研的核心内容')}
    </section>

    <section class="scenario-section">
      <div class="scenario-section__head"><span class="sec-no">02</span><h4>流程与 SOP</h4></div>
      ${scenarioChoice(index, 'hasSop', '是否已有 SOP *', aiScenarioSopOptions, scenario.hasSop)}
    </section>

    <section class="scenario-section">
      <div class="scenario-section__head"><span class="sec-no">03</span><h4>智能体、Skill 与技术属性</h4></div>
      <div class="scenario-tech-grid">
        <div>
          ${scenarioChoice(index, 'isAgent', '是否为智能体（Agent）*', aiTriStates, isAgent)}
          ${isAgent === '是' ? scenarioSelect(index, 'agentMode', '智能体工作方式 *', aiAgentModes, scenario.agentMode) : ''}
        </div>
        <div>
          ${scenarioChoice(index, 'isSkill', '是否为 Skill *', aiTriStates, isSkill)}
        </div>
        <div>
          ${scenarioChoice(index, 'hardwareSoftware', '是否软硬件结合 *', aiTriStates, scenario.hardwareSoftware)}
          ${scenario.hardwareSoftware === '是' ? scenarioText(index, 'hardwareDetails', '软硬件组成 *', scenario.hardwareDetails, '例如：摄像头 + 边缘盒子 + 识别平台') : ''}
        </div>
        <div>
          ${scenarioChoice(index, 'embeddedInSystem', '是否嵌入业务系统 *', aiTriStates, scenario.embeddedInSystem)}
        </div>
      </div>
    </section>
  </article>`;
}

function s05Html(state) {
  const s = state.survey;
  const form = s.form || {};
  const use = form.aiScenarioUse || '';
  const scenarios = Array.isArray(form.aiScenarios) ? form.aiScenarios : [];
  const issuesNow = issues(form)[4];
  const stats = {
    total: scenarios.length,
    agents: scenarios.filter((x) => x.isAgent === '是').length,
    embedded: scenarios.filter((x) => x.embeddedInSystem === '是').length,
    hardware: scenarios.filter((x) => x.hardwareSoftware === '是').length
  };
  const gate = `<section class="card pad ai-use-gate">
    <div class="card-title-row"><h3 class="card-title">当前是否已有正在使用的 AI 场景？<i class="req">*</i></h3><span class="hint">只调研已经投入实际使用的场景，不含仅听说或计划尝试的工具。</span></div>
    <div class="choice-grid">
      <button type="button" class="choice-card ${use === '有' ? 'is-on' : ''}" data-action="set-ai-scenario-use" data-value="有" aria-pressed="${use === '有'}">
        <b>有在用场景</b><span>逐项记录场景内容、SOP、智能体、Skill、软硬件结合与系统嵌入情况。</span>
      </button>
      <button type="button" class="choice-card ${use === '无' ? 'is-on' : ''}" data-action="set-ai-scenario-use" data-value="无" aria-pressed="${use === '无'}">
        <b>暂无在用场景</b><span>明确记录目前没有已投入使用的 AI 场景，可直接进入汇总。</span>
      </button>
    </div>
  </section>`;
  const withUse = use === '有' ? `
    <div class="stat-grid stat-grid--4 scenario-stats">
      <div class="stat"><span class="stat__label">已记录在用场景</span><div class="stat__val"><b>${stats.total}</b><small>项</small></div></div>
      <div class="stat stat--green"><span class="stat__label">智能体场景</span><div class="stat__val"><b>${stats.agents}</b><small>项</small></div></div>
      <div class="stat"><span class="stat__label">嵌入业务系统</span><div class="stat__val"><b>${stats.embedded}</b><small>项</small></div></div>
      <div class="stat"><span class="stat__label">软硬件结合</span><div class="stat__val"><b>${stats.hardware}</b><small>项</small></div></div>
    </div>
    <div class="scenario-list" id="scenarioList">
      ${scenarios.length ? scenarios.map((item, i) => scenarioCardHtml(item, i, state)).join('') : `<div class="card card--empty">${emptyState({
        icon: 'spark',
        title: '还没有在用 AI 场景',
        desc: '点击下方按钮，至少添加一项已经投入使用的场景。'
      })}</div>`}
    </div>
    <button type="button" class="btn btn--primary-soft wide-add" data-action="add-ai-scenario">${icons.plus(18)} 添加一项在用 AI 场景</button>` : '';
  return `
  <section class="screen screen--survey">
    ${topbar({ variant: 'survey', survey: s, step: 's05', saveState: state.saveState, saveAt: state.saveAt })}
    <div class="page page--survey page--guided">
      ${surveyGuideHtml('s05')}
      <div class="survey-flow">
      ${pageHeader({
        eyebrow: '第五阶段 · 在用 AI 场景',
        title: '盘点现在已经用起来的 AI，而不只是计划做什么',
        desc: '逐项写清实际场景内容、是否有 SOP、是否智能体、是否 Skill、是否软硬件结合，以及是否嵌入业务系统。'
      })}
      <div class="ai-stage-anchor"></div>
      ${gate}
      ${withUse}
      <footer class="step-bar">
        <div class="step-bar__hint" id="aiScenarioFoot">${use ? (issuesNow.length ? `还有 ${issuesNow.length} 项待补充：${esc(issuesNow[0])}` : `已完成 ${stats.total || 0} 项在用 AI 场景记录`) : '请先选择当前是否有正在使用的 AI 场景'}</div>
        <div class="step-bar__actions">
          <button type="button" class="btn btn--ghost" data-action="goto-step" data-step="s04">上一步</button>
          <button type="button" class="btn btn--primary" data-action="next-step" data-from="s05">检查并进入第六阶段：查看汇总 ${icons.chevronRight(14)}</button>
        </div>
      </footer>
      </div>
    </div>
  </section>`;
}

/* ------------------------------- S06 ------------------------------- */

function s06Html(state) {
  const s = state.survey;
  const p = s.profile;
  const m = s.metrics;
  const submitted = s.status === 'submitted';
  const allTools = [...p.aiTools, ...p.models];
  const toolText = allTools.length ? `${allTools.slice(0, 3).join('、')} 等 ${allTools.length} 项` : '—';
  const matrix = s.activities.filter(a => a.included);
  const focusIds = new Set(s.form?.activities.filter(a => a.focus).map(a => a.id));
  const banner = submitted ? `
    <div class="submit-banner">
      <div class="submit-banner__left">
        <span class="badge badge--green">${icons.check(12)} 已提交</span>
        <div><b>调研已完成</b><span>提交于 ${esc(fmtDate(s.submittedAt))} · 调研编号 ${esc(s.id)}</span></div>
      </div>
      <div class="submit-banner__exports">
        <a class="btn btn--ghost btn--sm" href="${exportUrl(s.id, 'md')}">${icons.download(14)} Markdown 报告</a>
        <a class="btn btn--ghost btn--sm" href="${exportUrl(s.id, 'csv-activities')}">${icons.download(14)} 活动 CSV</a>
        <a class="btn btn--ghost btn--sm" href="${exportUrl(s.id, 'csv-requirements')}">${icons.download(14)} 需求 CSV</a>
        <a class="btn btn--ghost btn--sm" href="${exportUrl(s.id, 'csv-ai-scenarios')}">${icons.download(14)} 在用 AI CSV</a>
        <a class="btn btn--ghost btn--sm" href="${exportUrl(s.id, 'json')}">${icons.download(14)} JSON</a>
      </div>
    </div>` : '';

  return `
  <section class="screen screen--survey">
    ${topbar({ variant: 'survey', survey: s, step: 's06', saveState: state.saveState, saveAt: state.saveAt })}
    <div class="page page--survey">
      ${pageHeader({
        eyebrow: `第六阶段 · 汇总提交 · ${p.surveyDate || '未填日期'}`,
        title: s.demo ? '示例体验汇总' : submitted ? '这份岗位调研已经提交' : '这份岗位调研可以交出去了',
        desc: s.demo ? '试填内容只在本次体验中保留，不参与调研统计和 AI 需求池。' : submitted ? '可查看、导出或选择「修改调研」更新原记录。' : '查看岗位、全部业务活动、AI 需求与在用 AI 场景，确认后提交。'
      })}
      ${banner}

      <section class="card pad summary-card">
        <div class="summary-grid">
          <div class="summary-col">
            <div class="summary-col__head"><h3>填写人与岗位</h3><span>第一阶段 · 填写人画像</span></div>
            <div class="kv-grid">
              <div><span>工号</span><b>${esc(p.employeeNo || '—')}</b></div>
              <div><span>姓名</span><b>${esc(p.name || '—')}</b></div>
              <div><span>部门</span><b>${esc(p.department || '—')}</b></div>
              <div><span>岗位</span><b>${esc(p.role || '—')}</b></div>
              <div><span>AI 工具与模型</span><b>${esc(toolText)}</b></div>
            </div>

          </div>
          <div class="summary-divider" aria-hidden="true"></div>
          <div class="summary-col">
            <div class="summary-col__head"><h3>岗位定位</h3><span>第二阶段 · 系统预设 + 业务补充</span></div>
            <p class="summary-pos">${esc(s.positioning || '未填写岗位定位')}</p>
            ${p.summary && p.summary !== s.positioning ? `<p class="summary-summary">${esc(p.summary)}</p>` : ''}
            <div class="duty-chips">
              ${s.duties.length ? s.duties.map(d => `<span class="duty-chip">${esc(d.name || '未命名职责')}</span>`).join('') : '<span class="muted">暂无职责</span>'}
            </div>
          </div>
        </div>
      </section>

      <div class="stat-grid stat-grid--4">
        <div class="stat"><span class="stat__label">已纳入盘点的业务活动</span><div class="stat__val"><b>${m.includedCount}</b><small>条</small></div></div>
        <div class="stat stat--green"><span class="stat__label">希望改善的活动</span><div class="stat__val"><b>${matrix.filter(a => focusIds.has(a.id)).length}</b><small>条</small></div></div>
        <div class="stat"><span class="stat__label">团队年工时上界</span><div class="stat__val"><b>${fmt1(m.totalAnnualHours)}</b><small>h / 年</small></div></div>
        <div class="stat"><span class="stat__label">明确的 AI 需求</span><div class="stat__val"><b>${m.requirementCount}</b><small>条 · 三件事齐 ${m.completeRequirementCount} 条</small></div></div>
      </div>

      <section class="card s05-block">
        <div class="card-head">
          <div><h3 class="card-title">已纳入的业务矩阵</h3><span class="sub">共 ${matrix.length} 项</span></div>
        </div>
        <div class="table-wrap"><table class="data-table cand-table">
          <thead><tr><th>业务活动</th><th>业务描述</th><th>交付物</th><th>改善意愿</th><th>团队年工时上界</th><th>详情</th></tr></thead>
          <tbody>${matrix.map(a => `<tr>
            <td><b class="td-main">${esc(a.name)}</b></td>
            <td>${esc(a.description || '—')}</td>
            <td>${esc(a.deliverable || '—')}</td>
            <td>${focusIds.has(a.id) ? '希望改善' : '—'}</td>
            <td>${a.hoursFilled ? fmt1(a.annualHours)+' h' : '—'}</td>
            <td><button type="button" class="link-btn" data-action="view-activity-detail" data-id="${esc(a.id)}">查看详情</button></td></tr>`).join('')}</tbody>
        </table></div>
      </section>

      <section class="card s05-block">
        <div class="card-head">
          <div><h3 class="card-title">明确的 AI 需求</h3><span class="sub">共 ${m.requirementCount} 条 · 评审立项最小单元</span></div>
        </div>
        ${s.requirements.length ? `<div class="s05-req-list">
          ${s.requirements.map(r => `<div class="s05-req-row">
            <span class="req-code">${r.code}</span>
            <div class="s05-req-name"><b>${esc(r.name || '未命名需求')}</b><span class="td-sub">${esc(r.activityName || '未关联活动')}</span></div>
            <span class="badge ${r.complete ? 'badge--green' : 'badge--amber'}">${r.complete ? '三件事已写齐' : (r.threeReady ? '缺需求名称' : '三件事待补齐')}</span>
            <button type="button" class="link-btn" data-action="view-req" data-rid="${r.id}">查看详情 ${icons.chevronRight(12)}</button>
          </div>`).join('')}
        </div>` : emptyState({ icon: 'spark', title: '暂无 AI 需求', desc: esc(s.form?.skip || (submitted ? '未提交独立需求' : '可回到第四阶段生成需求草案或手写一条。')), action: submitted ? '' : `<button class="btn btn--ghost btn--sm" data-action="goto-step" data-step="s04">回到 AI 需求</button>` })}
      </section>

      <section class="card s05-block">
        <div class="card-head">
          <div><h3 class="card-title">在用 AI 场景</h3><span class="sub">${s.form?.aiScenarioUse === '无' ? '当前暂无在用场景' : `共 ${s.form?.aiScenarios?.length || 0} 项`}</span></div>
          ${!submitted ? `<button type="button" class="link-btn" data-action="goto-step" data-step="s05">${icons.edit(13)} 编辑在用场景</button>` : ''}
        </div>
        ${s.form?.aiScenarioUse === '有' && s.form?.aiScenarios?.length ? `<div class="scenario-summary-list">
          ${s.form.aiScenarios.map((item, i) => `<article class="scenario-summary">
            <div class="scenario-summary__head">
              <span class="req-code">AI-${String(i + 1).padStart(2, '0')}</span>
              <b>${esc(item.name || '未命名场景')}</b>
              <span class="badge badge--dim">${esc(item.status || '状态未填')}</span>
              <span class="badge ${item.isAgent === '是' ? 'badge--green' : 'badge--dim'}">${item.isAgent === '是' ? '智能体' : item.isAgent === '否' ? '非智能体' : '智能体待确认'}</span>
              <span class="badge ${item.isSkill === '是' ? 'badge--green' : 'badge--dim'}">${item.isSkill === '是' ? 'Skill' : item.isSkill === '否' ? '非 Skill' : 'Skill 待确认'}</span>
              <span class="badge ${item.embeddedInSystem === '是' ? 'badge--green' : 'badge--dim'}">${item.embeddedInSystem === '是' ? '已嵌入系统' : item.embeddedInSystem === '否' ? '未嵌入系统' : '嵌入待确认'}</span>
            </div>
            <p>${esc(item.content || '场景内容待补充')}</p>
            <div class="scenario-summary__meta">
              <span><b>SOP</b> ${esc(item.hasSop || '—')}</span>
              <span><b>是否 Skill</b> ${esc(item.isSkill || '—')}</span>
              <span><b>软硬件结合</b> ${esc(item.hardwareSoftware || '—')}</span>
            </div>
          </article>`).join('')}
        </div>` : s.form?.aiScenarioUse === '无' ? emptyState({ icon: 'doc', title: '当前暂无在用 AI 场景', desc: s.form?.noAiScenarioNote || '填写人已确认目前没有投入使用的 AI 场景。' }) : emptyState({ icon: 'spark', title: '尚未填写在用 AI 场景', desc: '请回到第五阶段确认当前是否有正在使用的 AI 场景。', action: submitted ? '' : `<button class="btn btn--ghost btn--sm" data-action="goto-step" data-step="s05">去第五阶段填写</button>` })}
      </section>

      <footer class="step-bar step-bar--submit">
        ${s.demo ? `<span>仅供体验 · 退出后清除</span>
          <div class="step-bar__actions"><button class="btn btn--ghost" data-action="goto-step" data-step="s05">上一步</button>
          <button class="btn btn--primary" data-action="home">结束体验</button></div>` : `
        <a class="btn btn--ghost btn--sm" href="/api/quick/report?format=xlsx&status=&id=${esc(s.id)}" download>导出 Excel</a>
        <div class="step-bar__actions">
          ${submitted ? `
            <button type="button" class="btn btn--primary-soft" data-action="reopen-survey" data-id="${s.id}">修改调研</button>
            <button type="button" class="btn btn--ghost" data-action="duplicate-survey"  data-id="${s.id}">${icons.copy(14)} 复制为新调研</button>
            <button type="button" class="btn btn--primary" data-action="go-records">返回调研记录</button>
          ` : `
            <button type="button" class="btn btn--ghost" data-action="goto-step" data-step="s05">上一步</button>
            <a class="btn btn--ghost" href="${exportUrl(s.id, 'md')}">${icons.download(14)} 导出 Markdown</a>
            <button type="button" class="btn btn--primary btn--lg" data-action="submit-survey" id="submitBtn">${s.revising ? '重新提交' : '提交整体需求'}</button>
          `}
        </div>`}
      </footer>
    </div>
  </section>`;
}

/* ------------------------------- S05 requirement detail modal ------------------------------- */

function renderReqModal(state, rid) {
  const s = state.survey;
  const r = s.requirements.find(x => x.id === rid);
  if (!r) return '';
  const refCls = r.refCase?.rel === '高' ? 'badge--green' : r.refCase?.rel === '中' ? 'badge--amber' : 'badge--dim';
  const block = (label, text, cls = '') => `<div class="req-detail__block ${cls}"><span>${esc(label)}</span><p>${esc(text || '—')}</p></div>`;
  return `<div class="modal-backdrop" data-action="close-modal-backdrop">
    <div class="modal modal--req" role="dialog" aria-modal="true" aria-label="需求详情">
      <header class="modal__head">
        <div class="modal__eyebrow">REQUIREMENT · 需求详情</div>
        <button type="button" class="icon-btn" data-action="close-modal" aria-label="关闭">${icons.close(18)}</button>
      </header>
      <div class="req-detail__title">
        <span class="req-code">${r.code}</span>
        <h3>${esc(r.name || '未命名需求')}</h3>
        <span class="badge ${r.complete ? 'badge--green' : 'badge--amber'}">${r.complete ? '三件事已写齐' : '待补齐'}</span>
      </div>
      <div class="req-detail__meta">
        <div><span>关联活动</span><b>${esc(r.activityName || '未关联')}</b></div>
        <div><span>更新时间</span><b>${esc(fmtDate(r.updatedAt))}</b></div>
      </div>
      <div class="req-detail__body">
        ${block('① 现有流程、痛点和目标', r.problem)}
        ${block('② 输入资料及来源', r.input)}
        ${block('③ 输出成果及使用人', r.output)}
        ${block('验收标准', r.acceptance)}
        <div class="req-detail__block req-detail__ref">
          <span>${icons.spark(13)} 参考案例</span>
          ${r.refCase ? `<p><b>${esc(r.refCase.t)}</b> <span class="badge ${refCls}">相似度 ${esc(r.refCase.rel || '—')} · ${Number(r.refCase.ratio ?? 0).toFixed(2)}</span>${r.refCase.src ? ` <a class="link-btn" href="${r.refCase.sid != null ? '/case.html?id='+encodeURIComponent(r.refCase.sid) : esc(r.refCase.src)}" target="_blank" rel="noopener noreferrer">查看案例 ${icons.external(12)}</a>` : ''}</p>` : '<p class="muted">未挂参考案例</p>'}
        </div>
      </div>
      <footer class="modal__foot">
        <div class="modal__foot-hint">${s.status === 'submitted' ? '已提交 · 只读' : '可回到第四阶段继续修改'}</div>
        <div class="modal__foot-actions">
          ${s.status !== 'submitted' ? `<button type="button" class="btn btn--ghost" data-action="goto-step" data-step="s04">去第四阶段编辑</button>` : ''}
          <button type="button" class="btn btn--primary" data-action="close-modal">关闭</button>
        </div>
      </footer>
    </div>
  </div>`;
}

function renderActivityDetailModal(state, id) {
  const s = state.survey;
  const activity = s.activities.find((item) => item.id === id);
  if (!activity) return '';
  const detail = (s.form?.activities || []).find((item) => item.id === id) || {};
  const duty = s.duties.find((item) => item.id === detail.duty);
  const focused = !!detail.focus;
  const block = (label, text) => `<div class="req-detail__block"><span>${esc(label)}</span><p>${esc(text || '—')}</p></div>`;
  return `<div class="modal-backdrop" data-action="close-modal-backdrop">
    <div class="modal modal--req" role="dialog" aria-modal="true" aria-label="活动填写详情">
      <header class="modal__head">
        <div class="modal__eyebrow">FILL DETAIL · 当前填写详情</div>
        <button type="button" class="icon-btn" data-action="close-modal" aria-label="关闭">${icons.close(18)}</button>
      </header>
      <div class="req-detail__title">
        <h3>${esc(activity.name || '未命名活动')}</h3>
        <span class="badge ${focused ? 'badge--green' : 'badge--dim'}">${focused ? '希望改善' : '未标记希望改善'}</span>
      </div>
      <div class="req-detail__meta">
        <div><span>自动匹配职责</span><b>${esc(duty?.name || '待关联')}</b></div>
        <div><span>预计年工时</span><b>${activity.hoursFilled ? fmt1(activity.annualHours) + ' h / 年' : '未填写'}</b></div>
        <div><span>预计耗时</span><b>${activity.hoursFilled ? `${fmt1(activity.monthlyCount)} 次/月 · ${fmt1(activity.minutes)} 分钟/次` : '—'}</b></div>
      </div>
      <div class="req-detail__body">
        ${focused
          ? block('痛点描述', sceneInputValue(detail, 'pains', s.form?.config)) +
            block('用到哪些资料', sceneInputValue(detail, 'inputs', s.form?.config)) +
            block('希望 AI 帮忙做什么', sceneInputValue(detail, 'actions', s.form?.config)) +
            block('希望得到什么结果', sceneInputValue(detail, 'outputs', s.form?.config))
          : '<div class="req-detail__block"><span>AI 需求详细填写</span><p>该活动未标记「希望改善」，因此只记录了预计耗时。</p></div>'}
      </div>
      <footer class="modal__foot">
        <div class="modal__foot-hint">${s.status === 'submitted' ? '已提交 · 只读' : '当前填写内容与第 3、4 阶段保持一致'}</div>
        <div class="modal__foot-actions">
          <button type="button" class="btn btn--primary" data-action="close-modal">关闭</button>
        </div>
      </footer>
    </div>
  </div>`;
}

/* ------------------------------- export modal ------------------------------- */

function renderExportModal(state, surveyId) {
  const opts = [
    ['md', 'Markdown 调研报告', '完整汇总 + 附录清单，适合贴进文档 / 飞书', icons.doc(18)],
    ['csv-activities', '业务活动 CSV', '全量活动字段，含初筛未通过项，可用 Excel 打开', icons.download(18)],
    ['csv-requirements', 'AI 需求 CSV', '12 列需求清单，含三件事、验收标准与参考案例', icons.download(18)],
    ['csv-ai-scenarios', '在用 AI 场景 CSV', '场景内容、SOP、智能体、Skill、软硬件结合与系统嵌入明细', icons.download(18)],
    ['json', 'JSON 原始数据', '完整结构化数据，便于二次处理或归档', icons.copy(18)]
  ];
  return `<div class="modal-backdrop" data-action="close-modal-backdrop">
    <div class="modal modal--export" role="dialog" aria-modal="true" aria-label="导出调研">
      <header class="modal__head">
        <div class="modal__eyebrow">EXPORT · 导出交付物</div>
        <button type="button" class="icon-btn" data-action="close-modal" aria-label="关闭">${icons.close(18)}</button>
      </header>
      <div class="export-body">
        <h3>选择导出格式</h3>
        <p class="hint">下载文件由服务端基于最新数据实时生成；中文 CSV 已带 UTF-8 BOM，可直接用 Excel 打开。</p>
        <div class="export-grid">
          ${opts.map(([fmt, title, desc, ic]) => `<a class="export-opt" href="${exportUrl(surveyId, fmt)}" download>
            <span class="export-opt__ico">${ic}</span>
            <span class="export-opt__txt"><b>${title}</b><span>${desc}</span></span>
            <span class="export-opt__go">${icons.download(15)}</span>
          </a>`).join('')}
        </div>
      </div>
      <footer class="modal__foot">
        <div class="modal__foot-hint">调研编号：${esc(surveyId)}</div>
        <div class="modal__foot-actions"><button type="button" class="btn btn--ghost" data-action="close-modal">关闭</button></div>
      </footer>
    </div>
  </div>`;
}

/* ------------------------------- main export ------------------------------- */

export function renderSurvey(state) {
  switch (state.step) {
    case 's02': return s02Html(state);
    case 's03': return s03Html(state);
    case 's04': return s04Html(state);
    case 's05': return s05Html(state);
    case 's06': return s06Html(state);
    default: return s01Html(state);
  }
}

export function renderOverlays(state) {
  const m = state.ui.modal;
  if (!m) return '';
  if (m.type === 'logic') {
    return `<div class="modal-backdrop" data-action="close-modal-backdrop">
      <div class="modal modal--logic" role="dialog" aria-modal="true" aria-label="填写说明">
        <header class="modal__head">
          <div class="modal__eyebrow">${icons.info(14)} 填写说明</div>
          <button type="button" class="icon-btn" data-action="close-modal" aria-label="关闭">${icons.close(18)}</button>
        </header>
        <div class="logic-body">${logicModalBody(m.guide, m.step)}</div>
        <footer class="modal__foot">
          <div class="modal__foot-hint"><a class="link-btn" href="/filling-guide.md" download="九典AI业务调研-填写说明.md">下载完整填写说明</a></div>
          <div class="modal__foot-actions"><button type="button" class="btn btn--primary" data-action="close-modal">知道了</button></div>
        </footer>
      </div>
    </div>`;
  }
  if (m.type === 'activity' && state.survey) return renderActivityModal(state, m);
  if (m.type === 'req' && state.survey) return renderReqModal(state, m.rid);
  if (m.type === 'activity-detail' && state.survey) return renderActivityDetailModal(state, m.id);
  if (m.type === 'export') return renderExportModal(state, m.surveyId);
  return '';
}

export function surveyScreenTitle(step) {
  return STEPS.find(s => s.key === step)?.label || '';
}
