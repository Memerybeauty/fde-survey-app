import { icons } from '../icons.js';
import { esc } from '../ui.js';
import { topbar, STEPS } from './partials.js';

export function renderHome({ meta }) {
  return `
  <section class="screen screen--home">
    ${topbar({ variant: 'home' })}
    <main class="home">
      <div class="home__hero">
        <div class="home__copy">
          <h1 class="home__title">梳理日常工作，<span>发现 AI 机会</span></h1>
          <div class="home__cta">
            <button class="btn btn--primary btn--lg" data-action="start-survey" id="startSurveyBtn">
              开始填写调研表 ${icons.arrowRight(18)}
            </button>
            <button class="btn btn--ghost btn--lg" data-action="load-sample" id="loadSampleBtn">
              ${icons.spark(17)} 体验示例
            </button>
          </div>
        </div>
        <aside class="pipeline" aria-label="调研流程">
          <div class="pipeline__head">
            <span class="pipeline__title">填写流程</span>
            <span class="pipeline__en">共 ${STEPS.length} 步</span>
          </div>
          <ol class="pipeline__list">
            ${STEPS.map(s => `
              <li class="pipeline__item">
                <span class="pipeline__num">${s.num}</span>
                <span class="pipeline__body">
                  <span class="pipeline__name">${esc(s.label)}</span>
                  <span class="pipeline__desc">${esc(s.desc)}</span>
                </span>
              </li>`).join('')}
          </ol>
          <div class="pipeline__note">${icons.doc(16)} 草稿自动保存，可从「调研记录」继续填写</div>
        </aside>
      </div>
      ${meta?.version ? `<small class="release-version">FDE · v${esc(meta.version)}</small>` : ''}
    </main>
  </section>`;
}
