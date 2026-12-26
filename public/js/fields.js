import { refreshMatrix } from './views/survey.js';
import { esc as e, toast } from './ui.js';
import * as M from './model.js';
const root = document.getElementById('app'),
  $ = (id) => document.getElementById(id);
let state,
  queue,
  leave,
  selected = 0,
  previousId,
  busy = false,
  lastAction = Date.now(),
  tick = Date.now();
const edit = () => state?.screen === 'survey' && state.survey?.status === 'draft' && !!state.survey.form;
const notify = (message) => toast(message, 'info', 3000);
let s;
export function connect(owner, save, exit) {
  state = owner;
  queue = save;
  leave = exit;
}
function current() {
  const a = state.survey;
  s = a.form;
  s.step = Number(state.step.slice(1)) - 1;
  s.duties = a.duties.map((d, i) => ({
    ...d,
    owner: s.duties.find((x) => x.id === d.id)?.owner || '',
    id: d.id || 'd' + i
  }));
  Object.assign(s, {
    name: a.profile.name,
    employeeNo: a.profile.employeeNo,
    role: a.profile.role,
    department: a.profile.department
  });
  if (s.step === 3) {
    for (const activity of s.activities || []) {
      let guided = false;
      for (const key of M.sceneTextKeys) {
        if (!M.isPresetSceneText(activity, key, s.config)) continue;
        const guide = M.sceneTextValue(activity, key, s.config);
        if (!guide) continue;
        activity.sceneGuides ||= {};
        activity.sceneGuides[key] = guide;
        activity[key] = [];
        guided = true;
      }
      if (guided) {
        activity.response = '';
      }
    }
  }
  return s;
}
function mark() {
  if (!edit()) return;
  current();
  if (!s.integrated) {
    s.section ||= s.config.section;
    s.batch ||= s.config.batch;
  }
  s.integrated = true;
  for (const item of M.focus(s)) {
    if (!item.level) item.level = '一般';
    if (!item.goal) item.goal = '节省时间';
    if (!item.response || item.response === '自动生成')
      item.response = M.sceneError(item) ? '' : '自动生成';
  }
  queue({ form: s });
}
export function checkpoint() {
  if (edit() && state.survey.form.integrated) {
    current();
    track();
    mark();
  }
}
export function missing(step) {
  if (!edit()) return '';
  const f = current();
  if (!f.integrated) return '';
  const errors = M.issues(f);


  if (step === 3) {
    const pending = (state.survey.requirements || []).filter((item) => !item.focusCard && !item.complete);
    if (pending.length) return '请补全或删除尚未填写的 AI 需求';
  }
  return errors[step][0] || '';
}
export function syncModal(a, key) {
  if (!edit()) return;
  const x = current().activities.find((x) => x.id === a.id);
  if (!x) return;
  if (['monthlyCount', 'minutes', 'people'].includes(key)) {
    if (key === 'monthlyCount') {
      x.unit = '每月';
      x.count = a.monthlyCount ?? '';
    } else x[key] = a[key] ?? '';
    x.source = '本人估算';
    x.checked = false;
    const button = root.querySelector('[data-time-options] button');
    if (button) button.textContent = '核对本人耗时（选填）';
  }
  // Follow edits to reused values without overwriting independent selections.
  if (key==='dataUsed' || key==='deliverable') {
    const [list,old]=key==='dataUsed'?['inputs',x.materials]:['outputs',x.deliverable];
    if (x[list].includes(old) || !x[list].length)
      x[list]=distinct([...x[list].filter(v=>v!==old),a[key]]);
  }
  if (['systems', 'deliverable', 'name', 'description'].includes(key)) x[key] = a[key];
  if (key==='sensitive' && !a.sensitive) x.sensitiveTypes=[];
  if (key === 'dataUsed') x.materials = a.dataUsed;
  x.response = '';
  s.signed = false;
  if (['sensitive', 'standardProcess', 'dataForm'].includes(key)) {
    if (key === 'sensitive') x.risk = a.sensitive ? '涉及' : '不涉及';
    if (key === 'standardProcess') x.rule = a.standardProcess ? '明确' : '没有';
    if (key === 'dataForm') x.access = { apply: '需申请', none: '无法获取' }[a.dataForm] || '直接获取';
  }
  if (s.integrated) mark();
}
const field = (path) => path.split('.').reduce((o, k) => o?.[k], { s });
const write = (path, value) => {
  const keys = path.split('.'),
    k = keys.pop();
  field(keys.join('.'))[k] = value;
};
const btn = (name, label, cls = '', attr = '') =>
  `<button class="${name === 'chip' ? 'chip ' + (cls ? 'is-on' : '') : 'btn ' + ({ primary: 'btn--primary', soft: 'btn--primary-soft', chosen: 'btn--primary-soft', link: 'btn--ghost btn--sm' }[cls] || 'btn--ghost')} ${cls}" data-do="${e(name)}" ${attr}>${label}</button>`;
