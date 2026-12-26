import { icons } from '../icons.js';
import { esc, fmtDate, fmt1 } from '../ui.js';
import { topbar, pageHeader, emptyState } from './partials.js';

function statusBadge(status) {
  return status === 'submitted'
    ? `<span class="badge badge--green">已提交</span>`
    : `<span class="badge badge--amber">草稿</span>`;
}

function progressPips(progress) {
  const done = progress?.completed || [false, false, false, false, false, false];
  const count = done.filter(Boolean).length;
  return `<span class="pips" title="已完成 ${count} / ${done.length} 个阶段">${done.map((d, i) => `<i class="${d ? 'is-on' : ''}"></i>`).join('')}</span><span class="pips__txt">${count}/${done.length}</span>`;
}

function fmtFillDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  if (!total) return '—';
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const parts = [];
  if (hours) parts.push(`${hours} 小时`);
  if (mins) parts.push(`${mins} 分`);
  if (secs || !parts.length) parts.push(`${secs} 秒`);
  return parts.join(' ');
}

function rowActions(item) {
  const openLabel = item.status === 'submitted' ? '查看' : '继续填写';
  return `
    <div class="row-actions">
      <button class="btn btn--sm btn--primary-soft" data-action="open-survey" data-id="${item.id}">${openLabel}</button>
      ${item.status === 'submitted' ? `<button class="btn btn--sm btn--ghost" data-action="reopen-survey" data-id="${item.id}">修改</button>` : ''}
      <button class="icon-btn" data-action="open-export"  data-id="${item.id}" title="导出交付物" aria-label="导出">${icons.download(15)}</button>
      <button class="icon-btn" data-action="duplicate-survey" data-id="${item.id}" title="复制为新调研" aria-label="复制">${icons.copy(15)}</button>
      <button class="icon-btn icon-btn--danger" data-action="delete-survey" data-id="${item.id}" title="删除" aria-label="删除">${icons.trash(15)}</button>
    </div>`;
}

