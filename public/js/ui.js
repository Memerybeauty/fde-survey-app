import {hasText} from './requirement-content.js';
import { icons } from './icons.js';

export function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function fmt1(n) {
  const v = Number(n) || 0;
  return v.toFixed(1);
}

export function fmtDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  const pad = x => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fmtDateShort(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  const pad = x => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function timeHM(iso) {
  const d = iso ? new Date(iso) : new Date();
  const pad = x => String(x).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function todayStr() {
  const d = new Date();
  const pad = x => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/* ------------------------------- toast ------------------------------- */
export function toast(message, type = 'info', duration = 2600) {
  const host = document.getElementById('toastHost');
  if (!host) return;
  const el = document.createElement('div');
  el.className = `toast toast--${type}`;
  const ic = type === 'success' ? icons.check(15) : type === 'error' ? icons.warn(15) : icons.info(15);
  el.innerHTML = `<span class="toast-ico">${ic}</span><span class="toast-msg">${esc(message)}</span>`;
  // Avoid carrying success messages from a previous page over the current form.
  host.querySelectorAll('.toast--success,.toast--info').forEach(old => old.remove());
  host.appendChild(el);
  requestAnimationFrame(() => el.classList.add('is-show'));
  setTimeout(() => {
    el.classList.remove('is-show');
    setTimeout(() => el.remove(), 260);
  }, duration);
}

/* ------------------------------ confirm ------------------------------ */
export function confirmDialog({ title, message, confirmText = '确认', cancelText = '取消', danger = false, inputLabel = '' }) {
  return new Promise(resolve => {
    const host = document.getElementById('dialogHost');
    host.innerHTML = `
      <div class="dialog" role="alertdialog" aria-modal="true" aria-label="${esc(title)}">
        <div class="dialog__head">
          <h3>${esc(title)}</h3>
          <button class="icon-btn" data-dialog-close aria-label="关闭">${icons.close(16)}</button>
        </div>
        <div class="dialog__body"><p>${message}</p>
          ${inputLabel ? `<input class="input" maxlength="300" required aria-label="${esc(inputLabel)}" placeholder="${esc(inputLabel)}">` : ''}
        </div>
        <div class="dialog__foot">
          <button class="btn btn--ghost" data-dialog-close>${esc(cancelText)}</button>
          <button class="btn ${danger ? 'btn--danger' : 'btn--primary'}" data-dialog-ok>${esc(confirmText)}</button>
        </div>
      </div>`;
    host.classList.add('is-open');
    document.body.classList.add('modal-open');

    const cleanup = () => {
      host.classList.remove('is-open');
      host.innerHTML = '';
      host.onclick = null;
      document.body.classList.remove('modal-open');
      document.removeEventListener('keydown', onKey);
    };
    const done = val => { cleanup(); resolve(val); };
    const onKey = e => { if (e.key === 'Escape') done(false); };
    host.onclick = e => { if (e.target === host) done(false); };
    const input=host.querySelector('input');
    const ok=host.querySelector('[data-dialog-ok]');
    if (input) {
      ok.disabled=true;
      input.oninput=()=>{ok.disabled=!hasText(input.value);};
      input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)ok.click();};
    }
    ok.addEventListener('click', () => done(input?input.value.trim():true));
    host.querySelectorAll('[data-dialog-close]').forEach(b => b.addEventListener('click', () => done(false)));
    document.addEventListener('keydown', onKey);
    (input||ok).focus();
  });
}

/* ------------------------------- alert ------------------------------- */
export function alertDialog({ title, message, buttonText = '知道了' }) {
  return new Promise(resolve => {
    const host = document.getElementById('dialogHost');
    host.innerHTML = `
      <div class="dialog" role="alertdialog" aria-modal="true" aria-label="${esc(title)}">
        <div class="dialog__head">
          <h3>${esc(title)}</h3>
          <button class="icon-btn" data-dialog-close aria-label="关闭">${icons.close(16)}</button>
        </div>
        <div class="dialog__body">${message}</div>
        <div class="dialog__foot">
          <button class="btn btn--primary" data-dialog-close>${esc(buttonText)}</button>
        </div>
      </div>`;
    host.classList.add('is-open');
    document.body.classList.add('modal-open');
    const cleanup = () => {
      host.classList.remove('is-open');
      host.innerHTML = '';
      host.onclick = null;
      document.body.classList.remove('modal-open');
      document.removeEventListener('keydown', onKey);
    };
    const done = () => { cleanup(); resolve(true); };
    const onKey = e => { if (e.key === 'Escape' || e.key === 'Enter') done(); };
    host.onclick = e => { if (e.target === host) done(); };
    host.querySelectorAll('[data-dialog-close]').forEach(b => b.addEventListener('click', done));
    document.addEventListener('keydown', onKey);
    host.querySelector('[data-dialog-close]').focus();
  });
}
