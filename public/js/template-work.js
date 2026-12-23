import { renderActivityModal, modalLiveHtml } from './views/survey.js';
import { evaluateActivity } from './calc.js';
import { api } from './api.js';

const detailDefaults = {
  hasSop: false, sopType: '个人', sopName: '', sopSteps: '', freqLabel: '中频',
  freqDesc: '', volatility: '稳定', peak: false, standardProcess: true,
  participant: '', participantDepartment: '', bizObject: '', dataForm: 'export', sensitive: false
};

export async function editWork(template, original, index, accept) {
  const meta = await api.get('/api/meta');
  const a = {
    ...detailDefaults, ...original.details, id: original.id, seq: index + 1,
    name: original.name, category: original.category, description: original.description,
    duty: original.duty, included: original.included, systems: original.systems,
    deliverable: original.deliverable, dataUsed: original.materials,
    monthlyCount: original.count, minutes: original.minutes, people: original.people
  };
  if (/^(本人|本岗位)$/.test(a.participant)) a.participant='';
  a.sopType ||= meta.sopTypes[0];
  const host = document.getElementById('dialogHost');
  const state = { meta, survey: { activities: [a], duties: template.duties } };
  const previous = document.activeElement;
  let changed = false, peopleEdited = original.peopleEdited;
  function draw() {
    const scroll = host.querySelector('.modal__body')?.scrollTop || 0;
    Object.assign(a, evaluateActivity(a));
    host.innerHTML = renderActivityModal(state, { id: a.id, template: true });
    host.querySelector('.modal__body').scrollTop = scroll;
  }
  function close() {
    document.removeEventListener('keydown', keydown);
    host.oninput = host.onclick = null;
    host.replaceChildren();
    document.body.classList.remove('modal-open');
    previous?.focus({ preventScroll: true });
  }
  function cancel() {
    if (!changed || confirm('放弃本次未完成的工作事项修改？')) close();
  }
  function keydown(ev) {
    if (ev.key === 'Escape') cancel();
  }
  host.oninput = ({target}) => {
    const k = target.dataset.actField;
    if (!k) return;
    changed = true;
    if (k === 'people') peopleEdited = true;
    a[k] = target.dataset.actBool ? target.value === '1'
      : target.dataset.actNum && target.value !== '' ? Number(target.value) : target.value;
    if (k === 'hasSop') return draw();
    Object.assign(a, evaluateActivity(a));
    host.querySelector('#modalLive').innerHTML = modalLiveHtml(a, meta);
  };
  host.onclick = ({target}) => {
    const action = target.closest('button')?.dataset.action;
    if (action === 'close-modal' || target.dataset.action === 'close-modal-backdrop') return cancel();
    if (action !== 'accept-work') return;
    const name = a.name.trim();
    const issue = !name ? '请填写工作事项名称' :
      template.activities.some((row,j) => j !== index && row.name.trim() === name) ? '该岗位已有同名工作事项' : '';
    const title = host.querySelector('[data-act-field="name"]');
    title.setCustomValidity(issue);
    if (!title.reportValidity()) return;
    for (const el of host.querySelectorAll('[data-act-num]')) {
      el.step = el.dataset.actField === 'people' ? '1' : 'any';
      el.max = '1000000';
      if (!el.reportValidity()) return;
    }
    const details = Object.fromEntries(Object.keys(detailDefaults).map(k => [k, a[k]]));
    close();
    accept({ ...original, details, name, duty: a.duty, included: a.included,
      category: a.category, description: a.description, systems: a.systems, materials: a.dataUsed,
      deliverable: a.deliverable, count: a.monthlyCount, minutes: a.minutes, people: a.people, peopleEdited });
  };
  draw();
  document.addEventListener('keydown', keydown);
  document.body.classList.add('modal-open');
  host.querySelector('[data-act-field="name"]').focus();
}
