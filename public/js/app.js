import {hasDemand} from './requirement-content.js';
import {aiScenarioIssues, newAiScenario} from './ai-scenarios.js';
import * as fields from './fields.js';
import { api, ApiError } from './api.js';
import { icons } from './icons.js';
import { canonical, meaningful, qualityActivities } from './activity-quality.js';
import { esc, toast, confirmDialog, alertDialog, fmtDate, timeHM } from './ui.js';
import * as calc from './calc.js';
import { renderHome } from './views/home.js';
import { renderRecords } from './views/records.js';
import {
  renderSurvey, renderOverlays, casePanelInner, profileCardHtml, roleHintHtml
} from './views/survey.js';
import { STEPS, stepIndex, topbar } from './views/partials.js';
import { modalLiveHtml } from './views/survey.js';

const EMPTY_PENDING = () => ({ survey: null, acts: {}, reqs: {} });

const state = {
  meta: null,
  screen: 'home',
  step: 's01',
  surveyId: null,
  survey: null,
  records: null,
  error: null,
  saveState: 'idle',
  saveAt: null,
  ui: {
    activityFilter: 'all',
    selectedActivityId: '',
    caseResult: null,
    caseKey: null,
    caseLoading: false,
    caseError: null,
    modal: null,
    recordsQuery: '',
    recordsStatus: 'all',
    focusModalTitle: false,
    focusReqId: null
  }
};

let pending = EMPTY_PENDING();
let saveTimer = null;
let flushing = null;
let saveErrorNotified = false;
let routeToken = 0;
let caseToken = 0;
let actionBusy = false;
let employeeTimer = null;
let employeeLookupToken = 0;

const $ = sel => document.querySelector(sel);

/* ============================== theme ============================== */

const THEME_KEY = 'fde.theme';
const themeQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;

function systemTheme() { return themeQuery && themeQuery.matches ? 'light' : 'dark'; }

function applyTheme(theme) {
  const t = theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = t;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', t === 'light' ? '#EEF2F8' : '#070A14');
  document.querySelectorAll('[data-action="toggle-theme"]').forEach(btn => {
    const light = t === 'light';
    const label = light ? '切换到暗色模式' : '切换到明亮模式';
    btn.title = label;
    btn.setAttribute('aria-label', label);
    btn.innerHTML = light ? icons.moon(16) : icons.sun(16);
  });
}

function toggleTheme() {
  const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
  try { localStorage.setItem(THEME_KEY, next); } catch { /* ignore */ }
  applyTheme(next);
}

function initTheme() {
  let saved = null;
  try { saved = localStorage.getItem(THEME_KEY); } catch { /* ignore */ }
  applyTheme(saved === 'light' || saved === 'dark' ? saved : (document.documentElement.dataset.theme || systemTheme()));
  if (themeQuery && themeQuery.addEventListener) {
    themeQuery.addEventListener('change', () => {
      let cur = null;
      try { cur = localStorage.getItem(THEME_KEY); } catch { /* ignore */ }
      if (!cur) applyTheme(systemTheme());
    });
  }
}


/* ============================== save queue ============================== */

function hasPending() {
  return !!pending.survey || Object.keys(pending.acts).length > 0 || Object.keys(pending.reqs).length > 0;
}

function isEditable() {
  return !!(state.survey && state.survey.status !== 'submitted');
}

function updateSaveStatusDom() {
  const el = document.getElementById('saveStatus');
  if (!el) return;
  const st = state.saveState;
  el.className = 'save-status ' + (st === 'saving' ? 'is-saving' : st === 'error' ? 'is-error' : 'is-saved');
  const text = st === 'saving' ? '保存中…' : st === 'error' ? '保存失败 · 点击重试' : state.saveAt ? `已自动保存 · ${state.saveAt}` : '已自动保存';
  el.innerHTML = `<i class="save-dot"></i><span>${esc(text)}</span>`;
}

function setSaveState(st, atIso) {
  state.saveState = st;
  if (st === 'saved') state.saveAt = timeHM(atIso || new Date().toISOString());
  updateSaveStatusDom();
}

function scheduleFlush(ms = 650) {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { saveTimer = null; flushSaves().catch(() => {}); }, ms);
}

function queueSurveySave(patch) {
  if (!isEditable()) return;
  pending.survey = { ...(pending.survey || {}), ...patch };
  setSaveState('saving');
  scheduleFlush();
}

function queueActivitySave(aid, patch) {
  if (!isEditable()) return;
  pending.acts[aid] = { ...(pending.acts[aid] || {}), ...patch };
  setSaveState('saving');
  scheduleFlush();
}

function queueReqSave(rid, patch) {
  if (!isEditable()) return;
  pending.reqs[rid] = { ...(pending.reqs[rid] || {}), ...patch };
  setSaveState('saving');
  scheduleFlush();
}

async function flushSaves(opts = {}) {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  // An in-flight snapshot has already been removed from pending.
  if (flushing) {
    await flushing;
    if (state.saveState === 'error') return;
    return flushSaves(opts);
  }
  if (!hasPending()) return;
  if (!state.survey) { pending = EMPTY_PENDING(); return; }
  const snap = pending;
  pending = EMPTY_PENDING();
  const sid = state.survey.id;

  flushing = (async () => {
    setSaveState('saving');
    try {
      const resp=await api.patch(`/api/surveys/${sid}/draft`, {...snap,revision:state.survey.form.revision},opts);
      if(state.survey?.id!==sid) return;
      state.survey.form.revision=resp.form.revision;
      if(pending.survey?.form) pending.survey.form.revision=resp.form.revision;
      if (resp && !hasPending()) {
        state.survey = resp;
        fields.saved();
        const foot = $('#reqFoot');
        if (foot) foot.textContent = `共 ${resp.metrics.requirementCount} 条 AI 需求 · 三件事已写齐 ${resp.metrics.completeRequirementCount} 条`;
        ensureSelectedActivity();
      }
      if (!hasPending()) {
        state.saveState = 'saved';
        state.saveAt = timeHM(state.survey?.updatedAt || new Date().toISOString());
        saveErrorNotified = false;
      } else {
        state.saveState = 'saving';
        scheduleFlush(300);
      }
    } catch (err) {
      // Restore unsent snapshot underneath any newer edits.
      if (snap.survey) pending.survey = { ...snap.survey, ...(pending.survey || {}) };
      for (const [aid, p] of Object.entries(snap.acts)) pending.acts[aid] = { ...p, ...(pending.acts[aid] || {}) };
      for (const [rid, p] of Object.entries(snap.reqs)) pending.reqs[rid] = { ...p, ...(pending.reqs[rid] || {}) };
      if (err instanceof ApiError && err.code === 'ALREADY_SUBMITTED') {
        pending = EMPTY_PENDING();
        try {
          const fresh = await api.get(`/api/surveys/${sid}`);
          state.survey = fresh;
          state.saveState = 'saved';
          state.saveAt = timeHM(fresh.updatedAt);
          render();
          toast('该调研已提交，已切换为只读', 'warn');
        } catch { /* ignore */ }
      } else {
        state.saveState = 'error';
        updateSaveStatusDom();
        if (!saveErrorNotified) {
          saveErrorNotified = true;
          toast(`自动保存失败：${err.message || '网络异常'}，点击右上角状态重试`, 'error', 4200);
        }
      }
    } finally {
      flushing = null;
      updateSaveStatusDom();
    }
  })();
  await flushing;
  if (hasPending() && state.saveState !== 'error') return flushSaves(opts);
}

/* ============================== helpers ============================== */

