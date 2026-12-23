import { esc } from './ui.js';
import { api } from './api.js';

const box = document.querySelector('#detail');
try {
  let saved = null;
  try {
    saved = localStorage.getItem('fde.theme');
  } catch {
    saved = null;
  }
  document.documentElement.dataset.theme =
    saved === 'light' || saved === 'dark'
      ? saved
      : matchMedia('(prefers-color-scheme: light)').matches
        ? 'light'
        : 'dark';
  const id = new URLSearchParams(location.search).get('id');
  if (!/^\d+$/.test(id || '')) throw Error('案例编号无效');
  const c = await api.get('/api/cases/' + id);
  document.title = c.t + ' · 案例详情';
  box.innerHTML = `<div class="tag tag--blue">${esc(c.ind || '内部案例')}</div>
    <h1>${esc(c.t)}</h1><p class="hint">${esc(c.roles.join(' · '))}</p>
    ${[['业务问题', c.pain], ['解决方案', c.solution], ['输入资料', c.input], ['输出成果', c.output], [c.official ? '使用建议' : '应用效果', c.effect]]
      .filter(([, value]) => value)
      .map(([key, value]) => `<h3 class="card-title">${key}</h3><p>${esc(value)}</p>`)
      .join('')}
    ${c.official ? '<p class="hint">根据 WorkBuddy 官方资料整理的应用示例，可直接在本页阅读。</p>' : ''}
    <a class="btn btn--primary" href="${esc(c.src)}" rel="noopener noreferrer" target="_blank">${c.official ? '查看 WorkBuddy 官方方案' : '查看原文'} ↗</a>`;
} catch (err) {
  box.textContent = err.message;
}
