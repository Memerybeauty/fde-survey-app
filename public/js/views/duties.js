import { icons } from '../icons.js';
import { esc } from '../ui.js';

// Survey and template editors share the same layout but persist to different models.
export function dutyEditor(s, role = null, prefix = '', locked = new Set(), extra = '') {
  const duties = s.duties || [];
  const binding = (i, key) => prefix
    ? `data-key="${prefix}duties.${i}.${key}"`
    : `data-bind="duty.${key}"`;
  return `
        <div class="sec-head">
          <div class="sec-head__left">
            <h3 class="card-title">岗位职责拆分</h3>
            <span class="tag tag--blue" id="dutyRole">${esc(s.profile.role || '未填岗位')}${s.profile.department ? ' · ' + esc(s.profile.department) : ''}</span>
            <span class="sec-head__meta">共 <b id="dutyCount">${duties.length}</b> 条职责${role ? ' · 已按预设补全' : ''}</span>
          </div>
          <div class="sec-head__right">
            ${role ? `<button type="button" class="btn btn--ghost btn--sm" data-action="apply-preset-again">${icons.refresh(14)} 按岗位预设重新补全</button>` : ''}

          </div>
        </div>

        <label class="field field--block">
          <span class="field__label">岗位定位<span class="field__hint">一句话说清这个岗位为什么存在、对谁负责</span></span>
          <textarea class="input" rows="2" id="positioningInput" ${prefix ? `data-key="${prefix}positioning"` : 'data-bind="positioning"'} placeholder="例如：负责公司核心业务系统与基础环境的稳定运行……">${esc(s.positioning)}</textarea>
        </label>

        ${extra}
        <div class="duty-table">
          <div class="duty-head">
            <span>#</span><span>职责描述：做什么、怎么做</span><span>关键交付物</span><span></span>
          </div>
          <div class="duty-list" id="dutyList">
            ${duties.length ? duties.map((d, i) => `
              <div class="duty-row" data-duty-index="${i}">
                <span class="duty-num">${String(i + 1).padStart(2, '0')}</span>
                <div class="duty-fields">
                  <input class="input duty-name" type="text" ${binding(i, 'name')} data-index="${i}" value="${esc(d.name)}" placeholder="职责名，如：日常巡检与告警值班">
                  <textarea class="input duty-desc" rows="2" ${binding(i, 'desc')} data-index="${i}" placeholder="做什么、怎么做（越具体越好）">${esc(d.desc)}</textarea>
                </div>
                <textarea class="input duty-deliver" rows="2" ${binding(i, 'deliverable')} data-index="${i}" placeholder="关键交付物">${esc(d.deliverable)}</textarea>
                ${locked.has(d.id) ? '' : `<button type="button" class="icon-btn icon-btn--danger duty-del"  ${prefix ? `data-do="removeDuty:${i}"` : 'data-action="delete-duty"'} data-index="${i}" title="删除这条职责" aria-label="删除第 ${i + 1} 条职责">${icons.close(15)}</button>`}
              </div>`).join('') : `<div class="duty-empty">还没有职责。点下方「补充一条职责」${role ? '，或按岗位预设重新补全' : ''}。</div>`}
          </div>
        </div>
            <button type="button" class="btn btn--primary-soft wide-add" ${prefix ? 'data-do="addDuty"' : 'data-action="add-duty"'}>${icons.plus(14)} 补充一条职责</button>`;
}