const options = (arr, v) => arr.map((x) => `<option ${x === v ? 'selected' : ''}>${e(x)}</option>`).join('');
const input = (key, label = '', type = 'text', hint = '', attr = '') =>
  `<label class="field"><span class="field__label">${label}</span><input class="input" aria-label="${e(label || hint || key)}" type="${type}" data-key="${key}" placeholder="${e(hint)}" value="${e(field(key))}" ${type === 'number' ? 'min="0" step="any"' : ''} ${attr}></label>`;
const select = (key, label, arr, empty = '请选择') =>
  `<label class="field"><span class="field__label">${label}</span><select class="input" aria-label="${e(label || key)}" data-key="${key}"><option value="">${empty}</option>${options(arr, field(key))}</select></label>`;
const chips = (key, values, max = 1) =>
  `<div class="chips">${values
    .map((v, i) => {
      const chosen = max === 1 ? field(key) === v : field(key)?.includes(v);
      return btn(
        'chip',
        e(v),
        chosen ? 'chosen' : '',
        `data-field="${key}" data-value="${e(v)}" data-max="${max}" aria-pressed="${!!chosen}"`
      );
    })
    .join('')}</div>`;
const section = (title, content, hint = '') =>
  `<section class="card pad"><h3 class="card-title">${title}</h3>${hint ? `<p>${hint}</p>` : ''}${content}</section>`;
const tag = (x) => `<span class="tag">${e(x)}</span>`;
const fmt = (n) => Number(n.toFixed(1)).toLocaleString('zh-CN');
const minutes = [1, 3, 4, 3, 3, 1];
function track() {
  const now = Date.now();
  if (edit() && s && s === state.survey.form && !document.hidden && now - lastAction < 90000) {
    s.times[s.step] =
      Math.round((s.times[s.step] + Math.min(5, Math.max(0, (now - tick) / 1000))) * 100) / 100;
    if (s.integrated && !busy && !state.ui.modal && now - track.saved > 15000) {
      mark();
      track.saved = now;
    }
  }
  tick = now;
}
track.saved = Date.now();
function clock() {
  if (!$('clock') || !s) return;
  const elapsed = s.times.reduce((a, b) => a + b, 0);
  const remaining = minutes.slice(s.step);
  if (s.step <= 3 && s.skip) remaining[3 - s.step] = 0;
  if (s.step <= 3 && M.focus(s).length) {
    remaining[3 - s.step] = M.focus(s).filter(a => !a.response).length * 2;
  }
  if (s.step !== 3) remaining[0] = Math.max(0, remaining[0] - s.times[s.step] / 60);
  const left = Math.max(1, Math.ceil(remaining.reduce((a, b) => a + b, 0)));
  $('clock').textContent =
    `已用 ${Math.floor(elapsed / 60)}:${String(Math.floor(elapsed % 60)).padStart(2, '0')} · 预计还需 ${left} 分钟`;
  const note =
    elapsed >= 1200
      ? '已达 20 分钟，可保存为待补充，稍后继续。'
      : elapsed >= 1080
        ? '建议先完成必答项，或保存为待补充。'
        : elapsed >= 900
          ? '可减少尚未开始的场景，选填项已收起。'
          : elapsed >= 600
            ? '请优先核对工时和重点场景。'
            : elapsed + left * 60 > 1200 ? '预计超过 20 分钟，建议优先完成 1 个重点场景。' : '';
  if ($('budget') && $('budget').textContent !== note) {
    if (elapsed >= 900) document.querySelectorAll('details.optional').forEach((el) => (el.open = false));
    $('budget').textContent = note;
  }
}
setInterval(() => {
  track();
  clock();
}, 1000);