function setSurvey(s) {
  if (state.ui.draftOwner !== s.id) {
    state.ui.draftOwner = s.id;
    state.ui.draftText = '';
    state.ui.selectedActivityId = null;
  }
  state.survey = s;
  state.surveyId = s.id;
  state.saveState = 'saved';
  state.saveAt = timeHM(s.updatedAt);
  ensureSelectedActivity();
}

function ensureSelectedActivity() {
  const s = state.survey;
  if (!s) return;
  s.activities.forEach(a => calc.refreshActivityLocal(a));
  s.requirements.forEach(r => { r.threeReady = calc.isThreeReady(r); r.complete = calc.isRequirementComplete(r); });
  const cands = s.activities
    .filter(a => a.included)
    .sort((a, b) => b.annualHours - a.annualHours || a.seq - b.seq);
  if (state.ui.selectedActivityId !== '' && !cands.some(a => a.id === state.ui.selectedActivityId)) {
    state.ui.selectedActivityId = cands[0]?.id ?? null;
  }
}

function localRefresh() {
  if (state.survey) calc.refreshSurveyDerived(state.survey);
}

function normalizeStep(step) {
  return ['s01', 's02', 's03', 's04', 's05', 's06'].includes(step) ? step : 's01';
}

function parseRoute() {
  let h = location.hash || '';
  h = h.replace(/^#\/?/, '').replace(/\/+$/, '');
  if (!h || h === 'home') return { screen: 'home' };
  if (h === 'records') return { screen: 'records' };
  const [path] = h.split('?');
  const parts = path.split('/').filter(Boolean);
  if (parts[0] === 'survey' && parts[1]) {
    return { screen: 'survey', id: parts[1], step: normalizeStep(parts[2]), activityId: parts[3] || null };
  }
  return { screen: 'home' };
}

function navigate(path, replace = false) {
  const hash = '#/' + path;
  if (replace) {
    history.replaceState(null, '', hash);
    handleRoute();
  } else if (location.hash === hash) {
    handleRoute();
  } else {
    location.hash = hash;
  }
}

function currentCaseKey() {
  return state.step === 's04' ? (state.ui.selectedActivityId || '__role__') : null;
}

function prepareCasesForStep() {
  if (state.step !== 's04') { state.ui.caseLoading = false; return; }
  const key = currentCaseKey();
  const cached = !!(state.ui.caseResult && state.ui.caseKey === key);
  state.ui.caseLoading = !cached;
  state.ui.caseError = null;
}

// Older browsers lack field-sizing: content.
function sizeTextareas() {
  if (CSS.supports('field-sizing','content')) return;
  document.querySelectorAll('.duty-desc,.duty-deliver,#draftText,.req-field textarea,.scenario-textarea').forEach(t=>{
    t.style.height='auto';
    t.style.height=(t.scrollHeight+2)+'px';
  });
}
window.addEventListener('resize',sizeTextareas);
function render() {
  const app = document.getElementById('app');
  if (!app) return;
  if (!state.meta) { app.innerHTML = '<div class="boot">正在加载…</div>'; return; }
  let html = '';
  if (state.screen === 'home') {
    html = renderHome(state);
  } else if (state.screen === 'records') {
    html = renderRecords(state);
  } else if (state.screen === 'survey') {
    if (state.survey) {
      html = renderSurvey(state);
    } else {
      html = `<section class="screen screen--survey">${topbar({ variant: 'home' })}
        <div class="page page--survey"><div class="card pad loading-block">
          ${state.error ? `<span class="c-red">${esc(state.error)}</span><button class="btn btn--ghost btn--sm" data-action="go-records">返回调研记录</button>` : '<span class="spinner"></span>正在加载调研…'}
        </div></div></section>`;
    }
  } else {
    html = renderHome(state);
  }
  app.innerHTML = html + `<div id="overlayHost">${renderOverlays(state)}</div>`;
  fields.mount();
  sizeTextareas();
  document.body.classList.toggle('modal-open', !!state.ui.modal);
  updateSaveStatusDom();
  if (state.ui.focusModalTitle) {
    state.ui.focusModalTitle = false;
    const inp = $('.modal__title-input');
    if (inp) { inp.focus(); inp.select(); }
  }
  if (state.ui.focusReqId) {
    const rid = state.ui.focusReqId;
    state.ui.focusReqId = null;
    const inp = $(`[data-req-card="${rid}"] .req-name`);
    if (inp) { inp.focus(); inp.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
  }
}

function renderOverlaysOnly() {
  const host = document.getElementById('overlayHost');
  if (!host) { render(); return; }
  host.innerHTML = renderOverlays(state);
  fields.mount();
  sizeTextareas();
  document.body.classList.toggle('modal-open', !!state.ui.modal);
}

function renderScrollKeep() {
  const y = window.scrollY;
  render();
  window.scrollTo(0, y);
}

/* ============================== routing ============================== */

async function handleRoute() {
  const r = parseRoute();
  const token = ++routeToken;
  if (state.survey?.demo && r.id !== state.survey.id) {
    // Discard trial edits even when the session expired during an autosave.
    if (flushing) await flushing;
    if (token !== routeToken) return;
    clearTimeout(saveTimer);
    pending = EMPTY_PENDING();
  } else if (state.survey && r.id !== state.survey.id && (flushing || hasPending())) {
    await flushSaves();
    if (token !== routeToken) return;
    if (hasPending()) {
      history.replaceState(null, '', `#/survey/${state.survey.id}/${state.step}`);
      toast('修改尚未保存，请重试后再离开', 'error');
      return;
    }
  }
  if (state.survey?.demo && r.id !== state.survey.id) {
    const id = state.survey.id;
    state.survey = null;
    api.del('/api/surveys/' + id).catch(() => {}); // Idle sessions also expire server-side.
  }
  state.error = null;
  if (state.ui.modal) state.ui.modal = null;
  window.scrollTo(0, 0);

  if (r.screen === 'home') {
    state.screen = 'home';
    state.survey = null;
    state.surveyId = null;
    state.step = 's01';
    render();
    return;
  }

  if (r.screen === 'records') {
    state.screen = 'records';
    state.records = null;
    render();
    try {
      const data = await api.get('/api/surveys');
      if (token !== routeToken) return;
      state.records = data;
      render();
    } catch (e) {
      if (token !== routeToken) return;
      state.error = e.message;
      render();
    }
    return;
  }

  state.screen = 'survey';
  state.step = r.step;
  state.surveyId = r.id;
  if (!state.survey || state.survey.id !== r.id) {
    state.survey = null;
    render();
    try {
      const s = await api.get(`/api/surveys/${r.id}`);
      if (token !== routeToken) return;
      setSurvey(s);
    } catch (e) {
      if (token !== routeToken) return;
      state.error = e.message;
      render();
      return;
    }
  }
  if (state.survey.status === 'submitted' && state.step !== 's06') {
    state.step = 's06';
    history.replaceState(null, '', '#/survey/' + state.survey.id + '/s06');
  }
  if (r.activityId) {
    const exists = state.survey.activities.some(a => a.id === r.activityId);
    state.ui.modal = exists ? { type: 'activity', id: r.activityId, readOnly: state.survey.status === 'submitted' } : null;
  }
  ensureSelectedActivity();
  prepareCasesForStep();
  render();
  if (state.step === 's04') loadCases();
}

async function loadCases({ force = false } = {}) {
  if (state.step !== 's04' || !state.survey) return;
  const key = currentCaseKey();
  if (!force && state.ui.caseKey === key && state.ui.caseResult) return;
  const token = ++caseToken;
  const sid = state.survey.id;
  const aid = key === '__role__' ? '' : key;
  state.ui.caseLoading = true;
  state.ui.caseError = null;
  const panel = $('#casePanel');
  if (panel) panel.innerHTML = casePanelInner(state);
  try {
    const q = `?top=5${aid ? `&activityId=${encodeURIComponent(aid)}` : ''}`;
    const data = await api.get(`/api/surveys/${sid}/cases${q}`);
    if (token !== caseToken || state.step !== 's04' || !state.survey || state.survey.id !== sid) return;
    state.ui.caseResult = data;
    state.ui.caseKey = key;
    state.ui.caseLoading = false;
    state.ui.caseError = null;
  } catch (e) {
    if (token !== caseToken) return;
    state.ui.caseLoading = false;
    state.ui.caseError = e.message || '请求失败';
  }
  if (token !== caseToken) return;
  if (state.screen !== 'survey' || state.step !== 's04') return;
  const active = document.activeElement;
  const editing = active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName);
  if (editing && !state.ui.modal) {
    const p = $('#casePanel');
    if (p) p.innerHTML = casePanelInner(state);
  } else {
    renderScrollKeep();
  }
}

/* ============================== modal ============================== */

function openActivityModal(id, readOnly = false, focusTime = false) {
  state.ui.modal = { type: 'activity', id, readOnly, focusTime };
  renderOverlaysOnly();
  if (focusTime && !readOnly)
    document.querySelector('[data-act-field="monthlyCount"]')?.focus();
}

function closeModal() {
  if (!state.ui.modal) return;
  const modal=state.ui.modal;
  if (modal.type==='activity' && !modal.readOnly && state.step==='s03' && isEditable()) {
    const rows=state.survey.activities;
    const activity=rows.find(a=>a.id===modal.id);
    if (activity && !qualityActivities(rows).includes(activity)) {
      const drafts=state.ui.incompleteActivities ||= new Set();
      drafts.add(activity.id);
      toast('已暂存，尚未进入盘点。请补充明确的动作、对象和业务说明或交付物，并避免同名。','warn',5200);
    }
  }
  state.ui.modal = null;
  const r = parseRoute();
  if (r.screen === 'survey' && r.activityId) {
    history.replaceState(null, '', `#/survey/${r.id}/${r.step}`);
  }
  if (state.screen === 'survey' && state.survey) {
    localRefresh();
    renderScrollKeep();
  } else {
    renderOverlaysOnly();
  }
}

function rerenderModalKeepScroll() {
  const body = $('.modal__body');
  const st = body ? body.scrollTop : 0;
  renderOverlaysOnly();
  const nb = $('.modal__body');
  if (nb) nb.scrollTop = st;
}

/* ============================== actions ============================== */

async function guard(fn, label = '操作') {
  if (actionBusy) return;
  actionBusy = true;
  try { await fn(); }
  catch (e) {
    if (e instanceof ApiError) toast(`${label}失败：${e.message}`, 'error', 3200);
    else { console.error(e); toast(`${label}失败：${e && e.message ? e.message : '未知错误'}`, 'error', 3200); }
  } finally { actionBusy = false; }
}

async function goHome() {
  if (state.survey?.demo) return navigate("home");
  fields.checkpoint();
  await flushSaves();
  if (hasPending()) return;
  state.ui.modal = null;
  navigate('home');
}

async function goRecords() {
  if (state.survey?.demo) return navigate("records");
  fields.checkpoint();
  await flushSaves();
  if (hasPending()) return;
  state.ui.modal = null;
  navigate('records');
}

async function createSurvey(btn) {
  const original = btn ? btn.innerHTML : '';
  if (btn) { btn.disabled = true; btn.innerHTML = '<span>正在创建…</span>'; }
  try {
    const s = await api.post('/api/surveys', {integrated:true});
    setSurvey(s);
    navigate(`survey/${s.id}/s01`);
  } catch (e) {
    toast(`创建调研失败：${e.message}`, 'error', 3200);
    if (btn) { btn.disabled = false; btn.innerHTML = original; }
  }
}

async function loadSample(btn) {
  const original = btn ? btn.innerHTML : '';
  if (btn) { btn.disabled = true; btn.innerHTML = '<span>正在载入示例…</span>'; }
  try {
    const s = await api.post('/api/surveys/sample', {});
    setSurvey(s);
    navigate(`survey/${s.id}/s01`);
    toast('示例体验 · 可自由试填，不生成正式记录，不参与统计或评分', 'success', 3200);
  } catch (e) {
    toast(`载入示例失败：${e.message}`, 'error', 3200);
    if (btn) { btn.disabled = false; btn.innerHTML = original; }
  }
}

async function maybeAutoPreset() {
  const s = state.survey;
  if (!s || !isEditable() || !s.rolePresetId) return;
  const needs = !s.positioning.trim() || s.duties.length === 0;
  if (!needs) return;
  const role = state.meta.roles.find(r => r.id === s.rolePresetId);
  const resp = await api.post(`/api/surveys/${s.id}/apply-preset`, { roleId: s.rolePresetId, force: false });
  setSurvey(resp);
  toast(`已按「${role?.label || '岗位'}」预设补全岗位定位、职责与候选活动`, 'info', 2600);
}

async function goStep(target) {
  if (state.survey?.status === 'submitted' && target !== 's06') return;
  if (!state.survey) return;
  const idx = stepIndex(target);
  if (idx < 0) return;
  const s = state.survey;
  const cur = stepIndex(state.step);
  await flushSaves();
  if(hasPending())return;
  if(idx>cur&&fields.missing(cur)){toast(fields.missing(cur),'warn');return;}
  if (idx > cur) {
    for (let i = 0; i < idx; i++) {
      if (!state.survey.progress?.completed?.[i]) {
        toast(`请先完成第 ${i + 1} 阶段「${STEPS[i].label}」`, 'warn');
        return;
      }
    }
  }
  await flushSaves().catch(() => {});
  if (target === 's02') await maybeAutoPreset();
  if (state.step === target && !parseRoute().activityId) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
  state.step = target;
  state.ui.modal = null;
  ensureSelectedActivity();
  prepareCasesForStep();
  navigate(`survey/${state.survey.id}/${target}`);
  if (isEditable()) queueSurveySave({ step: idx + 1 });
}

async function nextStep(from) {
  fields.checkpoint();
  await flushSaves();
  if(hasPending())return;
  const missingField=fields.missing(stepIndex(from));
  if(missingField){
    toast(missingField,'warn',3500);
    const missing = from === 's03' ? [...document.querySelectorAll('.act-card')].find(card =>
      card.querySelector('[data-improve] [aria-pressed="true"]') &&
      [...card.querySelectorAll('.activity-options .chips')].some(group => !group.querySelector('[aria-pressed="true"]'))) : null;
    (missing || document.getElementById('survey-extra'))?.scrollIntoView({block:'center'});
    return;
  }
  const s = state.survey;
  if (!s) return;
  await flushSaves().catch(() => {});
  if (from === 's01') {
    const labels = { employeeNo: '工号', name: '姓名', department: '部门', role: '岗位' };
    const missing = ['employeeNo', 'name', 'department', 'role'].filter(k => !(s.profile[k] || '').trim());
    if (missing.length) {
      toast(`请先填写必填项：${missing.map(k => labels[k]).join('、')}`, 'warn', 2800);
      const first = $(`[data-bind="profile.${missing[0]}"]`);
      if (first) first.focus();
      return;
    }
  }
  if (from === 's02') {
    if (!s.positioning.trim() || s.duties.length < 1) {
      toast('过关条件：岗位定位非空 + 至少 1 条职责', 'warn');
      return;
    }
  }
  if (from === 's03') {
    if (s.metrics.includedCount < 1) {
      toast('过关条件：至少纳入 1 条业务活动', 'warn');
      return;
    }
  }
  if (from === 's04') {
    if (!s.requirements.some(r => r.complete)&&!s.progress.step4) {
      toast('过关条件：至少 1 条三件事写齐的 AI 需求（需求名称 + 问题 / 输入 / 输出）', 'warn', 3400);
      return;
    }
  }
  const next = STEPS[stepIndex(from) + 1];
  if (next) await goStep(next.key);
}

function toggleChip(el) {
  const group = el.dataset.group;
  const value = el.dataset.value;
  const p = state.survey.profile;
  const arr = p[group];
  const idx = arr.indexOf(value);
  if (idx >= 0) arr.splice(idx, 1); else arr.push(value);
  el.classList.toggle('is-on', idx < 0);
  el.setAttribute('aria-pressed', String(idx < 0));
  localRefresh();
  queueSurveySave({ profile: { ...p } });
  const pc = $('#profileCard');
  if (pc) pc.innerHTML = profileCardHtml(state);
}

async function applyPresetAction(force, from) {
  const s = state.survey;
  if (!s || !s.rolePresetId) { toast('当前岗位未匹配到预设模板', 'warn'); return; }
  await flushSaves();
  if (hasPending() || !isEditable()) return;
  const resp = await api.post(`/api/surveys/${s.id}/apply-preset`, { roleId: s.rolePresetId, force: !!force });
  if (hasPending()) return;
  setSurvey(resp);
  if (from === 's03') state.ui.activityFilter = 'all';
  localRefresh();
  render();
  const role = state.meta.roles.find(r => r.id === s.rolePresetId);
  toast(force ? `已按「${role?.label || '岗位'}」预设重新补全岗位定位与职责` : `已套用「${role?.label || '岗位'}」预设：带入 ${resp.activities.length} 条候选业务活动`, 'success', 2400);
}

function setFilter(filter) {
  state.ui.activityFilter = filter;
  renderScrollKeep();
}

async function toggleActivity(id) {
  if (!isEditable()) return;
  const a = state.survey.activities.find(x => x.id === id);
  if (!a) return;
  await flushSaves();
  if (hasPending() || !isEditable()) return;
  const resp = await api.patch(`/api/surveys/${state.survey.id}/activities/${id}`, { included: !a.included });
  setSurvey(resp);
  renderScrollKeep();
}

async function bulkInclude(included) {
  if (!isEditable()) return;
  await flushSaves();
  if (hasPending()) return;
  const resp = await api.post(`/api/surveys/${state.survey.id}/activities/bulk`, { included, quality:true });
  setSurvey(resp);
  renderScrollKeep();
  toast(included ? '已全部纳入盘点' : '已全部取消纳入', 'info', 1600);
}

async function addActivity() {
  if (!isEditable()) return;
  await flushSaves();
  if (hasPending() || !isEditable()) return;
  const resp = await api.post(`/api/surveys/${state.survey.id}/activities`, {
    name: '未命名业务活动', category: '其他', included: true, standardProcess: true, dataForm: 'export', source: 'manual'
  });
  const newAct = resp.activities[resp.activities.length - 1];
  if (newAct) newAct.included = true;
  setSurvey(resp);
  localRefresh();
  state.ui.activityFilter = 'all';
  state.ui.modal = { type: 'activity', id: newAct.id, readOnly: false };
  state.ui.focusModalTitle = true;
  render();
}

async function deleteActivity(id) {
  if (!isEditable()) return;
  const a = state.survey?.activities.find(x => x.id === id);
  if (!a) return;
  const ok = await confirmDialog({
    title: '删除业务活动',
    message: `确定删除「<b>${esc(a.name)}</b>」？该活动的改善填写将一并移除，独立需求保留并解除关联。`,
    confirmText: '删除', danger: true
  });
  if (!ok) return;
  await flushSaves();
  if (hasPending()) return;
  const resp = await api.del(`/api/surveys/${state.survey.id}/activities/${id}`);
  setSurvey(resp);
  localRefresh();
  state.ui.modal = null;
  renderScrollKeep();
  toast('已删除业务活动', 'info', 1800);
}

async function addRequirement() {
  if (!isEditable()) return;
  await flushSaves();
  if (hasPending() || !isEditable()) return;
  const sid=state.survey.id;
  const name=await confirmDialog({title:'新增 AI 需求',message:'请先填写需求名称，再补充问题、输入和输出。',inputLabel:'需求名称',confirmText:'创建需求'});
  if(!name || !isEditable() || state.survey.id!==sid) return;
  const resp = await api.post(`/api/surveys/${sid}/requirements`, {name});
  if(state.survey?.id!==sid) return;
  const newReq = resp.requirements.filter(r => !r.focusCard).at(-1);
  setSurvey(resp);
  localRefresh();
  renderScrollKeep();
  if (newReq) {
    const inp = $(`[data-req-card="${newReq.id}"] .req-name`);
    if (inp) { inp.focus(); inp.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
  }
}

async function generateDraft() {
  if (!isEditable()) return;
  const text = $('#draftText').value.trim();
  if (!hasDemand({problem:text})) return toast('请先描述实际问题或希望 AI 完成的工作','warn');
  const sid = state.survey.id;

  await flushSaves();
  if (hasPending() || !isEditable() || state.survey.id !== sid) return;
  const fields = await api.post(`/api/surveys/${sid}/describe-demand`,{text});
  if (state.survey?.id !== sid || state.step !== 's04') return;
  if ($('#draftText').value.trim() !== text)
    return toast('描述已改变，请重新生成','warn');
  await flushSaves();
  if (hasPending() || !isEditable() || state.survey.id !== sid) return;
  const resp = await api.post(`/api/surveys/${sid}/requirements`,{
    ...fields
  });
  if (state.survey?.id !== sid) return;
  if (state.ui.draftText.trim() === text) state.ui.draftText = '';
  const newReq = resp.requirements.filter(r => !r.focusCard).at(-1);
  setSurvey(resp);
  localRefresh();
  state.ui.focusReqId = null;
  renderScrollKeep();
  if (newReq) {
    const card = $(`[data-req-card="${newReq.id}"]`);
    if (card) card.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  toast(`已生成需求草案${newReq ? ' ' + newReq.code : ''}：请核对问题、输入和输出，补充缺失信息`, 'success', 2800);
}

function addDuty() {
  if (!isEditable()) return;
  const s = state.survey;
  s.duties.push({ id:crypto.randomUUID(), name: '', desc: '', deliverable: '' });
  localRefresh();
  renderScrollKeep();
  const rows = document.querySelectorAll('.duty-row');
  const last = rows[rows.length - 1];
  if (last) {
    last.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const inp = last.querySelector('.duty-name');
    if (inp) inp.focus();
  }
  queueSurveySave({ duties: s.duties.map(x => ({ ...x })) });
}

async function deleteDuty(index) {
  if (!isEditable()) return;
  const s = state.survey;
  const d = s.duties[index];
  if (!d) return;
  if (s.duties.length <= 1) {
    toast('至少保留 1 条职责；如需更换内容可直接修改', 'warn', 2400);
    return;
  }
  if ((d.name || '').trim() || (d.desc || '').trim() || (d.deliverable || '').trim()) {
    const ok = await confirmDialog({
      title: '删除职责',
      message: `确定删除职责「<b>${esc(d.name || '未命名')}</b>」？`,
      confirmText: '删除', danger: true
    });
    if (!ok) return;
  }
  s.duties.splice(index, 1);
  localRefresh();
  renderScrollKeep();
  queueSurveySave({ duties: s.duties.map(x => ({ ...x })) });
  toast('已删除职责', 'info', 1600);
}

async function deleteRequirement(rid) {
  const r = state.survey?.requirements.find(x => x.id === rid);
  if (!r) return;
  const ok = await confirmDialog({
    title: '删除 AI 需求',
    message: `确定删除「<b>${esc(r.name || r.code)}</b>」？删除后不可恢复。`,
    confirmText: '删除', danger: true
  });
  if (!ok) return;
  await flushSaves();
  if (hasPending() || !isEditable()) return;
  const resp = await api.del(`/api/surveys/${state.survey.id}/requirements/${rid}`);
  setSurvey(resp);
  localRefresh();
  renderScrollKeep();
  toast('已删除 AI 需求', 'info', 1800);
}

async function removeRef(rid) {
  const r = state.survey?.requirements.find(x => x.id === rid);
  if (!r) return;
  r.refCase = null;
  localRefresh();
  queueReqSave(rid, { refCase: null });
  renderScrollKeep();
}

function saveScenarioForm() {
  if (!state.survey?.form) return;
  const form = state.survey.form;
  form.aiScenarios ||= [];
  for (const item of form.aiScenarios) {
    if (!item.primaryForm) {
      item.primaryForm = item.productForms?.[0] || (item.isAgent === '是' ? '智能体（Agent）' : '');
      item.secondaryForms = item.secondaryForms || item.productForms?.slice(1) || [];
    }
    syncScenarioProducts(item);
  }
  localRefresh();
  queueSurveySave({ form });
}

function updateScenarioFoot() {
  const foot = $('#aiScenarioFoot');
  const form = state.survey?.form;
  if (!foot || !form?.aiScenarioUse) return;
  const missing = aiScenarioIssues(form);
  const count = form.aiScenarios?.length || 0;
  foot.textContent = missing.length
    ? `还有 ${missing.length} 项待补充：${missing[0]}`
    : `已完成 ${count || 0} 项在用 AI 场景记录`;
}

function setAiScenarioUse(value) {
  if (!isEditable() || !state.survey?.form) return;
  const form = state.survey.form;
  form.aiScenarioUse = value;
  form.aiScenarios ||= [];
  if (value === '有' && !form.aiScenarios.length) form.aiScenarios.push(newAiScenario());
  saveScenarioForm();
  renderScrollKeep();
}

function addAiScenario() {
  if (!isEditable() || !state.survey?.form) return;
  const form = state.survey.form;
  form.aiScenarioUse = '有';
  form.aiScenarios ||= [];
  form.aiScenarios.push(newAiScenario());
  saveScenarioForm();
  renderScrollKeep();
  const cards = document.querySelectorAll('.scenario-card');
  const last = cards[cards.length - 1];
  if (last) {
    last.scrollIntoView({ block: 'start', behavior: 'smooth' });
    last.querySelector('[data-bind="aiScenario.name"]')?.focus();
  }
}

async function deleteAiScenario(index) {
  if (!isEditable() || !state.survey?.form) return;
  const list = state.survey.form.aiScenarios || [];
  const item = list[index];
  if (!item) return;
  const hasContent = [item.name, item.content, item.sopName, item.sopSteps].some((v) => String(v || '').trim());
  if (hasContent) {
    const ok = await confirmDialog({
      title: '删除在用 AI 场景',
      message: `确定删除「<b>${esc(item.name || '未命名场景')}</b>」？该场景的 SOP、智能体、Skill 和系统融合信息将一并移除。`,
      confirmText: '删除', danger: true
    });
    if (!ok) return;
  }
  list.splice(index, 1);
  saveScenarioForm();
  renderScrollKeep();
  toast('已删除在用 AI 场景', 'info', 1800);
}

function setScenarioAttr(index, field, value) {
  if (!isEditable()) return;
  const item = state.survey?.form?.aiScenarios?.[index];
  if (!item) return;
  item[field] = value;
  const dependents = {
    hasSop: ['sopName', 'sopSteps'],
    isAgent: ['agentMode'],
    hardwareSoftware: ['hardwareDetails'],
    embeddedInSystem: ['embeddedSystems', 'integrationMode']
  }[field];
  if (field === 'embeddedInSystem') {
    item.embeddedSystems = '';
    item.integrationMode = '';
  }
  if (dependents && !(
    (field === 'hasSop' && ['有完整 SOP', '有部分 SOP'].includes(value)) || value === '是'
  )) {
    for (const key of dependents) item[key] = '';
  }
  saveScenarioForm();
  renderScrollKeep();
}

function syncScenarioProducts(item) {
  item.secondaryForms = [...new Set((item.secondaryForms || []).filter((value) => value && value !== item.primaryForm))];
  item.productForms = [item.primaryForm, ...item.secondaryForms].filter(Boolean);
  const allForms = item.productForms;
  if (!allForms.includes('其他')) item.productOther = '';
}

function ensureScenarioProducts(item) {
  if (!item.primaryForm) {
    item.primaryForm = item.productForms?.[0] || (item.isAgent === '是' ? '智能体（Agent）' : '');
    item.secondaryForms = item.secondaryForms || item.productForms?.slice(1) || [];
  }
  syncScenarioProducts(item);
}

function setScenarioPrimary(index, value) {
  if (!isEditable()) return;
  const item = state.survey?.form?.aiScenarios?.[index];
  if (!item) return;
  ensureScenarioProducts(item);
  item.primaryForm = value;
  item.isAgent = value === '智能体（Agent）' ? '是' : '否';
  if (item.isAgent !== '是') item.agentMode = '';
  syncScenarioProducts(item);
  saveScenarioForm();
  renderScrollKeep();
}

function toggleUsageBlock(value) {
  if (!isEditable() || !state.survey?.form) return;
  const form = state.survey.form;
  const blocks = form.blocks ||= [];
  const at = blocks.indexOf(value);
  if (at >= 0) blocks.splice(at, 1);
  else if (blocks.length < 2) blocks.push(value);
  else {
    toast('主要障碍最多选择 2 项', 'warn', 2200);
    return;
  }
  saveScenarioForm();
  renderScrollKeep();
}

function toggleScenarioForm(index, value) {
  if (!isEditable()) return;
  const item = state.survey?.form?.aiScenarios?.[index];
  if (!item) return;
  ensureScenarioProducts(item);
  const at = item.secondaryForms.indexOf(value);
  if (at >= 0) {
    item.secondaryForms.splice(at, 1);
  }
  else item.secondaryForms.push(value);
  syncScenarioProducts(item);
  saveScenarioForm();
  renderScrollKeep();
}

async function submitSurvey(btn) {
  fields.checkpoint();
  const missed=fields.missing(4);
  if(missed){toast(missed,'warn');return;}
  if (!isEditable()) return;
  if (btn) { btn.disabled = true; btn.textContent = '提交中…'; }
  await flushSaves().catch(() => {});
  if (hasPending() || !isEditable()) {
    if (btn) { btn.disabled = false; btn.textContent = state.survey?.revising ? '重新提交' : '提交整体需求'; }
    toast('还有修改未保存成功，请先点击右上角「保存失败 · 点击重试」', 'error', 3600);
    return;
  }
  try {
    const resp = await api.post(`/api/surveys/${state.survey.id}/submit`, {});
    setSurvey(resp);
    state.ui.modal = null;
    render();
    window.scrollTo(0, 0);
    toast('调研已提交，可查看和导出', 'success', 3400);
  } catch (e) {
    if (btn) { btn.disabled = false; btn.textContent = state.survey?.revising ? '重新提交' : '提交整体需求'; }
    if (e instanceof ApiError && e.code === 'VALIDATION_FAILED' && Array.isArray(e.details)) {
      const list = e.details.map(d => `<li>${esc(d.message || String(d))}</li>`).join('');
      await alertDialog({
        title: '还不能提交',
        message: `<p>提交前还有未完成的必填项：</p><ul class="alert-list">${list}</ul>`,
        buttonText: '去补齐'
      });
    } else {
      toast(`提交失败：${e.message}`, 'error', 3400);
    }
  }
}

async function reopenSurvey(id) {
  const record = state.screen === 'records' ? state.records?.items.find(r => r.id === id) : state.survey;
  if (record?.id !== id || record.status !== 'submitted') return;
  const label = [record.profile.name, record.profile.role].filter(Boolean).join(' · ') || id;
  const ok = await confirmDialog({
    title: '修改已提交的调研？',
    message: `「<b>${esc(label)}</b>」将转回草稿，保留原编号和填写内容。<br>修改期间暂不计入已提交统计，请在第六阶段重新提交。`,
    confirmText: '开始修改'
  });
  if (!ok) return;
  const draft = await api.post('/api/surveys/' + id + '/reopen', { submittedAt: record.submittedAt });
  setSurvey(draft);
  state.ui.activityFilter = 'all';
  state.ui.modal = null;
  navigate('survey/' + id + '/s01');
  toast('已转为草稿，可点击顶部步骤修改，完成后请重新提交', 'success', 3600);
}

async function duplicateSurvey(id) {
  await flushSaves().catch(() => {});
  const resp = await api.post(`/api/surveys/${id}/duplicate`, {});
  setSurvey(resp);
  state.ui.modal = null;
  navigate(`survey/${resp.id}/s01`);
  toast('已复制为新调研（草稿），可继续修改', 'success', 2600);
}

async function deleteSurvey(id) {
  const item = state.records?.items.find(x => x.id === id);
  const who = item ? `${item.profile.name || '未命名'} · ${item.profile.role || '岗位未填'}` : id;
  const ok = await confirmDialog({
    title: '删除调研记录',
    message: `确定删除「<b>${esc(who)}</b>」的调研记录？<br><span class="c-dim">该记录下的业务活动与 AI 需求将一并删除，且不可恢复。</span>`,
    confirmText: '删除记录', danger: true
  });
  if (!ok) return;
  await api.del(`/api/surveys/${id}`);
  toast('已删除调研记录', 'info', 1800);
  if (state.records) {
    state.records.items = state.records.items.filter(x => x.id !== id);
  }
  try {
    state.records = await api.get('/api/surveys');
  } catch { /* keep list */ }
  renderScrollKeep();
}

async function openSurveyRecord(id) {
  const item = state.records?.items.find(x => x.id === id);
  const step = item ? (item.status === 'submitted' ? 's06' : `s0${Math.min(6, Math.max(1, item.step || 1))}`) : 's01';
  navigate(`survey/${id}/${step}`);
}

/* ============================== input bindings ============================== */

function refreshReqCard(rid) {
  const r = state.survey?.requirements.find(x => x.id === rid);
  if (!r) return;
  const badge = document.querySelector(`[data-req-badge="${rid}"]`);
  if (badge) {
    badge.className = 'badge ' + (r.complete ? 'badge--green' : 'badge--amber');
    badge.textContent = r.complete ? '三件事已写齐' : (r.threeReady ? '缺需求名称' : '三件事待补齐');
  }
  const foot = $('#reqFoot');
  if (foot && state.survey) {
    const m = state.survey.metrics;
    foot.textContent = `共 ${m.requirementCount} 条 AI 需求 · 三件事已写齐 ${m.completeRequirementCount} 条`;
  }
}

function lookupEmployeeByNo(value) {
  clearTimeout(employeeTimer);
  const employeeNo = String(value || '').trim();
  const token = ++employeeLookupToken;
  if (!employeeNo) return;
  const sid = state.survey?.id;
  employeeTimer = setTimeout(async () => {
    try {
      const employee = await api.get(`/api/employees/${encodeURIComponent(employeeNo)}`);
      if (token !== employeeLookupToken || !employee?.found || !isEditable() ||
          state.survey?.id !== sid || state.survey.profile.employeeNo.trim() !== employeeNo) return;
      let changed = false;
      for (const key of ['name', 'department', 'role']) {
        if (!employee[key] || state.survey.profile[key] === employee[key]) continue;
        state.survey.profile[key] = employee[key];
        changed = true;
        const input = document.querySelector(`[data-bind="profile.${key}"]`);
        if (input) input.value = employee[key];
      }
      if (!changed) return;
      localRefresh();
      queueSurveySave({ profile: { ...state.survey.profile } });
      const pc = $('#profileCard');
      if (pc) pc.innerHTML = profileCardHtml(state);
      const rh = $('#roleHint');
      if (rh) rh.innerHTML = roleHintHtml(state);
      if (employee.role) fields.suggestSystems(employee.role);
      toast('已按工号带出姓名、部门和岗位', 'success', 2200);
    } catch { /* 未匹配时保持手工填写 */ }
  }, 320);
}

function handleBoundInput(t) {
  if (!state.survey) return;
  const bind = t.dataset.bind;
  if (state.step === 's02') $('#dutyPreview')?.replaceChildren();
  const val = t.value;
  const s = state.survey;
  if (bind.startsWith('profile.')) {
    const field = bind.slice(8);
    if (field==='department' && val.trim() && val!==s.profile.department) {
      const role=state.meta.roles.find(r=>r.label===s.profile.role);
      const allowed=state.meta.roleDepartments?.[role?.id];
      if (allowed?.length && !allowed.some(d=>d.startsWith(val.trim()))) {
        s.profile.role='';
        document.querySelector('[data-bind="profile.role"]').value='';
      }
    }
    s.profile[field] = val;
    if(field==='role')fields.suggestSystems(val);
    localRefresh();
    queueSurveySave({ profile: { ...s.profile } });
    const pc = $('#profileCard');
    if (pc) pc.innerHTML = profileCardHtml(state);
    if (field === 'role' || field === 'department' || field === 'summary') {
      const rh = $('#roleHint');
      if (rh) rh.innerHTML = roleHintHtml(state);
    }
    if (field === 'employeeNo') lookupEmployeeByNo(val);
  } else if (bind === 'positioning') {
    s.positioning = val;
    localRefresh();
    queueSurveySave({ positioning: val });
  } else if (bind.startsWith('duty.')) {
    const i = Number(t.dataset.index);
    const field = bind.slice(5);
    const d = s.duties[i];
    if (!d) return;
    d[field] = val;
    localRefresh();
    queueSurveySave({ duties: s.duties.map(x => ({ ...x })) });
  } else if (bind === 'noAiScenarioNote') {
    s.form.noAiScenarioNote = val;
    saveScenarioForm();
  } else if (bind.startsWith('aiScenario.')) {
    const i = Number(t.dataset.index);
    const field = bind.slice('aiScenario.'.length);
    const scenario = s.form.aiScenarios?.[i];
    if (!scenario) return;
    scenario[field] = val;
    saveScenarioForm();
    updateScenarioFoot();
  } else if (bind.startsWith('req.')) {
    const rid = t.dataset.rid;
    const field = bind.slice(4);
    const r = s.requirements.find(x => x.id === rid);
    if (!r) return;
    if (!hasDemand({...r,[field]:val})) {
      t.value=r[field];
      toast('请保留需求名称或内容。要移除整条需求，请点击删除。','warn');
      return;
    }
    r[field] = val;
    localRefresh();
    queueReqSave(rid, { [field]: val });
    refreshReqCard(rid);
  }
}

function handleActivityField(t) {
  const modal = state.ui.modal;
  if (!modal || modal.type !== 'activity' || modal.readOnly || !state.survey) return;
  const a = state.survey.activities.find(x => x.id === modal.id);
  if (!a) return;
  const field = t.dataset.actField;
  let val;
  if (t.dataset.actNum === '1') {
    val = t.value === '' ? null : Number(t.value);
    if (val !== null && val < 0) { val = 0; t.value = '0'; }
  } else if (t.dataset.actBool === '1') {
    val = t.value === '1';
  } else {
    val = t.value;
  }
  if (field === 'name') {
    a.name = val;
    if (val.trim()) fields.syncModal(a,field);
    localRefresh();
    const live = document.getElementById('modalLive');
    if (live) live.innerHTML = modalLiveHtml(a, state.meta);
    if (String(val).trim()) queueActivitySave(a.id, { name: val });
    return;
  }
  a[field] = val;
  fields.syncModal(a,field);
  localRefresh();
  const live = document.getElementById('modalLive');
  if (live) live.innerHTML = modalLiveHtml(a, state.meta);
  queueActivitySave(a.id, { [field]: a[field] });
  if (field === 'hasSop') {
    rerenderModalKeepScroll();
    const titleInput = $('.modal__title-input');
    void titleInput;
  }
}

async function handleChangeBinding(t) {
  if (!state.survey) return;
  const ch = t.dataset.change;
  if (ch === 'draft-activity') {
    state.ui.selectedActivityId = t.value;
    prepareCasesForStep();
    loadCases();
  } else if (ch === 'req-activity') {
    const rid = t.dataset.rid;
    const r = state.survey.requirements.find(x => x.id === rid);
    if (!r) return;
    const val = t.value || null;
    r.activityId = val;
    localRefresh();
    queueReqSave(rid, { activityId: val });
    renderScrollKeep();
  } else if (ch === 'req-ref') {
    const rid = t.dataset.rid;
    const r = state.survey.requirements.find(x => x.id === rid);
    const cr = state.ui.caseResult;
    if (!r || !cr || cr.activityId !== r.activityId) return;
    if (t.value === '') return;
    const c = cr.items[Number(t.value)];
    if (!c) return;
    r.refCase = { sid: c.sid, t: c.t, rel: c.rel, ratio: c.ratio, score: c.score, src: c.src, ind: c.ind };
    localRefresh();
    queueReqSave(rid, { refCase: r.refCase });
    renderScrollKeep();
  }
}

/* ============================== events ============================== */

const actionHandlers = {
  home: () => guard(goHome, '返回首页'),
  'go-records': () => guard(goRecords, '打开调研记录'),
  'open-logic': () => guard(async () => {
    const route = location.hash;
    const response = await fetch('/filling-guide.md');
    if (!response.ok) throw new Error('填写说明加载失败，请重试');
    const guide = await response.text();
    if (route !== location.hash || state.ui.modal) return;
    state.ui.modal = { type: 'logic', guide, step: route.match(/s0[1-6]$/)?.[0] };
    renderOverlaysOnly();
  }, '填写说明'),
  'close-modal': () => closeModal(),
  'close-modal-backdrop': (el, e) => { if (e.target === el) closeModal(); },
  'retry-save': async () => {
    if (state.saveState !== 'error') return;
    saveErrorNotified = false;
    await flushSaves();
    toast(state.saveState === 'error' ? '仍然保存失败，请检查服务是否可用' : '已重新保存成功', state.saveState === 'error' ? 'error' : 'success', 2200);
  },
  'start-survey': (el) => guard(() => createSurvey(el), '新建调研'),
  'new-survey': (el) => guard(() => createSurvey(el), '新建调研'),
  'load-sample': (el) => guard(() => loadSample(el), '载入示例'),
  'goto-step': (el) => guard(() => goStep(el.dataset.step), '切换阶段'),
  'next-step': (el) => guard(() => nextStep(el.dataset.from), '进入下一阶段'),
  'toggle-chip': (el) => { if (state.survey) toggleChip(el); },
  'apply-preset': () => guard(() => applyPresetAction(false, 's03'), '套用岗位预设'),
  'apply-preset-again': () => guard(() => applyPresetAction(true, 's02'), '套用岗位预设'),
  'filter-activity': (el) => setFilter(el.dataset.filter),
  'toggle-activity': (el) => guard(() => toggleActivity(el.dataset.id), '更新纳入状态'),
  'bulk-include': (el) => guard(() => bulkInclude(el.dataset.value === '1'), '批量更新'),
  'suggest-duties': () => guard(async () => {
    if (!isEditable()) return;
    await flushSaves();
    if (hasPending()) return;
    const box = $('#dutyPreview');
    if (box.dataset.busy) return;
    box.dataset.busy='1';
    box.textContent='正在拆解…';
    const {rows,previewId,notice} = await api.post('/api/surveys/' + state.survey.id + '/breakdown', {}).finally(()=>{delete box.dataset.busy; box.textContent='';});
    box.dataset.preview=previewId || '';
    toast(notice,previewId?'success':'warn');
    const groups=new Map();
    for (const row of rows) {
      const key=canonical(row.duty.name);
      if (!groups.has(key)) groups.set(key,[]);
      groups.get(key).push(row);
    }
    box.innerHTML = rows.length ? [...groups.values()].map(group=>{
      const {duty}=group[0];
      const desc=meaningful(duty.desc) && canonical(duty.desc)!==canonical(duty.name) ? esc(duty.desc) : '';
      return `<section style="margin:16px 0"><b>${esc(duty.name)}</b>
        <span class="hint">${esc([...new Set(group.map(r=>r.source))].join(' · '))}</span>
        ${desc?'<div class="hint">'+desc+'</div>':''}
        ${group.map(r=>{
          const output=r.task?.deliverable || (!r.task && duty.deliverable);
          return `<label><input type="checkbox" checked value="${esc(r.key)}"><span>${esc(r.task?.name || '添加该职责')}
            ${meaningful(r.task?.description) && canonical(r.task.description)!==canonical(r.task.name)?'<br><span class="hint">'+esc(r.task.description)+'</span>':''}
            ${meaningful(output)?'<br>交付物　'+esc(output):''}</span></label>`;
        }).join('')}</section>`;
    }).join('') +
      '<button type="button" class="btn btn--primary btn--sm" data-action="apply-duties">添加勾选内容</button>' :
      '<p class="hint">没有新的可盘点事项。已有工作和信息不足的片段已跳过，可补充工作过程或交付物后再拆解。</p>';
  }, '拆解岗位'),
  'apply-duties': () => guard(async () => {
    if (!isEditable()) return;
    const selected = [...document.querySelectorAll('#dutyPreview input:checked')].map(el => el.value);
    if (!selected.length) return toast('请先勾选要加入的内容','warn');
    const id = state.survey.id;
    await flushSaves();
    if (hasPending()) return;
    const result = await api.post('/api/surveys/' + id + '/breakdown', {selected,previewId:$('#dutyPreview').dataset.preview});
    if (state.survey?.id !== id) return;
    setSurvey(result);
    renderScrollKeep();
    toast('已加入职责表和业务矩阵，可继续修改','success');
  }, '添加拆解内容'),
  'add-duty': () => guard(addDuty, '添加职责'),
  'delete-duty': (el) => guard(() => deleteDuty(Number(el.dataset.index)), '删除职责'),
  'add-activity': () => guard(addActivity, '添加业务活动'),
  'open-activity': (el) => {
    const ro = el.dataset.readonly === '1' || (state.survey && state.survey.status === 'submitted');
    openActivityModal(el.dataset.id, ro, el.dataset.focusTime === '1');
  },
  'delete-activity': (el) => guard(() => deleteActivity(el.dataset.id), '删除业务活动'),
  'add-req': () => guard(addRequirement, '新增 AI 需求'),
  'generate-draft': async el => {
    if (el.disabled) return;
    const label = el.innerHTML;
    el.disabled = true;
    el.textContent = 'DeepSeek 生成中…';
    try { await guard(generateDraft, '生成需求草案'); }
    finally { el.disabled = false; el.innerHTML = label; }
  },
  'delete-req': (el) => guard(() => deleteRequirement(el.dataset.rid), '删除 AI 需求'),
  'remove-ref': (el) => guard(() => removeRef(el.dataset.rid), '移除参考案例'),
  'view-req': (el) => { state.ui.modal = { type: 'req', rid: el.dataset.rid }; renderOverlaysOnly(); },
  'view-activity-detail': (el) => { state.ui.modal = { type: 'activity-detail', id: el.dataset.id }; renderOverlaysOnly(); },
  'set-ai-scenario-use': (el) => setAiScenarioUse(el.dataset.value),
  'add-ai-scenario': () => addAiScenario(),
  'delete-scenario': (el) => guard(() => deleteAiScenario(Number(el.dataset.index)), '删除在用 AI 场景'),
  'set-scenario-attr': (el) => setScenarioAttr(Number(el.dataset.index), el.dataset.field, el.dataset.value),
  'set-scenario-primary': (el) => setScenarioPrimary(Number(el.dataset.index), el.dataset.value),
  'toggle-scenario-secondary': (el) => toggleScenarioForm(Number(el.dataset.index), el.dataset.value),
  'toggle-scenario-form': (el) => toggleScenarioForm(Number(el.dataset.index), el.dataset.value),
  'toggle-usage-block': (el) => toggleUsageBlock(el.dataset.value),
  'submit-survey': (el) => guard(() => submitSurvey(el), '提交调研'),
  'open-survey': (el) => guard(() => openSurveyRecord(el.dataset.id), '打开调研'),
  'toggle-theme': () => toggleTheme(),
  'reopen-survey': el => guard(() => reopenSurvey(el.dataset.id), '修改调研'),
  'duplicate-survey': (el) => guard(() => duplicateSurvey(el.dataset.id), '复制调研'),
  'delete-survey': (el) => guard(() => deleteSurvey(el.dataset.id), '删除调研'),
  'open-export': (el) => { state.ui.modal = { type: 'export', surveyId: el.dataset.id }; renderOverlaysOnly(); },
  'records-status': (el) => { state.ui.recordsStatus = el.dataset.status; render(); },
  'reload-cases': () => loadCases({ force: true }),
  'reload-app': () => location.reload()
};

document.addEventListener('click', e => {
  if (e.target.closest('[data-activity-options], [data-improve]')) return;
  const el = e.target.closest ? e.target.closest('[data-action]') : null;
  if (!el) return;
  const action = el.dataset.action;
  const handler = actionHandlers[action];
  if (!handler) return;
  if (el.tagName === 'A' && action !== 'close-modal-backdrop') e.preventDefault();
  handler(el, e);
});

document.addEventListener('input', e => {
  const t = e.target;
  if (!t) return;
  if (t.tagName === 'TEXTAREA') sizeTextareas();
  if (t.id === 'draftText') state.ui.draftText = t.value;
  if (t.id === 'recordsSearch') {
    state.ui.recordsQuery = t.value;
    render();
    const inp = document.getElementById('recordsSearch');
    if (inp) {
      inp.focus();
      const v = inp.value;
      try { inp.setSelectionRange(v.length, v.length); } catch { /* ignore */ }
    }
    return;
  }
  if (t.dataset) {
    if (t.dataset.bind && t.tagName !== 'SELECT') { handleBoundInput(t); return; }
    if (t.dataset.actField && t.tagName !== 'SELECT') { handleActivityField(t); return; }
  }
});

document.addEventListener('change', e => {
  const t = e.target;
  if (!t || !t.dataset) return;
  if (t.dataset.bind && t.tagName === 'SELECT') { handleBoundInput(t); return; }
  if (t.dataset.actField && t.tagName === 'SELECT') { handleActivityField(t); return; }
  if (t.dataset.change) { handleChangeBinding(t).catch(err => toast(`操作失败：${err.message}`, 'error')); return; }
});

document.addEventListener('keydown', e => {
  const dialogOpen = document.getElementById('dialogHost')?.classList.contains('is-open');
  if (e.key === 'Escape' && state.ui.modal && !dialogOpen) {
    e.preventDefault();
    closeModal();
    return;
  }
  if ((e.key === 'Enter' || e.key === ' ') && e.target && e.target.matches && e.target.matches('.act-card')) {
    e.preventDefault();
    const ro = state.survey && state.survey.status === 'submitted';
    openActivityModal(e.target.dataset.id, ro);
  }
});

window.addEventListener('hashchange', () => { handleRoute(); });
window.addEventListener('beforeunload', event => {
  if (flushing || hasPending()) {
    event.preventDefault();
    event.returnValue = true;
  }
  // Avoid racing the ordinary save path with independent activity-only requests.
  if (!flushing && hasPending() && state.survey) flushSaves({keepalive:true}).catch(()=>{});
});

/* ============================== boot ============================== */

async function boot() {
  initTheme();
  const app = document.getElementById('app');
  if (app) app.innerHTML = `<div class="boot"><span class="spinner"></span>正在加载九典 AI 业务调研…</div>`;
  try {
    state.meta = await api.get('/api/meta');
    if(!state.meta.unified)toast('当前端口仍为旧服务，请在统一调研服务中填写。','warn',8000);
    await handleRoute();
  } catch (e) {
    if (app) {
      app.innerHTML = `<div class="boot boot--error">
        <b>无法加载应用</b>
        <span>${esc(e.message || '未知错误')}</span>
        <button class="btn btn--primary btn--sm" data-action="reload-app">重新加载</button>
      </div>`;
    }
  }
}

fields.connect(state,queueSurveySave,goRecords);
boot();

// Both profile fields support the same keyboard, search and free-entry behavior.
function picker(input, query = '') {
  for (const list of document.querySelectorAll('.dept-picker > span')) {
    const active = list.previousElementSibling === input;
    if (active) for (const option of list.children) {
      const departments=state.meta.roleDepartments?.[option.dataset.roleId];
      const dept=state.survey.profile.department.trim();
      option.hidden = !!(dept && departments?.length && !departments.includes(dept)) ||
        !option.textContent.toLowerCase().includes(query.trim().toLowerCase());
    }
    list.hidden = !active || !list.querySelector('button:not([hidden])');
    list.previousElementSibling.setAttribute('aria-expanded', String(!list.hidden));
  }
}
document.addEventListener('click', ({target}) => {
  if (target.matches('[data-dept],[data-role]')) {
    const input = target.parentNode.previousElementSibling;
    input.value = target.textContent;
    input.focus();
    input.dispatchEvent(new Event('input', { bubbles:true }));
  }
  picker(target.matches('.dept-picker input') ? target : null);
});
document.addEventListener('input', ({target}) => {
  if (target.matches('.dept-picker input')) picker(target, target.value);
});
document.addEventListener('focusin', ({target}) => {
  if (!target.closest('.dept-picker')) picker(null);
});
document.addEventListener('keydown', ev => {
  const parent = ev.target.closest('.dept-picker');
  if (!parent) return;
  const input = parent.querySelector('input');
  if (ev.key === 'Escape') { picker(null); input.focus(); }
  if (['ArrowDown','ArrowUp'].includes(ev.key)) {
    ev.preventDefault();
    if (input.nextElementSibling.hidden) picker(input);
    const options = [input, ...parent.querySelectorAll('button:not([hidden])')];
    options[(options.indexOf(ev.target) + (ev.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length].focus();
  }
});