export function renderRecords(state) {
  const r = state.records;
  if (!r) {
    return `
    <section class="screen screen--records">
      ${topbar({ variant: 'records' })}
      <div class="page page--wide">
        ${pageHeader({ eyebrow: 'RECORDS · 本地持久化', title: '调研记录', desc: '所有草稿与已提交调研都保存在服务端 SQLite。' })}
        <div class="card pad loading-block">${state.error ? `<span class="c-red">加载失败：${esc(state.error)}</span><button class="btn btn--ghost btn--sm" data-action="go-records">重试</button>` : '<span class="spinner"></span>正在加载调研记录…'}</div>
      </div>
    </section>`;
  }
  const ui = state.ui;
  const overall = r?.overall || { surveys: 0, submitted: 0, drafts: 0, totalAnnualHours: 0 };
  const q = (ui.recordsQuery || '').trim().toLowerCase();
  const status = ui.recordsStatus || 'all';
  const items = (r?.items || []).filter(it => {
    if (status !== 'all' && it.status !== status) return false;
    if (!q) return true;
    return [it.profile.name, it.profile.department, it.profile.role, it.profile.employeeNo, it.id, it.section, it.batch].join(' ').toLowerCase().includes(q);
  });

  const exports = [
    ['xlsx','Excel 工作簿'], ['summary', '调研汇总'], ['activities', '活动明细'], ['requirements', 'AI 需求'], ['aiScenarios', '在用 AI 场景'], ['json', '完整 JSON']
  ].map(([format, label]) => {
    const params = new URLSearchParams({ format, status, q });
    return `<a class="btn btn--sm btn--primary-soft" download href="/api/surveys/export?${esc(params)}">${icons.download(14)}${label}</a>`;
  }).join('');

  const toolbar = `
    <div class="records-toolbar">
      <div class="search-box">
        ${icons.search(15)}
        <input type="search" id="recordsSearch" placeholder="搜索姓名 / 部门 / 科室 / 批次 / 岗位 / 工号" value="${esc(ui.recordsQuery || '')}" aria-label="搜索调研记录">
      </div>
      <div class="tabs" role="tablist" aria-label="状态筛选">
        ${[['all', '全部', r?.overall?.surveys || 0], ['draft', '草稿', overall.drafts], ['submitted', '已提交', overall.submitted]].map(([k, label, n]) => `
          <button class="tab ${status === k ? 'is-active' : ''}" data-action="records-status" data-status="${k}">${label} <span class="tab__n">${n}</span></button>
        `).join('')}
      </div>
    </div>`;

  const tableRows = items.map(it => `
    <tr>
      <td>
        <div class="who">
          <span class="avatar avatar--sm">${esc((it.profile.name || '?').slice(0, 1))}</span>
          <div class="who__txt">
            <b>${esc(it.profile.name || '未填姓名')}</b>
            <span>${esc(it.profile.employeeNo || '工号未填')}</span>
          </div>
        </div>
      </td>
      <td><span class="td-main">${esc(it.profile.department || '—')}</span><span class="td-sub">${esc(it.profile.role || '岗位未填')}</span></td>
      <td>${it.paused?'<span class="badge badge--amber">待补充</span>':statusBadge(it.status)}</td>
      <td>${progressPips(it.progress)}</td>
      <td class="num">${it.metrics.includedCount} 条</td>
      <td class="num c-green">${it.metrics.focusCount || 0} 条</td>
      <td class="num">${fmtFillDuration(it.fillSeconds)}</td>
      <td class="num">${it.metrics.requirementCount} 条</td>
      <td><span class="td-sub">${fmtDate(it.updatedAt)}</span></td>
      <td>${rowActions(it)}</td>
    </tr>`).join('');

  const cards = items.map(it => `
    <article class="record-card">
      <div class="record-card__top">
        <div class="who">
          <span class="avatar">${esc((it.profile.name || '?').slice(0, 1))}</span>
          <div class="who__txt">
            <b>${esc(it.profile.name || '未填姓名')}</b>
            <span>${esc(it.profile.employeeNo || '—')}</span>
          </div>
        </div>
        ${it.paused?'<span class="badge badge--amber">待补充</span>':statusBadge(it.status)}
      </div>
      <div class="record-card__role">${esc(it.profile.department || '—')} · ${esc(it.profile.role || '岗位未填')}</div>
      <div class="record-card__metrics">
        <div><span>进度</span><b>${progressPips(it.progress)}</b></div>
        <div><span>已纳入</span><b>${it.metrics.includedCount} 条</b></div>
        <div><span>希望改善</span><b class="c-green">${it.metrics.focusCount || 0} 条</b></div>
        <div><span>填写时长</span><b>${fmtFillDuration(it.fillSeconds)}</b></div>
        <div><span>AI 需求</span><b>${it.metrics.requirementCount} 条</b></div>
      </div>
      <div class="record-card__foot">
        <span class="td-sub">更新于 ${fmtDate(it.updatedAt)}</span>
        ${rowActions(it)}
      </div>
    </article>`).join('');

  return `
  <section class="screen screen--records">
    ${topbar({ variant: 'records' })}
    <div class="page page--wide">
      ${pageHeader({
        eyebrow: 'RECORDS · 本地持久化',
        title: '调研记录',
        right: `<div class="row-actions"><button type="button" class="btn btn--ghost btn--sm" disabled aria-disabled="true">分析筛选结果</button><button type="button" class="btn btn--ghost btn--sm" disabled aria-disabled="true">基础数据</button></div>`,
        desc: '所有草稿与已提交调研都保存在服务端 SQLite；可继续填写、导出交付物、复制为新调研或删除。'
      })}
      <div class="stat-grid stat-grid--4">
        <div class="stat"><span class="stat__label">全部记录</span><div class="stat__val"><b>${overall.surveys}</b><small>份</small></div></div>
        <div class="stat"><span class="stat__label">已提交</span><div class="stat__val"><b class="c-green">${overall.submitted}</b><small>份</small></div></div>
        <div class="stat"><span class="stat__label">草稿</span><div class="stat__val"><b>${overall.drafts}</b><small>份</small></div></div>
        <div class="stat"><span class="stat__label">预计年工时合计</span><div class="stat__val"><b>${fmt1(overall.totalAnnualHours)}</b><small>h / 年</small></div></div>
      </div>
      <div class="card records-card">
        <div class="records-card__head">${toolbar}</div>
        ${items.length ? `
          <div class="analysis-export">
            <div><b>导出筛选结果 · ${items.length} 份</b><div class="td-sub">按 V3 调研口径导出，工作簿包含 10 张分析表。文件含个人信息，请妥善保管。</div></div>
            <div class="analysis-links">${exports}</div>
          </div>
          <div class="table-wrap records-table-wrap">
            <table class="data-table records-table">
              <thead><tr>
                <th>填写人</th><th>部门 / 岗位</th><th>状态</th><th>进度</th><th class="num">已纳入</th><th class="num">希望改善</th><th class="num">填写时长</th><th class="num">AI 需求</th><th>更新时间</th><th>操作</th>
              </tr></thead>
              <tbody>${tableRows}</tbody>
            </table>
          </div>
          <div class="record-cards">${cards}</div>
        ` : emptyState({
          icon: 'search',
          title: r && r.items.length ? '没有符合条件的记录' : '还没有调研记录',
          desc: r && r.items.length ? '换个关键词，或切换状态筛选看看。' : '从首页开始一份新的岗位调研，或先载入示例看看效果。',
          action: `<button class="btn btn--primary" data-action="new-survey">${icons.plus(15)}<span>新建调研</span></button>`
        })}
      </div>
    </div>
  </section>`;
}