function profile() {
  return section(
    '使用 AI 的频率',
    chips('s.usage', distinct([...(s.config.usage || M.usage), s.usage])),
    '只填写当前总体频率。常用场景改由阶段 05 的在用 AI 场景统一汇总，业务系统由阶段 03 自动汇总。'
  );
}
export function saved() {
  if (!edit()) return;
  current();
  if (state.step === 's03' && !state.ui.modal) {
    const stats = $('matrixStats'),
      grid = $('actGrid');
    if (stats && grid) {
      refreshMatrix(state, grid, stats);
      activityTags();
    }
  }
}
export function suggestSystems(role) {
  if (!edit()) return;
  current();
  const template = state.meta.roles.find((r) => r.label === role || r.names?.includes(role));
  if (template?.systems?.length && !s.systems.length) {
    s.systems = [...template.systems];
    mark();
    render();
  }
}
function render() {
  const box = $('survey-extra');
  if (!box || !state.survey?.form) return;
  current();
  if (previousId !== s.id) {
    selected = 0;

    previousId = s.id;
    tick = lastAction = Date.now();
  }
  const open = [...box.querySelectorAll('details[open]')].map((d) => d.dataset.keep);
  if (s.step === 2) {
    activityTags();
    const count=$('matrixStats')?.querySelector('.stat--green b');
    if (count) count.textContent=M.focus(s).length;
  }
  else box.innerHTML = s.step === 0 ? profile() : s.step === 3 ? scene() : '';
  box.querySelectorAll('details').forEach((d) => (d.open = open.includes(d.dataset.keep)));
  clock();
}
export function mount() {
  if (!state.survey?.form || state.screen !== 'survey') return;
  if (!edit()) return;
  const page = root.querySelector('.page--survey');
  if (!page) return;
  const main = document.querySelector('.modal__main');
  if (main && state.ui.modal?.type === 'activity' && !state.ui.modal.readOnly && !main.querySelector('[data-time-options]')) {
    current();
    const i = s.activities.findIndex(x => x.id === state.ui.modal.id);
    if (i >= 0) {
      const a = s.activities[i];
      const p = activityKey(a);
      main.querySelector('.hint-line')?.insertAdjacentHTML('afterend', `<div class="quick" data-time-options>

        ${a.source === '待核定' ? input(p+'reason','待核定原因') : btn('confirmTime:'+i, a.checked ? '✓ 已核对本人耗时' : '核对本人耗时（选填）','link')}
      </div>`);
    }
  }
  if ($('survey-extra')) return;
  const box = document.createElement('div');
  box.id = 'survey-extra';
  box.className = 'quick';
  if (edit() && !state.survey.demo) {
    page
      .querySelector('.page-head')
      ?.insertAdjacentHTML(
        'beforeend',
        '<div class="head-chip"><span id="clock"></span> <span class="c-amber" id="budget"></span></div>'
      );
    page
      .querySelector('.step-bar__actions')
      ?.insertAdjacentHTML('afterbegin', btn('pause', '保存待补充', 'link'));
  }
  if (state.step === 's01') page.querySelector('#usageFrequencySlot')?.append(box);
  if (state.step === 's02') {
    current();
    page.querySelector('.work-items-card')?.before(box);
  }
  if (state.step === 's03') page.querySelector('.act-grid').after(box);
  if (state.step === 's04') page.querySelector('.kp-grid').after(box);
  if (state.step === 's05') page.querySelector('.ai-stage-anchor')?.after(box);
  if (state.step === 's06') { current(); return; }
  render();
}
const activityKey = (a) => 's.activities.' + s.activities.indexOf(a) + '.';
function activityTags() {
  const active = M.active(s);
  for (const box of root.querySelectorAll('[data-activity-options]')) {
    const a = active.find(x => x.id === box.dataset.activityOptions);
    const tag = box.closest('.act-card').querySelector('[data-improve]');
    if (!a) { box.innerHTML = tag.innerHTML = ''; continue; }
    const i = s.activities.indexOf(a);
    const p = activityKey(a);
    tag.innerHTML = `<button type="button" class="tag tag--blue" data-do="focus:${i}" aria-pressed="${!!a.focus}">${a.focus ? '✓' : '＋'} 希望改善</button>`;
    box.replaceChildren();
  }
}
const distinct = (v) => [...new Set(v.filter(Boolean))];
function scene() {
  const items = M.focus(s);
  if (!items.length) return '';
  selected = Math.min(selected, items.length - 1);
  const a = items[selected],
    p = activityKey(a);
  const next = items.findIndex((v,j) => j !== selected && !v.response);
  const textList = (label, key, placeholder) => {
    const guide = a.sceneGuides?.[key] || M.sceneTextValue(a, key, s.config) || placeholder;
    return `<label class="field field--block">
    <span class="field__label">${e(label)}<i class="req">*</i></span>
    <textarea class="input scenario-textarea" rows="2" data-key="${p}${key}" data-scene-text="1" placeholder="${e(guide)}">${e(M.sceneInputValue(a, key, s.config))}</textarea>
  </label>`;
  };
  return (
    `<div class="sceneTabs">${items.map((v, j) => btn('scene:' + j, (v.response ? '✓ ' : '') + (j + 1) + ' · ' + e(v.name), selected === j ? 'chosen' : '')).join('')}</div>` +
    section(
      e(a.name),
      `<button type="button" class="btn btn--ghost btn--sm" data-action="open-activity" data-id="${e(a.id)}">编辑活动详情</button>` +
      `<div class="scene-sop-field"><span class="field__label">是否有 SOP<i class="req">*</i></span>${chips(p + 'sopStatus', ['有', '没有', '不确定'])}</div>` +
      textList('痛点描述', 'pains', '请用自己的话描述：哪里最耗时、最容易出错或最依赖人工？') +
      textList('用到哪些资料', 'inputs', '请描述资料来源、文件或关键字段') +
      textList('希望 AI 帮忙做什么', 'actions', '请描述希望 AI 接手的动作，例如提取信息、检查遗漏或生成初稿') +
      textList('希望得到什么结果', 'outputs', '请描述交付物、使用人和异常处理方式'),
      e(a.systems || s.systems.join('、'))
    ) +
    (a.card ? section('已编辑的需求内容',
      ['title','problem','input','output','acceptance'].map((key,i) =>
        input(p+'card.'+key, ['名称','问题','输入','输出','验收建议'][i])).join('')) : '') +
    (next >= 0 ? btn('nextScene:' + next, '继续下一项未填写场景', 'soft') : '')
  );
}
function invalidate(key) {
  if (!edit()) return;
  s.signed = false;
  if (key === 's.usage' && s.usage === '从未使用') {
    s.uses = [];
  }

  if (key.startsWith('s.activities.')) {
    const [, , i, k] = key.split('.'),
      a = s.activities[i];
    const raw=state.survey.activities.find(v=>v.id===a.id);
    if (raw && k==='risk') raw.sensitive=a.risk!=='不涉及';
    if (raw && k==='rule') raw.standardProcess=a.rule==='明确';
    if (raw && k==='access') raw.dataForm=a.access==='直接获取'
      ? (raw.dataForm==='api'?'api':'export') : a.access==='需申请'?'apply':'none';
    if (k==='duty') a.dutyExplicit=true;
    if (['unit', 'count', 'projects', 'minutes', 'people', 'source', 'reason'].includes(k)) {
      a.checked = false;
      if (k !== 'source' && a.source === '模板核定') a.source = '本人估算';
      if (a.source !== '待核定') a.reason = '';
    }
    if (k!=='impact') a.response = '';
    if (k==='production' && a.production!=='是') {
      a.productionSystem=a.productionFields=a.productionApi='';
    }
    if (k === 'risk' && a.risk !== '涉及') a.sensitiveTypes = [];
  }
  for (const a of s.activities) if (!M.active(s).includes(a)) a.focus = false;
  mark();
}

