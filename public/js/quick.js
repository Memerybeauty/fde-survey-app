import {mountMap} from './cause-map.js';
let disposeMap;
import {centre,reportText} from './centre.js';
import { selectPool, dashboard } from './analysis-charts.js';
import { editWork } from './template-work.js';
import { dutyEditor } from './views/duties.js';
import { newActivity } from './model.js';
import { brand, themeToggleHtml, pageHeader } from './views/partials.js';
import { api } from './api.js';
import { icons as I } from './icons.js';
import { esc as e } from './ui.js';

const $ = (id) => document.getElementById(id),
  root = $('app'),
  url = '/api/quick/';
const get = (path) => api.get(url + path);
async function put(path, data) {
  const r = await fetch(url + path, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  const body = await r.json();
  if (!r.ok) throw Error(body.error?.message || '保存失败');
  return body;
}
let page = 'analysis',
  c,
  records = [],
  report = {},
  tab = 'AI机会评估',
  template = 0,
  filters = { status: '已提交', ...Object.fromEntries(new URLSearchParams(location.search)) },
  busy = false;
const field = (path) => path.split('.').reduce((o, k) => o?.[k], { c, filters });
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
const params = (extra = {}) => new URLSearchParams({ ...filters, ...extra });
const download = (format, label, extra = {}) =>
  `<a class="btn btn--ghost btn--sm" download href="${url}report?${e(params({ format, ...extra }))}">${I.download()}${label}</a>`;
const fmt = (n) => Number(n.toFixed(1)).toLocaleString('zh-CN');
const stats = (arr) =>
  `<div class="stats">${arr.map(([k, v, unit = '']) => `<div><small>${k}</small><strong>${e(v)} <small>${unit}</small></strong></div>`).join('')}</div>`;

function notify(msg) {
  $('toastHost').textContent = msg;
  clearTimeout(notify.t);
  notify.t = setTimeout(() => ($('toastHost').textContent = ''), 4300);
}
const title = (title, desc, actions = '') =>
  pageHeader({ title, desc, right: '<div class="row">' + actions + '</div>' });

const names = { analysis: '调研分析', settings: '基础数据', library: '内部案例' };
const cache=new Map();
function draft(id,value){
 const key='fde.review.'+id;
 try{
  if(value===undefined)return cache.get(key)||JSON.parse(sessionStorage.getItem(key)||'null');
  if(value){cache.set(key,value);sessionStorage.setItem(key,JSON.stringify(value))}
  else{cache.delete(key);sessionStorage.removeItem(key)}
 }catch{return cache.get(key)}
}
const fieldsOf=entry=>[...entry.querySelectorAll('input[id],select[id]')];
root.addEventListener('change',ev=>{
 const i=ev.target.dataset.batch;
 if(i!=null){
  const id=info.ideas[i].id;
  if(ev.target.checked)state.checked.add(id);else state.checked.delete(id);
 }
});
root.addEventListener('input',ev=>{
 const entry=ev.target.closest('[data-entry]');
 if(!entry||!ev.target.id)return;
 draft(entry.dataset.entry,fieldsOf(entry).map(t=>t.value));
 entry.querySelector('[data-local]').textContent='本标签页已暂存，尚未保存';
});
function render() {
  disposeMap?.();disposeMap=null;
  const expanded = new Set([...root.querySelectorAll("details[open]")].map(el => el.dataset.keep));
  root.innerHTML = `<header class="topbar topbar--records">${brand()}<div class="topbar__spacer"></div>
    <div class="topbar__actions"><a href="/#/records" class="btn btn--pill btn--ghost">调研记录</a>
    ${Object.entries(names)
      .map(([k, v]) => btn(k, v, k === page ? 'soft' : ''))
      .join('')}${themeToggleHtml()}</div></header>
    <main class="page page--wide quick">${page === 'analysis' ? analysis() : page === 'library' ? library() : settings()}</main>`;
  if($('causeMap'))disposeMap=mountMap($('causeMap'),info.items.filter(v=>v.score),report,state);
  root.querySelectorAll('details[data-keep]').forEach(el => el.open = el.open||expanded.has(el.dataset.keep));
  root.querySelectorAll('[data-entry]').forEach(entry=>{
   const values=draft(entry.dataset.entry);
   if(!values)return;
   fieldsOf(entry).forEach((f,i)=>f.value=values[i]??'');
   entry.querySelector('[data-local]').textContent='已恢复暂存内容，请核对后保存';
  });
  if(page==='analysis')root.querySelectorAll('[data-batch]').forEach(el=>el.checked=state.checked.has(info.ideas[el.dataset.batch].id));
  if (page === 'library') caseEditor();
  root.querySelectorAll('textarea,input:not([type=checkbox]),select').forEach((el) => el.classList.add('input'));
}
const distinct = (v) => [...new Set(v.filter(Boolean))];
function filterBar() {
  const labels=['batch','department','section'];
  const scopeLabels=labels.map(k=>new URLSearchParams(scope).get(k)).filter(Boolean);
  return `<div class="scope-controls"><div class="filters">${input('filters.q', '', 'search', '姓名、工号、岗位')}${select('filters.status', '', ['已提交', '草稿', '待补充'], '全部状态')}
    ${select('filters.role','',distinct(records.map(r=>r.role)),'全部岗位')}${btn('filter','筛选','primary')}</div>
    <details data-keep="extraScope"><summary>批次、部门与科室${scopeLabels.length?' · '+e(scopeLabels.join(' / ')):''}</summary>
    <div class="filters">${labels.map((k,i)=>select('filters.'+k,'',distinct(records.map(r=>r[k])),['全部批次','全部部门','全部科室'][i])).join('')}</div></details></div>`;
}
let filtered = [], info, scope='';
const state={checked:new Set(),phase:0,sort:0,recommend:0,panel:1,status:0,kind:0,metric:0,axis:0,ids:null};
function analysis() {
  const rows = report[tab],
    summary = report.调研概览;
  const submitted = new Set(filtered.filter((r) => r.status === '已提交').map((r) => r.employeeNo)).size;
  const target = c.target && filters.batch === c.batch ? c.target : 0;
  return (
    title(
      'AI 应用机会分析中心',
      '默认分析已提交调研。打开页面后，DeepSeek 自动评估筛选内新增或有变化的需求。',
      download('xlsx', '导出 13 张表') + download('json', 'JSON')
    ) +
    filterBar() + centre(info,report,state,stats,scope) +
    '<details class="card pad report-source" data-keep="source"><summary>查看汇总分析与原始报表口径</summary>' +
    stats(summary.slice(1, 6).map(([k, v]) => [k, v])) +
    (summary.length > 6
      ? '<p>已提交用时中位数 ' + summary[6][1] + ' 分钟 · 超过 20 分钟 ' + summary[7][1] + ' 份</p>'
      : '') +
    (target
      ? '<p>本批次目标 ' +
        target +
        ' 人 · 筛选内提交 ' +
        submitted +
        ' 人 · 完成率 ' +
        fmt((100 * submitted) / target) +
        '%</p>'
      : '') +
    dashboard(report) + `
      <div class="row">${Object.keys(report).map(k=>btn('tab:'+k,k,k===tab?'chosen':'')).join('')}</div>
    <div class="scroll"><table>${rows
      .map(
        (row, i) =>
          '<tr>' +
          row
            .map((v, j) => {
              const el = i ? 'td' : 'th';
              return `<${el}>${e(Array.isArray(v) ? v.join('、') : v)}</${el}>`;
            })
            .join('') +
          '</tr>'
      )
      .join('')}</table></div>
    ${download('csv', '导出本表 CSV', { tab })}</details>`
  );
}
let cases = [], caseQuery = '', selectedCase = '', dirty = false;
function leaveEditor() {
  return !dirty || confirm('有尚未保存的修改，确认放弃并切换？');
}
window.addEventListener('beforeunload', ev => {
  if (!dirty) return;
  ev.preventDefault();
  ev.returnValue = '';
});
let savedDuties = new Set();
function rememberDuties() {
  savedDuties = new Set(c.templates.flatMap(t => t.duties.map(d => d.id)));
}
const caseFields = { solution: '解决方案', input: '输入资料', output: '输出成果', effect: '应用效果' };
function caseOptions() {
  const q = caseQuery.trim().toLowerCase();
  return cases.filter(r => [r.t, r.ind, r.pain, ...Object.keys(caseFields).map(k => r[k]), ...r.roles].join(' ').toLowerCase().includes(q))
    .map(r => `<option value="${r.sid}">${e(r.t)} · ${e(r.ind)}</option>`).join('');
}
function caseEditor() {
  selectedCase = $('caseList').value;
  dirty = false;
  const r = cases.find(row => String(row.sid) === $('caseList').value);
  $('caseEditor').innerHTML = r ? `
    <label>案例标题<input class="input" id="caseTitle" value="${e(r.t)}"></label>
    <label>业务痛点<textarea class="input" rows="4" id="casePain">${e(r.pain)}</textarea></label>
    ${Object.entries(caseFields).map(([key,label]) => `<label>${label}<textarea class="input" maxlength="4000" rows="2" id="case-${key}" placeholder="选填，仅记录有依据的内容">${e(r[key])}</textarea></label>`).join('')}
    <div class="fields"><label>行业<input class="input" id="caseIndustry" value="${e(r.ind)}"></label>
    <label>适用岗位（顿号分隔）<input class="input" id="caseRoles" value="${e(r.roles.join('、'))}"></label></div>
    <div class="row">${btn('saveCase:' + r.sid, '保存案例', 'primary')}
    <a class="link-btn" href="${e(r.src)}" target="_blank" rel="noopener">查看来源</a></div>` : '<p>没有匹配案例，请调整关键词。</p>';
}
function library() {
  return title('内部案例', '保存后用于后续案例匹配，已引用的历史记录保持原样。') +
    section('案例库 · ' + cases.length + ' 条', `
    <label>搜索案例<input type="search" id="caseSearch" value="${e(caseQuery)}" placeholder="输入标题、痛点、行业或岗位"></label>
    <label>选择案例<select id="caseList">${caseOptions()}</select></label>
    <div id="caseEditor"></div>`);
}
let formLabels;
const unassigned = new Set();
function departmentTree() {
  const roles = [...c.baseRoles,...c.templates];
  return [...c.departments,''].map(dept=>{
    const selected = roles.filter(r=>{
      const list = c.roleDepartments[r.id] || [];
      return dept ? list.includes(dept) : !list.length && !unassigned.has(r.id);
    });
    return `<details data-keep="dept-${e(dept)}">
      <summary>${e(dept || '所有部门通用')} · ${selected.length} 个岗位</summary>
      <div class="role-branches">${roles.map(r=>`<label>
        <input type="checkbox" data-department="${e(dept)}" data-link-role="${e(r.id)}" ${selected.includes(r)?'checked':''}>
        ${e(r.label || '新增岗位')}</label>`).join('')}</div></details>`;
  }).join('');
}
function refreshTree() {
  const tree = $('departmentTree');
  if (!tree) return;
  const open = new Set([...tree.querySelectorAll('details[open]')].map(d=>d.dataset.keep));
  tree.innerHTML=departmentTree();
  tree.querySelectorAll('details').forEach(d=>d.open=open.has(d.dataset.keep));
}
function settings() {
  if (!c.templates[template]) template = 0;
  const t = c.templates[template],
    pre = 'c.templates.' + template + '.';
  return (
    title(
      '基础数据',
      '默认科室、选项和模板仅用于后续新调研。现有数据不回填。',
      btn('config', '保存配置', 'primary')
    ) +
    section(
      '调研范围与折算标准',
      '<div class="fields">' +
        ['department', 'section', 'batch', 'target', 'days', 'weeks', 'hours']
          .map((key, j) =>
            input(
              'c.' + key,
              ['部门', '科室', '下一批次名称', '目标人数（0 为未设置）', '年工作日', '年工作周', '每日小时'][
                j
              ],
              j < 3 ? 'text' : 'number'
            )
          )
          .join('') +
        '</div>'
    ) +
    section(
      '选项字典',
      ['systems', 'pains', 'steps', 'inputs', 'actions', 'outputs','officeTools','aiTools','models','usage','uses','blocks','departments','categories','roots','capabilities','technologies']
        .map(
          (key, i) =>
            `<label>${['系统', '痛点', '环节', '输入', '改善方向', '输出','办公工具','AI 工具','模型','AI 使用频率','常用场景','主要障碍','部门','业务类别','分析 · 业务根因','分析 · 共性能力','分析 · 技术路线'][i]}<textarea data-dict="${key}">${e(c[key].join('、'))}</textarea></label>`
        )
        .join('') +
        `<label>数据形态与可得性（依次为接口、文件、需申请、不可得）<textarea data-forms>${e(formLabels)}</textarea></label>`,
      '使用顿号分隔。'
    ) +
    section('部门与岗位', `<div id="departmentTree">${departmentTree()}</div>`,
      '展开部门勾选岗位。同一岗位可关联多个部门，勾选「所有部门通用」会取消该岗位的单独关联。'
    ) +
    section(
      '岗位模板 · ' + c.templates.reduce((n, t) => n + t.activities.length, 0) + ' 项工作',
      `<div class="row">${c.templates.map((r, i) => btn('template:' + i, e(r.label || '新岗位'), i === template ? 'chosen' : '')).join('')}</div>
    <div class="row">${btn('addRole', I.plus(14) + ' 新增岗位描述', 'soft')}</div>
    ${input(pre + 'label', '岗位名称', 'text', '例如：业务分析师')}
    <label>常用系统（顿号分隔，供第一阶段选用）<input data-systems value="${e(t.systems.join('、'))}"></label>
    ${dutyEditor({ ...t, profile: { role: t.label, department: c.department } }, null, pre, savedDuties)}
    <div class="row">${btn('config', '保存岗位描述', 'primary')}<small>工作事项可稍后补充。已保存的职责可修改，保留原有工作关联。</small></div>`
    ) +
    section('业务活动 · ' + t.activities.length + ' 项工作', `
    <p>按职责展开，维护具体工作、使用系统和参考工时。</p>
    ${t.duties
      .map(
        (d, i) => `<details data-keep="d${template}-${i}"><summary>${e(d.name || "新职责")}</summary>

    ${t.activities
      .map((a, j) => {
        if (a.duty !== d.id) return '';
        return `<article class="spread"><div><b>${e(a.name)}</b>
          <p>${e([a.systems, a.count ? a.count + ' 次/月' : '', a.minutes ? a.minutes + ' 分钟/次' : '', a.deliverable].filter(Boolean).join(' · '))}</p></div>
          ${btn('editWork:' + j, '细填工作事项', 'soft')}</article>`;
      })
      .join('')}${btn('addWork:' + i, '＋ 新增工作事项', 'soft')}</details>`
      )
      .join('')}${btn('config', '保存配置', 'primary')}`
    )
  );
}
let generation=0;
async function run(mode,token=generation){
 const path='insights?'+scope;
 let job=await api.post(url+path,{mode});
 if(token===generation)info.job=job;
 while(token===generation && job.running){
   const slot=document.querySelector('[data-progress]');
   if(slot)slot.textContent='DeepSeek 分析中 · '+job.done+' / '+job.total+' · '+job.tokens+' tokens';
   await new Promise(resolve=>setTimeout(resolve,2200));
   if(token!==generation)return;
   job=await get('insight-job');
 }
 if(token!==generation)return;
 const result=await get(path);
 if(token!==generation)return;
 info=result.info;report=result.report;
 state.ids=null;render();
}

async function load(next) {
  const token=++generation;
  const query=params().toString();
  {
    if (next === 'library') cases = await get('library');
    [records, c] = await Promise.all([get('records'), get('settings')]);

    formLabels=c.dataForms.map(d=>d.label).join('、');
    unassigned.clear();
    rememberDuties();
    if (next === 'analysis') filtered = await get('records?' + params());
    if (next === 'analysis') {
      const result=await get('insights?'+query);
      if(token!==generation)return;
      scope=query;state.graph=null;state.checked.clear();state.ids=null;state.phase=0;state.moreIdeas=false;info=result.info;report=result.report;
    }
  }
  dirty = false;
  page = next;
  render();
  scrollTo(0, 0);
  if(next==='analysis'&&info.available&&(info.pending||info.job.running))
    run('score',token).catch(err=>notify(err.message));
}
root.addEventListener('input', (ev) => {
  const t = ev.target,
    k = t.dataset.key;
  if (page === 'settings' && (k || t.dataset.dict)) dirty = true;
  if (t.closest('#caseEditor')) dirty = true;
  if (t.id === 'caseList' || t.id === 'caseSearch') {
    if (!leaveEditor()) {
      t.value = t.id === 'caseList' ? selectedCase : caseQuery;
      return;
    }
  }
  if (k?.startsWith('c.templates.') && k.endsWith('.label') && page === 'settings')
    root.querySelector('[data-do="template:' + template + '"]').textContent = t.value || '新岗位';
  if (k?.includes('.duties.') && k.endsWith('.name'))
    {
      const idx = t.dataset.index;
      root.querySelector('[data-keep="d' + template + '-' + idx + '"] summary').textContent = t.value || '新职责';

    }
  if (k?.startsWith('c.templates.') && k.endsWith('.label') && page === 'settings')
    $('dutyRole').textContent = (t.value || '未填岗位') + ' · ' + c.department;
  if (t.id === 'caseSearch') {
    caseQuery = t.value;
    $('caseList').innerHTML = caseOptions();
    return caseEditor();
  }
  if (t.id === 'caseList') return caseEditor();
  if (k?.startsWith('filters.')) {
    root.querySelectorAll('[download]').forEach((link) => {
      link.removeAttribute('href');
      link.title = '请先应用筛选';
    });
    const apply = root.querySelector('[data-do="filter"]');
    if (apply) apply.textContent = '应用筛选';
  }
  if (t.hasAttribute('data-systems')) {
    dirty = true;
    c.templates[template].systems = distinct(t.value.split(/[、,，]/).map(v => v.trim()));
  }
  if (t.hasAttribute('data-forms')) {
    dirty=true;
    formLabels=t.value;
    return;
  }
  if (t.dataset.linkRole) {
    dirty=true;
    const {linkRole:id,department:dept}=t.dataset;
    const list=(c.roleDepartments[id]||[]).filter(d=>d!==dept && c.departments.includes(d));
    c.roleDepartments[id]=!dept ? [] : t.checked ? [...list,dept] : list;
    if (!t.checked && !c.roleDepartments[id].length) unassigned.add(id);
    else unassigned.delete(id);
    refreshTree();
    [...$('departmentTree').querySelectorAll('input')].find(x=>x.dataset.linkRole===id && x.dataset.department===dept)?.focus({preventScroll:true});
    return;
  }
  if (t.dataset.dict) c[t.dataset.dict] = distinct(t.value.split(/[、,，\n]/).map((v) => v.trim()));
  if (t.dataset.dict==='departments') refreshTree();
  if (!k) return;
  write(k, t.type === 'number' && t.value !== '' ? Number(t.value) : t.value);

  if (k.endsWith('.label')) refreshTree();
  if (page === 'settings' && t.tagName === 'SELECT') render();
});
async function action(el) {
  const [name, arg] = el.dataset.do.split(':'),
    i = Number(arg);
  if(name==='moreIdeas'){
    const last=root.querySelector('.op-groups');
    state.moreIdeas=true;render();
    if(last)root.querySelectorAll('.op-groups')[4]?.scrollIntoView({block:'start'});
    return;
  }
  if(name==='jumpReport')return $('executive')?.scrollIntoView({block:'center'});
  if(name==='recommend'&&i===1)state.status=0;
  if(name==='decision'&&i>1&&state.recommend===1)state.recommend=0;
  if(name==='exportSummary'){
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([reportText(info)],{type:'text/markdown;charset=utf-8'}));
    a.download='AI应用机会决策报告.md';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
    return;
  }
  if(name==='strategy'){
   if(!info.available||info.job.running||info.pending||!info.samples||scope!==params().toString())return notify('请核对筛选、DeepSeek 配置及评分进度');
   if(confirm('将当前范围的业务需求、机会建议和评估摘要交给 DeepSeek 进行去重与报告分析，可能产生费用。继续？'))
    run('strategy').catch(err=>notify(err.message));
   return;
  }
  if(['panel','axis','metric','decision','kind','recommend','phase','sort'].includes(name)){
    state[name==='decision'?'status':name]=i;
    state.moreIdeas=false;state.checked.clear();
    state.ids=null;return render();
  }
  if(name==='cap'||name==='resetScope'){
    state.ids=name==='cap'?info.items.filter(v=>v.score?.cap===info.items[i-1].score.cap).map(v=>v.index):null;
    render();return $('related')?.scrollIntoView({block:'center'});
  }
  if(name==='mine'){
    if(info.job.running||params().toString()!==scope)return notify('请等待分析完成并应用筛选');
    if(confirm('将剩余 '+(info.total-info.analyzed)+' 项活动的岗位职责、工作描述、资料、交付物和本份调研的需求摘要发送至 DeepSeek，并对筛选范围内的建议和需求进行二次筛选与报告分析。自由文本可能含业务信息，会产生调用费用。确认开始？'))
      {el.disabled=true;run('mine').catch(err=>{el.disabled=false;notify(err.message)});}
    return;
  }
  if(['decide','batch','pilot'].includes(name)){
    if(info.job.running||params().toString()!==scope)return notify('请等待分析完成并应用筛选');
    const token=++generation,top=scrollY;
    const anchor=el.closest('[data-entry]'),offset=anchor?.getBoundingClientRect().top;
    const path='insights?'+scope;
    if(name==='pilot'){
      const id=info.items[i-1].id;
      if(!$('actual'+i).checkValidity())return notify('请输入有效年节省工时');
      await api.post(url+path,{mode:'pilot',id,stage:$('stage'+i).value,actual:$('actual'+i).value===''?null:Number($('actual'+i).value),note:$('memo'+i).value});
      draft('pilot'+id,null);
    }else{
      const indices=name==='batch'?[...root.querySelectorAll('[data-batch]:checked')].map(el=>Number(el.dataset.batch)):[i];
      if(!indices.length)return notify('请先勾选待评审建议');
      const status=i?'不采纳':'暂缓';
      if(name==='batch'&&!confirm('确认将选中的 '+indices.length+' 条建议设为'+status+'？'))return;
      const changes=indices.map(j=>({id:info.ideas[j].id,previous:info.ideas[j].time||0,status:name==='batch'?status:$('status'+j).value,target:$('target'+j).value,note:$('note'+j).value}));
      if(name==='decide'&&changes[0].status==='已采纳'&&info.ideas[i].mergedInto){
       if(!confirm('已有相似项「'+info.ideas[i].mergedInto+'」，确认仍作为独立需求采纳？'))return;
       changes[0].confirmDuplicate=true;
      }
      await api.post(url+path,{mode:'review',changes});
      changes.forEach(c=>{draft(c.id,null);state.checked.delete(c.id)});
    }
    const result=await get(path);
    info=result.info;report=result.report;state.ids=null;render();
    const next=anchor&&root.querySelector('[data-entry="'+anchor.dataset.entry+'"]');
    scrollTo(0,next?scrollY+next.getBoundingClientRect().top-offset:top);
    notify('已保存');
    if(info.pending&&info.available)run('score',token).catch(err=>notify(err.message));
    return;
  }
  if (Object.hasOwn(names, name)) {
    if (!leaveEditor()) return;
    history.replaceState(null, '', '#' + name);
    return load(name);
  }
  if (name === 'saveCase') {
    const row = await put('library/' + i, {
      ...Object.fromEntries(Object.keys(caseFields).map(k => [k, $('case-' + k).value])),
      t: $('caseTitle').value, pain: $('casePain').value, ind: $('caseIndustry').value,
      roles: distinct($('caseRoles').value.split(/[、,，]/).map(v => v.trim()))
    });
    cases[cases.findIndex(r => r.sid === i)] = row;
    caseQuery = '';
    $('caseSearch').value = '';
    $('caseList').innerHTML = caseOptions();
    $('caseList').value = String(i);
    caseEditor();
    return notify('案例已保存');
  }
  if (name === 'removeDuty') {
    const t = c.templates[template], duty = t.duties[i];
    if (savedDuties.has(duty.id)) return;
    if (t.activities.some(a => a.duty === duty.id)) return notify('请先将关联工作调整到其他职责');
    if ((duty.name || duty.desc || duty.deliverable) && !confirm('移除这条尚未保存的职责？')) return;
    dirty = true;
    t.duties.splice(i, 1);
    return render();
  }
  if (['addRole','addDuty','addWork','editWork'].includes(name)) {
    const uid = () => 'custom_' + Array.from(crypto.getRandomValues(new Uint32Array(4))).join('_');
    if (name === 'addRole') {
      template = c.templates.push({ id: uid(), label: '', positioning: '', qualifications: [], systems: [], duties: [], activities: [] }) - 1;
    }
    const t = c.templates[template];
    if (name === 'addWork' || name === 'editWork') {
      if (t.duties.some(d => !d.name.trim())) return notify('请先填写职责名称');
      const j = name === 'addWork' ? t.activities.length : i;
      const activity = t.activities[j] || { ...newActivity(uid(), t.duties[i].id, ''),
        description: '', systems: '', materials: '', deliverable: '', category: '其他', preset: true };
      return editWork(t, activity, j, updated => {
        dirty = true;
        t.activities[j] = updated;
        render();
        const idx = t.duties.findIndex(d => d.id === updated.duty);
        root.querySelector('[data-keep="d' + template + '-' + idx + '"]').open = true;
        root.querySelector('[data-do="editWork:' + j + '"]').focus();
        notify('工作事项已更新，请保存配置');
      });
    }
    dirty = true;
    const index = t.duties.push({ id: uid(), name: '', desc: '', deliverable: '' }) - 1;
    const path = name === 'addRole' ? 'label' : 'duties.' + index + '.name';
    render();
    return root.querySelector('[data-key="c.templates.' + template + '.' + path + '"]').focus();
  }
  if (name === 'config') {
    const labels=formLabels.split(/[、,，\n]/).map(v=>v.trim());
    if (labels.length!==4 || distinct(labels).length!==4)
      return notify('数据形态与可得性需填写四个不同的名称，用顿号分隔');
    c.dataForms.forEach((d,i)=>d.label=labels[i]);
    for(const r of [...c.baseRoles,...c.templates]) {
      const list=c.roleDepartments[r.id] || [];
      const kept=list.filter(d=>c.departments.includes(d));
      if (unassigned.has(r.id) || (list.length && !kept.length))
        return notify('请为「'+r.label+'」选择部门或勾选所有部门通用');
    }
    for (const id of Object.keys(c.roleDepartments))
      c.roleDepartments[id]=c.roleDepartments[id].filter(d=>c.departments.includes(d));
    for (const t of c.templates) {
      if (!t.label.trim()) return notify('请填写新增岗位名称');
      if (!t.positioning.trim() || !t.duties.length) return notify(t.label + ' 请填写岗位定位并至少补充一条职责');
      if (t.duties.some(d => !d.name.trim()) || t.activities.some(a => !a.name.trim()))
        return notify(t.label + ' 有未填写名称的职责或工作事项');
    }
    c = await put('settings', c);
    dirty = false;
    formLabels=c.dataForms.map(d=>d.label).join('、');
    unassigned.clear();
    rememberDuties();
    render();
    return notify('已保存，新调研将使用更新后的配置');
  }
  if (name === 'template') {
    template = i;
    return render();
  }
  if (name === 'tab') {
    tab = arg;
    return render();
  }
  if (name === 'filter') return load(page);
  if (name === 'review') {
    const r = report.AI机会评估[i];
    if (!filtered.some((s) => s.id === r[0] && s.status === '已提交')) return notify('只评估已提交的调研');
    $('review').innerHTML =
      '<h3>' +
      e(r[2]) +
      '</h3><div class="fields">' +
      ['系统接口', '技术成熟度', '成本可控性']
        .map(
          (v, j) =>
            `<label>${v}<select id="score${j}">${['待评估', '低', '中', '高'].map((x, m) => `<option ${[null, 0, 0.5, 1][m] === r[11 + j] ? 'selected' : ''}>${x}</option>`).join('')}</select></label>`
        )
        .join('') +
      '</div><label>评估说明<input id="note" value="' +
      e(r[14]) +
      '"></label>' +
      btn('reviewSave:' + i, '保存评估', 'primary');
    return $('review').scrollIntoView();
  }
  if (name === 'reviewSave') {
    const [id, aid] = report.AI机会评估[i],
      [api, tech, cost] = [0, 1, 2].map((j) => [null, 0, 0.5, 1][$('score' + j).selectedIndex]);
    await put('reviews/' + id + '/' + aid, { api, tech, cost, note: $('note').value });
    return load('analysis');
  }
}
root.addEventListener('click', async (ev) => {
  const pool=ev.target.closest('[data-pool]');
  if(pool) return selectPool(pool,report);
  const control = ev.target.closest('[data-action]');
  if (control?.dataset.action === 'toggle-theme') {
    const theme = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('fde.theme', theme);
    } catch {}
    control.outerHTML = themeToggleHtml();
    return;
  }
  if (control?.dataset.action === 'home') {
    ev.preventDefault();
    try {
      location.assign('/');
    } catch (err) {
      notify(err.message);
    }
    return;
  }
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
root.addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter' && ev.target.dataset.key?.startsWith('filters.'))
    root.querySelector('[data-do="filter"]').click();
});
load(Object.hasOwn(names, location.hash.slice(1)) ? location.hash.slice(1) : 'analysis').catch((err) => notify(err.message));
