import { icons } from '../icons.js';
import { esc } from '../ui.js';
import { topbar, STEPS } from './partials.js';

export function renderHome(state) {
  return `
  <section class="screen screen--home">
    ${topbar({ variant: 'home' })}
    <div class="home">
      <div class="home__hero">
        <div class="home__copy">
          <h1 class="home__title">
            <span>先讲清岗位怎么干活，</span>
            <span>再谈<span class="c-green">AI 能帮什么</span>。</span>
          </h1>
          <div class="home__cta">
            <button class="btn btn--primary btn--lg" data-action="start-survey" id="startSurveyBtn">
              <span>开始填写调研表</span>${icons.chevronRight(15)}
            </button>
            <button class="btn btn--ghost btn--lg" data-action="load-sample" id="loadSampleBtn">载入示例看看</button>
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
    </div>
  </section>`;
}