root.addEventListener('input', (ev) => {
  lastAction = Date.now();
  const t = ev.target,
    key = t.dataset.key;
  if (!key || !edit()) return;
  current();
  if (t.dataset.sceneText === '1') {
    const value = t.value.trim();
    const [, , index, field] = key.split('.');
    const activity = s.activities[Number(index)];
    if (activity) {
      activity.sceneTextEdited ||= {};
      activity.sceneTextEdited[field] = true;
    }
    write(key, value ? [value] : []);
  } else {
    write(key, t.type === 'number' && t.value !== '' ? Number(t.value) : t.value);
  }
  invalidate(key);
  if (t.tagName === 'SELECT') render();
});
function checkHours(a) {
  return a.source === '待核定' ? !!a.reason : !!M.workload(a, s.config) && a.people >= 1;
}

async function action(el) {
  if (!edit()) return;
  current();
  lastAction = Date.now();
  const [name, arg] = el.dataset.do.split(':'),
    i = Number(arg),
    a = s.activities[i],
    item = M.focus(s)[selected];

  if (name === 'pause') {
    s.status = '待补充';
    checkpoint();
    mark();
    return leave();
  }
  if (name === 'reuse') {
    if (!item.inputs.length && item.materials) item.inputs = [item.materials];
    if (!item.outputs.length && item.deliverable) item.outputs = [item.deliverable];
    if (!item.steps.length && item.hints?.length) item.steps = [...item.hints];
    invalidate(activityKey(item) + 'inputs');
    return render();
  }
  if (name === 'scene') {
    selected = i;
    render();
    return $('survey-extra').scrollIntoView({ block: 'center' });
  }
  if (name === 'chip') {
    const { field: key, value, max } = el.dataset;
    if(key.endsWith('.impact')){
      write(key,field(key)===value?'':value);
      invalidate(key);
      el.closest('.chips').outerHTML=chips(key,M.impacts);
      return;
    }
    if (max === '1') write(key, value);
    else {
      const arr = field(key);
      if (arr.includes(value)) arr.splice(arr.indexOf(value), 1);
      else if (arr.length < Number(max)) arr.push(value);
      else return notify('最多选择 ' + max + ' 项');
    }
    invalidate(key);
    return render();
  }
  if (name === 'system') {
    const v = prompt('系统名称')?.trim();
    if (v) s.systems = distinct([...s.systems, v]);
  }
  if (name === 'confirmTime') {
    if (!a.checked && !checkHours(a)) return notify('请先填好月次数和单次耗时');
    a.checked = !a.checked;
    el.textContent = a.checked ? '✓ 已核对本人耗时' : '核对本人耗时（选填）';
    mark();
    return;
  }
  if (name === 'focus') {
    a.focus = !a.focus;
    if (a.focus && !a.card) {
      if (!a.level) a.level='一般';
      if (!a.goal) a.goal='节省时间';
      if (!a.inputs.length && a.materials) a.inputs=[a.materials];
      if (!a.outputs.length && a.deliverable) a.outputs=[a.deliverable];
      if (!a.steps.length && a.hints?.length) a.steps=[...a.hints];
    }
    a.response = '';
    s.skip = '';
  }
  if (name === 'nextScene') {
    selected = i;
    render();
    return $('survey-extra').scrollIntoView({block: 'start'});
  }
  invalidate('');
  render();
}

root.addEventListener('click', async (ev) => {
  const el = ev.target.closest('[data-do]');
  if (!el || busy) return;
  busy = true;
  try {
    await action(el);
  } catch (err) {
    notify(err.message);
  } finally {
    busy = false;
  }
});
