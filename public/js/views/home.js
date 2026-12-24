import { icons } from '../icons.js';
import { esc } from '../ui.js';
import { topbar, STEPS } from './partials.js';

export function renderHome(state) {
  const meta = state.meta;
  return `
  <section class="screen screen--home">
    ${topbar({ variant: 'home' })}
    <div class="home">
      <div class="home__hero">
        <div class="home__copy">
          <div class="home__kicker"><span class="kicker-dot"></span>FDE 岗位调研 · 6 阶段 · 本地案例库 ${meta?.casesTotal || 698} 条</div>
          <h1 class="home__title">
            <span>先讲清岗位怎么干活，</span>
            <span>再谈<span class="c-green">AI 能帮什么</span>。</span>
          </h1>
          <p class="home__desc">跟着 6 个阶段把岗位画像、岗位说明书、业务活动矩阵、AI 需求清单和在用 AI 场景一次走完；逐条算年工时上界与初筛结论，自动匹配已落地案例，最后一键导出交付包。</p>
          <div class="home__cta">
            <button class="btn btn--primary btn--lg" data-action="start-survey" id="startSurveyBtn">
              <span>开始填写调研表</span>${icons.chevronRight(15)}
            </button>
            <button class="btn btn--ghost btn--lg" data-action="load-sample" id="loadSampleBtn">载入示例看看</button>
          </div>
          <div class="home__meta">
            <span>${icons.check(13)} 自动保存</span>
            <span>${icons.check(13)} 目标 20 分钟内</span>
            <span>${icons.check(13)} 可导出 Excel / Markdown / CSV</span>
          </div>
        </div>

        <aside class="pipeline" aria-label="调研流水线">
          <div class="pipeline__head">
            <span class="pipeline__title">调研流水线</span>
            <span class="pipeline__en">PIPELINE · 6 STAGES</span>
          </div>
          <ol class="pipeline__list">
            ${STEPS.map((s, i) => `
              <li class="pipeline__item">
                <span class="pipeline__num">${s.num}</span>
                <span class="pipeline__body">
                  <span class="pipeline__name">${esc(s.label)} <em>${s.en}</em></span>
                  <span class="pipeline__desc">${esc(s.desc)}</span>
                </span>
                <span class="pipeline__out">${esc(s.output)}</span>
              </li>
              ${i < STEPS.length - 1 ? '<li class="pipeline__line" aria-hidden="true"></li>' : ''}
            `).join('')}
          </ol>
          <div class="pipeline__core">
            <span class="pipeline__core-tag">CORE QUESTION</span>
            <p>这条任务，值不值得让 AI 来做？</p>
          </div>
        </aside>
      </div>
      <footer class="home__foot">
        <span>九典 AI 业务调研 · FDE 版</span>
        <span class="dot">·</span>
        <span>6 阶段：画像 → 岗位说明书 → 盘点表 → 需求卡片 → 在用场景 → 交付包</span>
        <span class="dot">·</span>
        <button class="link-btn" data-action="go-records">查看调研记录</button>
        <span class="dot">·</span>
        <a class="link-btn" href="/analysis.html#analysis">调研分析</a>
        <a class="link-btn" href="/analysis.html#settings">基础数据</a>
      </footer>
    </div>
  </section>`;
}
