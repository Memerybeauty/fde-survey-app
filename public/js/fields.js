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


  if (step === 3 && !M.focus(f).length && !f.skip && !state.survey.requirements.some((x) => x.complete))
    return '请添加需求，或选择暂无场景的原因';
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
const minutes = [2, 2, 5, 5, 4, 1];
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
  return (
    section(
      '日常负责的系统',
      chips('s.systems', [...new Set([...s.config.systems, ...s.systems])], 99) +
        btn('system', '＋ 其他系统', 'link')
    ) +
    section(
      '使用 AI 的频率',
      chips('s.usage', distinct([...(s.config.usage || M.usage),s.usage])) +
        (s.usage && s.usage !== '从未使用'
          ? '<h4>常用场景</h4>' +
            chips(
              's.uses',
              distinct([...s.config.uses,...s.uses]),
              99
            )
          : '') +
        '<h4>主要障碍 · 最多 2 项</h4>' +
        chips(
          's.blocks',
          distinct([...s.config.blocks,...s.blocks]),
          2
        )
    )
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
      const host=main.querySelector('[data-impact-host]');
      if(host) host.innerHTML='<div class="quick"><h4>业务影响程度 · 选填</h4>'+chips(p+'impact',M.impacts)+'</div>';
      main.querySelector('.form-grid').insertAdjacentHTML('afterbegin', `<label class="field">关联职责<select class="input" data-key="${p}duty">${s.duties.map(d => `<option value="${e(d.id)}" ${a.duty===d.id?'selected':''}>${e(d.name)}</option>`).join('')}</select></label>`);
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
  if (state.step === 's01') page.querySelector('.s01-main').append(box);
  if (state.step === 's02') {
    current();
    page.querySelector('.duty-table').before(box);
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
  if (!items.length)
    return section(
      '需求确认',
      select('s.skip', '无合适需求时选择原因，可直接进入汇总', [
        '目前无需改善',
        '工作尚不熟悉',
        '待进一步了解',
        '需先解决流程问题'
      ]),
      '也可在下方描述需求生成草案，或手动新增。'
    );
  selected = Math.min(selected, items.length - 1);
  const a = items[selected],
    p = activityKey(a),
    cfg = s.config;
  const q = (name, key, arr, max = 1) => '<h4>' + name + '</h4>' + chips(p + key, arr, max);
  const next = items.findIndex((v,j) => j !== selected && !v.response);
  const canReuse = (!a.inputs.length && a.materials) || (!a.outputs.length && a.deliverable) ||
    (!a.steps.length && a.hints?.length);
  return (
    `<div class="sceneTabs">${items.map((v, j) => btn('scene:' + j, (v.response ? '✓ ' : '') + (j + 1) + ' · ' + e(v.name), selected === j ? 'chosen' : '')).join('')}</div>` +
    section(
      e(a.name),
      `<button type="button" class="btn btn--ghost btn--sm" data-action="open-activity" data-id="${e(a.id)}">编辑活动详情</button>` +
      q('痛点 · 最多选 3 个','pains',cfg.pains,3) + q('影响程度','level',M.levels) +
      (canReuse && !a.card ? btn('reuse', '带入已有资料、工作环节和交付物', 'soft') +
        '<p>只补空项，请核对选中内容。风险和收益需本人判断。</p>' : '') +
      q('01　用到哪些资料？', 'inputs', distinct([a.materials, ...cfg.inputs, ...a.inputs]), 99) +
        q('02　主要工作环节', 'steps', distinct([...(a.hints || []), ...cfg.steps, ...a.steps]), 99) +
        q('03　希望 AI 帮忙做什么？最多 3 项', 'actions', cfg.actions, 3) +
        q('04　希望得到什么结果？', 'outputs', distinct([a.deliverable, ...cfg.outputs, ...a.outputs]), 99),
      e(a.systems || s.systems.join('、')) + ' · ' + e(a.pains.join('、'))
    ) +
    section(
      '05　数据与执行条件',
      q('资料获取', 'access', M.dataChoices) +
        q('操作规则', 'rule', M.rules) +
        q('是否涉及敏感数据？', 'risk', M.risks) +
        (a.risk === '涉及'
          ? q(
              '仅选择类型，请勿提供实际内容',
              'sensitiveTypes',
              ['个人信息', '财务', '客户供应商', '医疗健康', '生产经营', '账号权限', '其他'],
              9
            )
          : '') +
        q('是否涉及生产系统写入？', 'production', ['是', '否', '不确定']) +
        (a.production==='是' ? '<p class="hint">系统必填，字段表和接口至少填写一项。仅提供名称或说明，请勿填写密钥及真实业务数据。</p>' +
          input(p+'productionSystem','生产系统名称 *','text','如 ERP') +
          input(p+'productionFields','字段表','text','如 订单表：订单编号、审核状态') +
          input(p+'productionApi','接口说明','text','如 订单状态更新接口') : '')
    ) +
    section(
      '06　预期改善',
      q('优先目标', 'goal', [
        '节省时间',
        '减少错误',
        '提高响应速度',
        '减少沟通',
        '降低经验依赖',
        '规范质量'
      ]) + q('预计整体工作量减少', 'benefit', M.benefits)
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
  write(key, t.type === 'number' && t.value !== '' ? Number(t.value) : t.value);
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
    if (!a.checked && !checkHours(a)) return notify('请先填好月次数、单次耗时和人数');
    a.checked = !a.checked;
    el.textContent = a.checked ? '✓ 已核对本人耗时' : '核对本人耗时（选填）';
    mark();
    return;
  }
  if (name === 'focus') {
    a.focus = !a.focus;
    if (a.focus && !a.card) {
      if (!a.inputs.length && a.materials) a.inputs=[a.materials];
      if (!a.outputs.length && a.deliverable) a.outputs=[a.deliverable];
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
