import { adminPassword, login } from '../tests/admin-helper.js';
import { chromium } from 'playwright-core';
import { createApp } from '../server/app.js';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let firstIdea=true;
const ctx = createApp({ adminPassword, dbPath: ':memory:', insightOptions:{key:'mock',request:async(_,options)=>{
    const input=JSON.parse(JSON.parse(options.body).messages[1].content);
    const response=input.demands && !input.samples ? {title:'联合进度核验',problem:'统一进度与风险核对',input:'周报和任务记录',output:'同一份延期清单和进度摘要',acceptance:'逐条人工核实差异'}:input.candidates?{rows:input.candidates.map(v=>({id:v.id,value:75,feasibility:80,reason:'具备材料'}))}:input.demands?{paragraphs:Array(7).fill('整体研判')}:
      input.demand?{caseId:null,level:0,valueReason:'改善',feasibilityReason:'待验证',boundary:'未知',boundaryReason:'材料不足',reach:null,overhead:null,scores:Array(11).fill(4),evidence:Array(11).fill('测试'),
      confidence:'中',actions:'生成',plan:'人工核验',reason:'测试',gaps:'待核验'}:{ideas:firstIdea?[{title:'测试培训手册',theme:'培训资料整理',kind:'全新机会',reason:'重复编辑',input:'材料',output:'手册',plan:'编排',checks:'核验',risk:'待确认',difficulty:'中',reuse:'培训'},
      {title:'测试信息校验',theme:'数据校验',kind:'全新机会',reason:'反复核对',input:'数据',output:'清单',plan:'检查',checks:'复核',risk:'待确认',difficulty:'低',reuse:'资料'}]:[]};
    if(input.activity&&!input.demand)firstIdea=false;
    return {ok:true,json:async()=>({choices:[{message:{content:JSON.stringify(response)}}]})};
  }}, draftModel:{
  key:'mock', request:async (_url,opts)=>{
    const payload=JSON.parse(JSON.parse(opts.body).messages[1].content);
    assert.match(payload.描述,/差异清单/);
    assert.equal(payload.关联活动,null);
    const proposal={name:'归档核查助手',problem:'人工比对耗时',input:'归档记录',output:'生成差异清单',acceptance:'由主管复核'};
    return {ok:true,json:async()=>({choices:[{message:{content:JSON.stringify(proposal)}}]})};
  }
}, workflowModel:{
  key:'mock', request:async (_url,opts)=>{
    const payload=JSON.parse(JSON.parse(opts.body).messages[1].content);
    if(payload.日常工作与具体事项){
      const archive=payload.日常工作与具体事项.includes('归档');
      return {ok:true,json:async()=>({choices:[{message:{content:JSON.stringify({
        items: archive
          ? [{title:'核对文件归档完整性',description:'按周期核对归档文件和差异记录',sourceQuote:'每月核对文件归档完整性'}]
          : [{title:'整理访谈纪要',description:'汇总访谈记录并形成纪要',sourceQuote:'每周输出访谈纪要'}]
      })}}]})};
    }
    const ids=(payload.工作事项||[]).map(item=>item.id);
    const archive=(payload.工作事项||[]).some(item=>item.title.includes('归档'));
    return {ok:true,json:async()=>({choices:[{message:{content:JSON.stringify({
      activities:[archive
        ? {name:'归档完整性核查',description:'根据归档记录核对文件完整性并生成差异清单',deliverable:'归档差异清单',sourceWorkItemIds:ids}
        : {name:'访谈纪要整理',description:'整理访谈记录并形成可复核纪要',deliverable:'访谈纪要',sourceWorkItemIds:ids}]
    })}}]})};
  }
}});
const server = await new Promise((resolve) => {
  const instance = ctx.app.listen(0, '127.0.0.1', () => resolve(instance));
});
const origin = 'http://127.0.0.1:' + server.address().port;
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: true
  });
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  page.on('dialog', (dialog) => dialog.accept());
  const errors = [];
  page.on('pageerror', (err) => {
    console.error(err);
    errors.push(err.message);
  });
  page.on('console', (m) => {
    if (m.type() === 'error') console.error(m.text());
  });
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.status() + ' ' + r.url());
  });
  const by = (k) => page.locator('[data-do="' + k + '"]');
  const click = async (k) => by(k).first().click();
  const chip = async (k, v) =>
    page
      .locator('[data-field$=".' + k + '"][data-value="' + v + '"]')
      .first()
      .click();
  const type = async (k, v) => page.locator('[data-key="s.' + k + '"]').fill(v);
  const check = async () => {
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(overflow <= 1, 'horizontal overflow ' + overflow);
    assert.deepEqual(errors, []);
  };
  const snap = async (name) => {
    if (process.env.SHOTS) await page.screenshot({ path: join(tmpdir(), 'fde-' + name + '.png') });
  };
  await page.goto(origin);
  await page.locator('#startSurveyBtn').waitFor();
  await page.locator('.pipeline').waitFor();
  assert.equal(await page.locator('.home__kicker,.home__desc,.home__meta,.home__foot').count(),0);
  await snap('home');
  const help = page.locator('[data-action="open-logic"]');
  assert.equal((await help.innerText()).trim(), '填写说明');
  await help.click();
  const guide = page.locator('.modal--logic');
  await guide.locator('summary').filter({hasText:'04 AI 需求'}).click();
  await guide.getByText('路径 C · 暂无需求').waitFor();
  await guide.locator('summary').filter({hasText:'05 在用 AI 场景'}).click();
  await guide.getByText('是否为智能体').waitFor();
  const download = page.waitForEvent('download');
  await guide.locator('a[download]').click();
  assert.equal(await (await download).failure(), null);
  await guide.locator('.modal__foot button').click();
  const theme = await page.locator('html').getAttribute('data-theme');
  await page.locator('.theme-btn').click();
  await page.locator('#startSurveyBtn').click();
  await page.locator('.s01-grid').waitFor();
  await help.click();
  await guide.locator('details[open] summary').filter({hasText:'01 基础信息'}).waitFor();
  await guide.locator('.modal__foot button').click();
  assert.equal(await page.locator('.stepper .step').count(), 6);
  await page.locator('.topbar [data-action="go-records"]').click();
  await page.locator('.records-card').waitFor();
  const recordActions = page.locator('.page-head__right .row-actions a');
  assert.deepEqual(await recordActions.allTextContents(), ['分析筛选结果', '基础数据']);
  await page.locator('[data-action="records-status"][data-status="draft"]').click();
  await page.locator('#recordsSearch').fill('A & B');
  const scoped=new URL(await recordActions.first().getAttribute('href'),origin);
  assert.equal(scoped.searchParams.get('q'),'a & b');
  assert.equal(scoped.searchParams.get('status'),'草稿');
  await page.locator('#recordsSearch').fill('');
  await page.locator('[data-action="records-status"][data-status="all"]').click();
  await page.locator('.brand').click();
  await page.locator('.pipeline').waitFor();
  const cookie = await login(origin);
  const adminGet = path => fetch(origin + path, { headers: { cookie } });
  const baseSettings = await (await adminGet('/api/quick/settings')).json();
  assert.equal(baseSettings.schemaVersion, 3);
  assert.equal(baseSettings.templates, undefined);
  const roles = baseSettings.roles
    .filter((role) => {
      const linked = baseSettings.roleDepartments[role.id] || [];
      return !linked.length || linked.includes('系统运维部');
    })
    .slice(0, 6);
  assert.notEqual(await page.locator('html').getAttribute('data-theme'), theme);
  await page.locator('.theme-btn').click();
  assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
  for (let i = 0; i < 6; i++) {
    await page.setViewportSize(i % 2 ? { width: 390, height: 844 } : { width: 1366, height: 860 });
    await check();
    await page.locator('#startSurveyBtn').click();
    await page.locator('.s01-grid').waitFor();
    assert.equal(await page.locator('[data-bind="profile.surveyDate"]').count(),0);
    assert.equal(await page.locator('.role-hint').count(),0);
    assert.equal(await page.getByText('只填写当前总体频率').count(),0);
    assert.equal(await page.locator('.step.is-done').count(), 0);
    assert.equal(await page.locator('.survey-guide[data-guide-step="s01"]').isVisible(),i % 2 === 0);
    assert.equal(await page.locator('.s01-main .card').first().locator('.field__label .req').count(),4);
    assert.match(await page.locator('.s01-main .card').first().innerText(),/必填/);
    if (i % 2 === 0) assert.match(await page.locator('.survey-guide[data-guide-step="s01"]').innerText(),/调研名单预设/);
    assert.equal(await page.locator('[data-bind="profile.supervisor"],[data-group="tools"]').count(),0);
    assert.equal(await page.getByText('使用办公工具').count(),0);
    assert.ok(await page.locator('[data-group="aiTools"]').first().isVisible());
    assert.ok(await page.locator('[data-group="models"]').first().isVisible());
    if (i === 1) {
      await page.locator('[data-bind="profile.employeeNo"]').fill('000');
      await page.waitForFunction(() => document.querySelector('[data-bind="profile.name"]')?.value === '试填0');
      assert.equal(await page.locator('[data-bind="profile.department"]').inputValue(),'系统运维部');
      assert.equal(await page.locator('[data-bind="profile.role"]').inputValue(),roles[0].label);
      await page.locator('[data-bind="profile.employeeNo"]').fill('2026072401');
      await page.waitForFunction(() => document.querySelector('[data-bind="profile.name"]')?.value === '郭赜睿');
      assert.equal(await page.locator('[data-bind="profile.department"]').inputValue(),'AI研究室');
      assert.equal(await page.locator('[data-bind="profile.role"]').inputValue(),'AI 应用开发工程师');
    }
    await page.locator('[data-bind="profile.employeeNo"]').fill('00' + i);
    const dept = page.locator('[data-bind="profile.department"]');
    assert.equal(await page.locator('[data-bind="profile.summary"]').count(),0);
    assert.equal(await page.locator('[data-key="s.section"]').count(),0);
    assert.equal(await page.locator('.dept-picker,#deptOptions,#roleOptions,[data-dept],[data-role]').count(),0);
    await dept.fill('系统运维部');
    assert.equal(await dept.inputValue(), '系统运维部');
    await page.locator('[data-bind="profile.name"]').fill('试填' + i);
    await page.locator('[data-bind="profile.role"]').fill(roles[i].label);
    await chip('usage', '从未使用');
    await check();
    if (i === 1) await snap('mobile');
    await page.locator('[data-from="s01"]').click();
    await page.locator('[data-step="s02"].is-active').waitFor();
    assert.equal(await page.locator('.survey-guide[data-guide-step="s02"]').isVisible(),i % 2 === 0);
    assert.equal(await page.locator('.work-actions > span.hint').count(),0);
    assert.equal(await page.locator('#positioningInput,.duty-table,.duty-fields').count(),0);
    assert.equal(await page.locator('[data-action="apply-preset-again"]').count(),0);
    await page.locator('#workSummary').fill('每周输出访谈纪要，整理访谈记录并形成纪要，交给项目负责人复核。');
    await page.locator('[data-action="preview-work-items"]').click();
    await page.locator('.work-item-title').first().waitFor();
    assert.deepEqual(await page.locator('.work-item-field > span').allTextContents(),['工作事项','具体操作']);
    assert.equal(await page.locator('.work-item-title').first().inputValue(),'整理访谈纪要');
    if (i === 0) {
      const repeated=page.waitForResponse(r=>r.url().endsWith('/work-items/preview')&&r.status()===200);
      await page.locator('[data-action="preview-work-items"]').click();
      const merged=await (await repeated).json();
      assert.equal(merged.added,0);
      assert.equal(merged.merged,1);
      assert.equal(merged.items.length,1);
    }
    assert.equal(await page.locator('.activity-drafts-card,[data-action="preview-activities"],[data-action="confirm-activity-drafts"]').count(),0);
    if (i === 0) await snap('s02');
    await page.locator('[data-from="s02"]').click();
    await check();
    await page
      .locator('[data-step="s03"].is-active')
      .waitFor()
      .catch(async (err) => {
        console.log(await page.locator('#toastHost').innerText());
        throw err;
      });
    await page.locator('.act-card').first().waitFor();
    await check();
    assert.equal(await page.locator('.survey-guide[data-guide-step="s03"]').isVisible(),i % 2 === 0);
    if (i === 0) {
      assert.equal(await page.locator('[data-filter="quality"],[data-filter="candidates"]').count(),0);
      assert.doesNotMatch(await page.locator('#actGrid').innerText(),/未进入候选|进入候选/);
      assert.equal(await page.locator('.act-card__tags .badge').filter({hasText:/[有无] SOP/}).count(),0);
      assert.match(await page.locator('#actGrid').innerText(),/业务说明[\s\S]+交付物/);
      assert.equal(await page.locator('.act-card__meta').count(),0);
      assert.ok(await page.getByText('预计耗时填写 →').count());
      assert.ok(await page.locator('.act-card').count()>0);
      await page.locator('[data-filter="all"]').click();
      await page.locator('[data-action="add-activity"]').first().click();
      await page.locator('[data-act-field="name"]').fill('仅用于验证删除的临时活动');
      await page.locator('[data-act-field="deliverable"]').fill('验证记录');
      await page.locator('.modal__foot-actions [data-action="close-modal"]').first().click();
      const last=page.locator('.act-card').filter({hasText:'仅用于验证删除的临时活动'});
      const deletedId=await last.getAttribute('data-id');
      await last.locator('[data-action="delete-activity"]').click();
      await page.locator('[data-dialog-ok]').click();
      await page.locator('.act-card[data-id="'+deletedId+'"]').waitFor({state:'detached'});
      await click('pause');
      await page.locator('[data-action="open-survey"]:visible').first().click();
      await by('focus:0').waitFor();
      assert.equal(await page.locator('.act-card[data-id="'+deletedId+'"]').count(),0);
      assert.ok(await page.locator('.act-card').first().locator('.toggle-btn').evaluate(el => el.nextElementSibling?.matches('[data-improve]')));
      await page.locator('.act-card').first().getByText('预计耗时填写 →').click();
      assert.match(await page.locator('.modal__eyebrow').innerText(),/预计耗时填写/);
      assert.equal(await page.locator('#modalLive,.modal__aside').count(),0);
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-act-field')),'monthlyCount');
      await snap('workload-modal');
      assert.ok(await page.locator('.duty-group').count()>=1);
      assert.match(await page.locator('.duty-group').first().innerText(),/整理访谈纪要/);
      assert.equal(await page.locator('[data-act-field="duty"],[data-act-field="category"],[data-act-field="hasSop"],[data-act-field="sopName"],[data-act-field="people"],[data-act-field="participantDepartment"]').count(),0);
      assert.equal(await page.locator('.activity-advanced').count(),0);
      await page.locator('[data-act-field="minutes"]').fill('37');
      await page.locator('.modal__foot-actions [data-action="close-modal"]').first().click();
      await page.locator('.act-card').first().click();
      assert.equal(await page.locator('[data-act-field="minutes"]').inputValue(),'37');
      await page.locator('.modal__foot-actions [data-action="close-modal"]').first().click();
    }
    assert.equal(await page.locator('.workTable').count(),0);
    if (i === 4) await snap('work');
    assert.equal(await page.locator('[data-field$=".response"]').count(),0);
    assert.equal(await page.locator('#matrixStats .stat').count(),2);
    assert.equal(await page.locator('#matrixStats').getByText('预计年工时合计').count(),0);
    assert.equal(await page.locator('#matrixStats').getByText('工时未填 · 选填').count(),0);
    if (i !== 1) {
      for (let j = 0; j < 1; j++) {
        await click('focus:' + j);
        assert.equal(await page.locator('#matrixStats .stat--green b').textContent(),String(j+1));
        assert.equal(await page.locator('.act-card [data-field$=".pains"]').count(),0);
      }
    }
    await page.locator('[data-from="s03"]').click();
    await page
      .locator('[data-step="s04"].is-active')
      .waitFor()
      .catch(async (err) => {
        console.log(await page.locator('#toastHost').innerText());
        throw err;
      });
    await check();
    assert.equal(await page.locator('.survey-guide[data-guide-step="s04"]').isVisible(),i % 2 === 0);
    assert.equal(await page.locator('#draftActivitySelect,[data-change="draft-activity"],[data-change="req-activity"]').count(),0);
    assert.equal(await page.locator('.req-card [data-change="req-form"]').count(),0);
    assert.equal(await page.locator('[data-keep="trialAssessment"]').count(),0);
    assert.equal(await page.getByText('试点评估（选填，不阻止提交）').count(),0);
    assert.equal(await page.locator('[data-key="s.skip"]').count(),0);
    if (i === 0) {
      await page.locator('[data-action="add-req"]').first().click();
      await page.locator('[data-req-card]').waitFor();
      assert.equal(await page.locator('[data-bind="req.name"]').inputValue(),'新 AI 需求');
      await page.locator('[data-bind="req.name"]').fill('临时需求');
      await page.locator('[data-bind="req.problem"]').fill('验证连续编辑');
      await page.locator('[data-action="delete-req"]').click();
      await page.locator('[data-dialog-ok]').click();
      await page.locator('[data-req-card]').waitFor({state:'detached'});
      assert.equal(await page.locator('.case-panel,a.case-card').count(),0);
    }
    assert.equal(await page.locator('[data-field$=".response"]').count(),0);
    if (i !== 1) {
      for (let j = 0; j < 1; j++) {
        if (j) await click('nextScene:' + j);

        if (i === 0) {
          await page.getByRole('button',{name:'编辑活动详情'}).click();
          assert.equal(await page.locator('[data-act-field="people"],[data-act-field="duty"],[data-act-field="hasSop"]').count(),0);
          await page.locator('.modal__foot-actions [data-action="close-modal"]').first().click();
          assert.equal(await page.locator('.scene-sop-field').count(),1);
          await page.locator('.scene-sop-field [data-field$=".sopStatus"][data-value="有"]').click();
          const guidedInput=page.locator('[data-key$=".inputs"][data-scene-text="1"]');
          assert.equal(await guidedInput.inputValue(),'');
          assert.ok((await guidedInput.getAttribute('placeholder')).length>10);
        }
        await page.locator('[data-key$=".pains"][data-scene-text="1"]').fill('重复劳动，人工整理耗时且容易遗漏');
        await page.locator('[data-key$=".inputs"][data-scene-text="1"]').fill('业务表单、历史记录');
        await page.locator('[data-key$=".actions"][data-scene-text="1"]').fill('提取信息并生成初稿');
        assert.equal(await page.locator('[data-key$=".outputs"][data-scene-text="1"]').count(),0);
      }
    }
    if (i === 0) await snap('s04');
    await page.locator('[data-from="s04"]').click();
    await page.locator('[data-step="s05"].is-active').waitFor();
    assert.equal(await page.locator('.survey-guide[data-guide-step="s05"]').isVisible(),i % 2 === 0);
    if (i % 2 === 0) assert.match(await page.locator('.survey-guide[data-guide-step="s05"]').innerText(),/只记录已经投入使用的 AI 场景/);
    assert.equal(await page.getByText('当前使用 AI 的主要障碍').count(),0);
    assert.equal(await page.locator('[data-bind="noAiScenarioNote"]').count(),0);
    if (i === 0 || i === 1) {
      await page.locator('[data-action="set-ai-scenario-use"][data-value="有"]').click();
      await page.locator('.scenario-card').waitFor();
      assert.equal(await page.locator('[data-bind="aiScenario.sopName"],[data-bind="aiScenario.sopSteps"],.scenario-advanced,[data-action="set-scenario-primary"]').count(),0);
      assert.equal(await page.locator('[data-action="set-scenario-attr"][data-field="isSkill"]').count(),3);
      await page.locator('[data-bind="aiScenario.name"]').fill('合同条款审查');
      await page.locator('[data-bind="aiScenario.status"]').selectOption('稳定使用');
      await page.locator('[data-bind="aiScenario.content"]').fill('法务上传合同后，AI 标记风险条款并给出修改建议，法务复核后进入审批。');
      await page.locator('[data-action="set-scenario-attr"][data-field="hasSop"][data-value="有完整 SOP"]').click();
      await page.locator('[data-action="set-scenario-attr"][data-field="isAgent"][data-value="是"]').click();
      assert.equal(await page.locator('[data-bind="aiScenario.agentMode"]').count(),0);
      assert.equal(await page.getByText('智能体工作方式').count(),0);
      await page.locator('[data-action="set-scenario-attr"][data-field="isSkill"][data-value="是"]').click();
      await page.locator('[data-action="set-scenario-attr"][data-field="hardwareSoftware"][data-value="是"]').click();
      assert.equal(await page.locator('[data-bind="aiScenario.hardwareDetails"]').count(),0);
      assert.equal(await page.getByText('软硬件组成').count(),0);
      await page.locator('[data-action="set-scenario-attr"][data-field="embeddedInSystem"][data-value="是"]').click();
      assert.equal(await page.locator('[data-bind="aiScenario.embeddedSystems"],[data-bind="aiScenario.integrationMode"]').count(),0);
      await page.waitForFunction(() => document.getElementById('aiScenarioFoot')?.textContent.includes('已完成 1 项在用 AI 场景记录'));
      if (i === 0) {
        await page.locator('[data-action="add-ai-scenario"]').click();
        assert.equal(await page.locator('.scenario-card').count(), 2);
        await page.locator('[data-action="delete-scenario"]').last().click();
        assert.equal(await page.locator('.scenario-card').count(), 1);
      }
      await snap('ai-scenarios-' + i);
      await check();
    } else {
      await page.locator('[data-action="set-ai-scenario-use"][data-value="无"]').click();
    }
    await page.locator('[data-from="s05"]').click();
    await page.locator('[data-step="s06"].is-active').waitFor();
    assert.equal(await by('sign').count(),0);
    assert.equal(await page.locator('.page--survey > .stat-grid .stat').count(),3);
    assert.equal(await page.locator('.page--survey > .stat-grid').getByText('预计年工时合计').count(),0);
    if (i === 0) {
      assert.match(await page.locator('.scenario-summary').innerText(),/合同条款审查/);
      await page.locator('.scenario-summary [data-action="view-scenario"]').click();
      const scenarioModal=page.locator('.modal[aria-label="在用 AI 场景详情"]');
      await scenarioModal.waitFor();
      assert.match(await scenarioModal.innerText(),/场景内容/);
      assert.match(await scenarioModal.innerText(),/Skill\s+是/);
      assert.doesNotMatch(await scenarioModal.innerText(),/智能体工作方式/);
      assert.doesNotMatch(await scenarioModal.innerText(),/软硬件组成/);
      await scenarioModal.locator('[data-action="close-modal"]').last().click();
      const requirementRow=page.locator('.s05-req-list').first().locator('.s05-req-row').first();
      assert.equal(await requirementRow.locator('.s05-req-name b').innerText(),'访谈纪要整理');
      assert.match(await requirementRow.locator('.td-sub').innerText(),/重复劳动/);
      assert.doesNotMatch(await requirementRow.locator('.td-sub').innerText(),/未关联活动/);
    }
    assert.deepEqual(await page.locator('.cand-table th').allTextContents(),['业务活动','业务描述','交付物','改善意愿','预计年工时','详情']);
    if (i === 4) assert.equal(await page.locator('.cand-table tbody tr').filter({hasText:'希望改善'}).count(), 1);
    assert.equal(await page.locator('.cand-table tbody tr').count(), 1);
    if (i !== 1) {
      const focusRow=page.locator('.cand-table tbody tr').filter({hasText:'希望改善'}).first();
      await focusRow.getByRole('button',{name:'查看详情'}).click();
      const detailModal=page.locator('.modal[aria-label="活动填写详情"]');
      await detailModal.waitFor();
      assert.match(await detailModal.innerText(),/当前填写详情/);
      assert.doesNotMatch(await detailModal.innerText(),/AI 形态/);
      assert.doesNotMatch(await detailModal.innerText(),/希望得到什么结果/);
      assert.equal(await detailModal.locator('[data-action="edit-activity-detail"]').count(),1);
      if (i === 0) {
        assert.match(await detailModal.innerText(),/重复劳动，人工整理耗时且容易遗漏/);
        assert.match(await detailModal.innerText(),/是否有 SOP\s+有/);
      }
      await detailModal.locator('[data-action="close-modal"]').last().click();
    }
    assert.doesNotMatch(await page.locator('body').innerText(), /P[012] ≥|快照冻结|工作量与数据核对/);
    await page.locator('#submitBtn').click();
    await page.locator('.submit-banner').waitFor();
    if (i===1) {
      const earlier = page.url().replace('/s06','/s02');
      await page.goto(earlier);
      await page.waitForURL(/s06$/);
      assert.equal(await page.locator('#positioningInput, #submitBtn').count(),0);
      await page.locator('.cand-table [data-action="view-activity-detail"]').first().click();
      await page.locator('.modal[aria-label="活动填写详情"]').waitFor();
      assert.equal(await page.locator('.modal [data-act-field]:enabled').count(),0);
      assert.equal(await page.locator('.modal [data-action="edit-activity-detail"]').count(),0);
      await page.locator('.modal__foot [data-action="close-modal"]').click();
    }
    await check();
    await page.locator('.brand').click();
    await page.locator('.pipeline').waitFor();
    console.log('完成模板', i + 1);
  }
  await page.goto(origin + '/#/records');
  await recordActions.last().click();
  await page.getByRole('button', { name: '取消' }).click();
  await page.locator('.records-card').waitFor();
  await page.locator('[data-action="records-status"][data-status="submitted"]').click();
  await recordActions.first().click();
  const passwordInput = page.locator('.admin-dialog input');
  await passwordInput.fill('incorrect');
  await passwordInput.press('Enter');
  await page.getByText('管理密码错误，请重新输入').waitFor();
  assert.equal(await page.locator('.op-nav').count(), 0);
  // Two locked page visits and one incorrect password must each return 401.
  assert.deepEqual(errors.splice(0), Array(3).fill('401 ' + origin + '/api/admin/session'));
  await passwordInput.fill(adminPassword);
  await passwordInput.press('Enter');
  await page.locator('.pool-dot').first().waitFor({timeout:15000});
  assert.equal(await page.getByText(/先推进哪些需求|岗位对比/).count(),0);
  await page.locator('.pool-dot').first().evaluate(el=>el.scrollIntoView({block:'center'}));
  await page.locator('.pool-dot').first().hover();
  await page.locator('.demand-tip').waitFor();
  assert.match(await page.locator('.demand-tip').innerText(),/价值.*可行性/);
  if(process.env.SHOTS) await page.locator('.pool').screenshot({path:join(tmpdir(),'fde-demand-map.png')});
  await click('sort:1');
  await click('sort:0');
  assert.doesNotMatch(await page.locator('.contender').first().innerText(),/预计年节省/);
  assert.deepEqual(await page.locator('.op-nav button').allTextContents(),['01　整体需求分析','02　应用机会挖掘']);
  const navWidths=await page.locator('.op-nav button').evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().width));
  assert.ok(Math.abs(navWidths[0]-navWidths[1])<1);
  await click('panel:2');
  await page.getByRole('heading',{name:/应用建议/}).waitFor();
  assert.equal(await page.locator('#causeMap,.compare-rows,#advanced,#flow,#heat,#bubble').count(),0);
  await check();
  await click('mine');
  const openIdea=()=>page.locator('.idea [data-pool="item0"]').click({timeout:15000});
  await openIdea();
  const descriptionLabels=await page.locator('.pool-detail[open] .demand-description dt').allTextContents();
  assert.deepEqual(descriptionLabels,['流程、痛点与目标','资料及来源','成果及使用人','验收与复核']);
  assert.doesNotMatch(await page.locator('.pool-detail[open]').innerText(),/筛选理由|实施路径|可推广至/);
  assert.equal(await page.locator('#executive,[data-do="jumpReport"]').count(),0);
  assert.equal(await page.locator('.idea-actions [data-do="adopt:0"]').count(),1);
  await page.locator('#note0').fill('保留意见');
  await page.reload();
  await click('panel:2');
  assert.equal(await page.locator('#note0').inputValue(),'保留意见');
  await page.locator('[data-idea-filter=status]').selectOption('1');
  await page.locator('[data-do=resetIdeas]').click();
  await openIdea();
  assert.equal(await page.locator('#note0').inputValue(),'保留意见');
  await page.locator('#status0').selectOption({label:'暂缓'});
  await click('decide:0');
  await page.getByText('暂缓 · 全新机会',{exact:false}).first().waitFor();
  await page.keyboard.press('Escape');
  const exported=page.waitForEvent('download');
  await page.getByText('全部分析 · 4 张表').click();
  assert.equal(await (await exported).failure(),null);
  await click('panel:1');
  assert.equal(await page.locator('.pool-zone').count(),4);
  assert.equal(await page.locator('#executive').count(),0);
  await page.locator('.pool-item').first().click();
  const tracked=page.locator('.pool-detail[open]');
  assert.deepEqual(await tracked.locator('.demand-description dt').allTextContents(),descriptionLabels);
  await tracked.getByText('需求描述',{exact:true}).waitFor();
  assert.equal(await tracked.locator('.pool-more').count(),0);
  assert.equal(await tracked.locator('.axis-review dd').count(),2);
  await tracked.locator('[data-pool=close]').click();
  const size=await page.locator('.pool-item').count();
  assert.ok(size>0);
  await page.locator('.pool-zone').first().click();
  assert.equal(await page.locator('.pool-item').count(),Number(await page.locator('.pool-zone strong').first().textContent()));
  await page.locator('[data-pool="4"]').click();
  await page.locator('[data-pool="all"]').click();
  assert.equal(await page.locator('.pool-item').count(),size);
  assert.equal(await page.locator('.pool-dot,.empty-dot').count(),size);
  await page.locator('.pool-dot,.empty-dot').first().click();
  assert.equal(await tracked.count(),1);
  await page.keyboard.press('Escape');
  await tracked.waitFor({state:'hidden'});
  assert.equal(await page.locator('.report-source table:visible').count(),0);
  await page.locator('.report-source > summary').click();
  const adopted=page.locator('#adoptedAnalysis');
  await adopted.locator('.adopted-kpis').waitFor();
  assert.match(await adopted.innerText(),/已记录在用 AI 场景[\s\S]+已有在用场景占比/);
  assert.match(await adopted.innerText(),/SOP 覆盖情况/);
  assert.match(await adopted.innerText(),/是否智能体/);
  assert.match(await adopted.innerText(),/是否为 Skill/);
  assert.match(await adopted.innerText(),/是否软硬件结合/);
  assert.match(await adopted.innerText(),/是否嵌入业务系统/);
  await adopted.locator('.adopted-scenarios summary').click();
  assert.equal(await adopted.locator('.adopted-scenarios tbody tr').count(),2);
  await adopted.scrollIntoViewIfNeeded();
  await snap('adopted-analysis');
  await click('tab:AI需求池');
  await page.getByText('需求状态分布').waitFor();
  await check();
  await page.setViewportSize({ width: 1366, height: 860 });
  await snap('analysis');
  const tabs = await (await adminGet('/api/quick/report')).json();
  assert.equal(tabs.人员画像.length, 7);
  assert.equal(tabs.业务活动明细.length, 7);
  assert.equal(tabs.工作事项.length, 7);
  assert.equal(tabs.AI需求池.length, 6);
  assert.equal(tabs.在用AI场景.length, 7);
  assert.equal(tabs.AI机会评估, undefined);
  const editor=page.locator('.demand-editor');
  await page.locator('.pool-item').first().click();
  await page.locator('[data-do="edit:1"]').click();
  await editor.locator('[name=riskLevel]').selectOption('高');
  assert.deepEqual(await editor.locator('.review-fields [name]').evaluateAll(nodes=>nodes.map(n=>n.name)),['value','feasibility','opinion']);
  assert.equal(await editor.locator('input[type=checkbox],[name=role],[name=name],[name=plan]').count(),0);
  await editor.locator('[name=value]').fill('0');
  await editor.getByText('保存需求').click();
  await editor.getByText('请填写两项评分和评估意见').waitFor();
  for(const [k,value] of Object.entries({value:'95',feasibility:'80',opinion:'数据可复核'}))
    await editor.locator('[name='+k+']').fill(value);
  const savedAssessment=page.waitForResponse(r=>r.url().includes('/quick/demands'));
  await editor.getByText('保存需求').click();
  assert.equal((await savedAssessment).status(),200);
  await page.getByText(/数据可复核/).first().waitFor();
  await tracked.getByText('补充描述与评估').click();
  assert.equal(await editor.locator('[name=value]').inputValue(),'95');
  assert.equal(await editor.locator('[name=feasibility]').inputValue(),'80');
  assert.equal(await editor.locator('[name=opinion]').inputValue(),'数据可复核');
  await editor.getByText('取消').click();
  assert.match(await tracked.locator('.axis-review').innerText(),/人工 95 分/);
  const targetId=await tracked.getAttribute('data-id');
  await tracked.locator('[data-pool=close]').click();
  await page.locator('.pool-item').nth(1).click();
  await tracked.getByText('合并到已有需求').click();
  assert.equal(await editor.locator('textarea').count(),0);
  assert.ok(await editor.getByText('确认合并').isDisabled());
  await editor.locator('select[name=target]').selectOption('0');
  await editor.getByText('确认合并').click();
  await page.waitForFunction(()=>document.querySelectorAll('.pool-item').length===4);
  await page.waitForFunction(()=>document.querySelectorAll('.pool-dot').length===4);
  await page.locator('.pool-item').first().click();
  assert.equal(await tracked.getAttribute('data-id'),targetId);
  await tracked.getByText(/数据可复核/).first().waitFor();
  await tracked.getByText('已合并的需求 · 1').click();
  await tracked.locator('[data-pool=close]').click();
  await click('panel:2');
  await page.locator('[data-do="ideaMerge:0"]').click();
  await editor.locator('select[name=target]').selectOption('0');
  await editor.getByText('确认合并').click();
  await page.locator('.pool-item').first().click();
  await tracked.getByText('已合并的需求 · 2').waitFor();
  await tracked.getByText('补充描述与评估').click();
  await editor.getByText('恢复 AI 评分').click();
  await tracked.getByText('数据可复核',{exact:false}).waitFor({state:'hidden'});
  assert.doesNotMatch(await tracked.locator('.axis-review').innerText(),/人工 95 分/);
  assert.equal(await page.locator('.pool-item').count(),4);
  await tracked.locator('[data-pool=close]').click();
  await click('panel:2');
  await page.locator('[data-do^="ideaEdit:"]').first().click();
  await editor.locator('[name="title"]').waitFor();
  await editor.getByText('取消').click();
  await page.locator('[data-do^="adopt:"]').first().click();
  await page.locator('.idea-actions').filter({hasText:'已独立入池'}).waitFor();
  await click('panel:1');
  assert.equal(await page.locator('.pool-item').count(),5);
  await check();
  const file = join(tmpdir(), 'fde-quick-test.xlsx');
  await writeFile(
    file,
    Buffer.from(await (await adminGet('/api/quick/report?format=xlsx')).arrayBuffer())
  );
  console.log('Excel', file);
  await click('settings');
  assert.equal(await page.getByText('岗位模板').count(),0);
  assert.equal(await page.getByText('调研范围与折算标准').count(),0);
  assert.equal(await page.locator('[data-dict="categories"],[data-dict="roots"],[data-dict="capabilities"],[data-dict="technologies"],[data-forms]').count(),0);
  await page.locator('#departmentTree summary').filter({hasText:'信息部'}).click();
  await page.locator('[data-department="信息部"][data-link-role="content"]').uncheck();
  await check();
  await click('config');
  await page.getByText('已保存，新调研将使用更新后的配置').waitFor();
  const meta=await (await fetch(origin+'/api/meta')).json();
  assert.equal(meta.categories,undefined);
  assert.equal(meta.dataForms,undefined);
  assert.deepEqual(meta.roleDepartments.content,['市场部']);
  const beforeRole = await (await adminGet('/api/quick/settings')).json();
  const roleIndex = beforeRole.roles.length;
  await click('addRole');
  await page.locator(`[data-key="c.roles.${roleIndex}.label"]`).fill('案例研究员');
  const savedRole = page.waitForResponse(r => r.url().endsWith('/settings') && r.request().method() === 'PUT');
  await click('config');
  assert.equal((await savedRole).status(), 200);
  const created = await (await adminGet('/api/quick/settings')).json();
  assert.equal(created.roles.at(-1).label, '案例研究员');
  assert.ok((await (await fetch(origin + '/api/meta')).json()).roles.some((role) => role.label === '案例研究员'));
  assert.equal(await page.locator('[data-do="library"]').count(),0);
  assert.equal(await page.getByText('内部案例').count(),0);
  await page.goto(origin + '/analysis.html#library');
  await page.reload();
  await page.locator('.op-nav').waitFor();
  await page.waitForURL(/#analysis$/);
  assert.equal(await page.locator('#caseEditor,#caseSearch').count(),0);
  const secondTab = await page.context().newPage();
  await secondTab.goto(origin + '/analysis.html#settings');
  await secondTab.locator('[data-do="logout"]').waitFor({ timeout: 5000 });
  await click('logout');
  await secondTab.locator('.admin-dialog input').waitFor({ timeout: 5000 });
  assert.equal(await secondTab.locator('#app').isVisible(), false);
  await secondTab.close();
  await page.locator('.records-card').waitFor();
  assert.equal((await page.request.get(origin + '/api/quick/settings')).status(), 401);
  await page.locator('a[href*="export?format=xlsx"]').first().click();
  await passwordInput.waitFor();
  assert.deepEqual(errors.splice(0), ['401 ' + origin + '/api/admin/session']);
  await passwordInput.fill(adminPassword);
  const batchExcel = page.waitForEvent('download');
  await passwordInput.press('Enter');
  assert.equal(await (await batchExcel).failure(), null);
  await page.locator('.records-card').waitFor();
  assert.equal(await page.locator('.screen--records .stat-grid .stat').count(),3);
  assert.equal(await page.locator('.screen--records .stat-grid').getByText('预计年工时合计').count(),0);
  assert.equal(await page.locator('.analysis-export .td-sub').count(),0);
  await check();
  await page.goto(origin + '/classic.html#/records');
  await page.locator('.records-card').waitFor();
  await check();
  await page.goto(origin);
  await page.locator('#startSurveyBtn').click();
  await page.locator('[data-bind="profile.employeeNo"]').fill('T010');
  await page.locator('[data-bind="profile.name"]').fill('无模板测试');
  await page.locator('[data-bind="profile.role"]').fill('业务归档专员');
  await chip('usage','每周');
  await page.locator('[data-from="s01"]').click();
  await page.locator('#workSummary').fill('每周输出归档清单，每月核对文件归档完整性');
  await page.locator('[data-action="preview-work-items"]').click();
  await page.locator('.work-item-title').first().waitFor();
  assert.equal(await page.locator('.work-item-title').first().inputValue(),'核对文件归档完整性');
  await page.locator('[data-action="add-work-item"]').click();
  await page.locator('.work-item-title').last().fill('输出归档差异清单');
  await page.locator('.work-item-desc').last().fill('汇总缺失文件并形成差异清单');
  assert.equal(await page.locator('.activity-drafts-card,[data-action="preview-activities"]').count(),0);
  await page.locator('[data-from="s02"]').click();
  await page.locator('[data-step="s03"].is-active').waitFor();
  assert.equal(await page.locator('.act-card').count(),1);
  assert.match(await page.locator('.act-card').first().innerText(),/归档完整性核查/);
  assert.equal(await page.locator('.case-panel').count(),0);
  await page.locator('[data-from="s03"]').click();
  assert.equal(await page.locator('#draftActivitySelect,[data-change="draft-activity"]').count(),0);
  await page.locator('#draftText').fill('人工归档耗时，希望 AI 根据归档记录，自动生成差异清单，由主管复核。');
  await page.locator('[data-action="generate-draft"]').click();
  assert.equal(await page.locator('[data-bind="req.name"]').inputValue(),'归档核查助手');
  assert.equal(await page.locator('[data-bind="req.problem"]').inputValue(),'人工比对耗时');
  assert.equal(await page.locator('[data-bind="req.acceptance"]').inputValue(),'由主管复核');
  assert.equal(await page.locator('[data-bind="req.input"]').inputValue(),'归档记录');
  assert.equal(await page.locator('[data-bind="req.output"]').inputValue(),'生成差异清单');
  assert.ok(await page.getByText('自动关联活动').count());
  const s04Guide=await page.locator('.survey-guide[data-guide-step="s04"]').innerText();
  assert.doesNotMatch(s04Guide,/R01 需求描述示例/);
  assert.match(s04Guide,/写清谁在什么场景做什么/);
  assert.match(s04Guide,/写资料或系统、文件和记录名称/);
  assert.equal(await page.locator('[data-bind="req.hasSop"]').count(),1);
  await page.locator('[data-bind="req.hasSop"]').selectOption('有');
  assert.equal(await page.locator('[data-change="req-form"]').count(),0);
  assert.equal(await page.locator('[data-action="req-phrase"]').count(),0);
  const acceptance=page.locator('[data-bind="req.acceptance"]');
  await acceptance.fill('主管复核并抽查原始记录。'.repeat(60));
  assert.ok(await acceptance.evaluate(t=>t.scrollHeight<=t.clientHeight+1));
  assert.match(await page.locator('[data-bind="req.acceptance"]').inputValue(),/主管复核/);
  await page.locator('[data-from="s04"]').click();
  await page.locator('[data-step="s05"].is-active').waitFor();
  await page.locator('[data-action="set-ai-scenario-use"][data-value="无"]').click();
  await page.locator('[data-from="s05"]').click();
  await page.locator('[data-step="s06"].is-active').waitFor();
  await page.locator('.cand-table').waitFor();
  assert.equal(await page.locator('.cand-table tbody tr').count(),1);
  assert.doesNotMatch(await page.locator('.cand-table').innerText(),/未纳入/);
  assert.equal(await page.locator('.work-summary-item').count(),2);
  const workSummary=await page.locator('.work-summary-list').innerText();
  assert.match(workSummary,/核对文件归档完整性/);
  assert.match(workSummary,/汇总缺失文件并形成差异清单/);
  assert.match(workSummary,/输出归档差异清单/);
  assert.doesNotMatch(workSummary,/每周输出归档清单，每月核对文件归档完整性/);
  await page.locator('.cand-table [data-action="view-activity-detail"]').click();
  const editDetailModal=page.locator('.modal[aria-label="活动填写详情"]');
  await editDetailModal.waitFor();
  assert.match(await editDetailModal.innerText(),/未标记希望改善/);
  await editDetailModal.locator('[data-action="edit-activity-detail"]').click();
  await page.locator('[data-dialog-ok]').click();
  await page.locator('[data-step="s04"].is-active').waitFor();
  assert.match(await page.locator('.sceneTabs').innerText(),/归档完整性核查/);
  assert.equal(await page.locator('[data-key$=".outputs"][data-scene-text="1"]').count(),0);
  await page.locator('[data-key$=".pains"][data-scene-text="1"]').fill('人工核对归档文件耗时，容易遗漏');
  await page.locator('[data-key$=".inputs"][data-scene-text="1"]').fill('归档目录、历史归档记录');
  await page.locator('[data-key$=".actions"][data-scene-text="1"]').fill('核对缺失文件并生成差异清单');
  await page.locator('.step[data-step="s06"]').click();
  await page.locator('[data-step="s06"].is-active').waitFor();
  assert.match(await page.locator('.cand-table tbody tr').innerText(),/希望改善/);
  await page.locator('#submitBtn').click();
  await page.locator('.submit-banner').waitFor();
  await check();
  const submittedUrl = page.url();
  await page.locator('[data-action="reopen-survey"]').click();
  await page.locator('.dialog__foot [data-dialog-close]').click();
  await page.locator('.submit-banner').waitFor();
  await page.locator('.step-bar [data-action="go-records"]').click();
  const surveyId = submittedUrl.split('/').at(-2);
  await page.locator('[data-action="reopen-survey"][data-id="' + surveyId + '"]:visible').click();
  await page.locator('[data-dialog-ok]').click();
  await page.locator('[data-bind="profile.name"]').fill('二次修订');
  await page.locator('.step[data-step="s06"]').click();
  await page.getByRole('button',{name:'重新提交'}).click();
  await page.locator('.submit-banner').waitFor();
  assert.equal(page.url(),submittedUrl);
  assert.match(await page.locator('.summary-card').innerText(),/二次修订/);
  await check();
  await page.goto(origin);
  const beforeTrial=ctx.db.prepare('SELECT count(*) n FROM surveys').get().n;
  await page.locator('#loadSampleBtn').click();
  assert.equal(await page.locator('[data-bind="profile.name"]').inputValue(),'示例顾问');
  await page.goto(page.url().replace('/s01','/s06'));
  await page.locator('[data-step="s06"].is-active').waitFor();
  await page.locator('.cand-table').waitFor();
  assert.equal(await page.locator('.cand-table tbody tr').count(),2);
  assert.match(await page.locator('.summary-card').innerText(),/顾问运维室副主任/);
  await check();
  assert.equal(await page.locator('#submitBtn').count(),0);
  await page.getByText('结束体验',{exact:true}).click();
  await page.locator('#loadSampleBtn').waitFor();
  assert.equal(ctx.db.prepare('SELECT count(*) n FROM surveys').get().n,beforeTrial);
  await page.locator('#loadSampleBtn').click();
  const trialName=page.locator('[data-bind="profile.name"]');
  await trialName.waitFor();
  const demoId=page.url().split('/').at(-2);
  assert.match(demoId,/^demo_/);
  await page.request.delete(origin+'/api/surveys/'+demoId);
  await trialName.fill('过期后试填');
  await page.getByText('退出体验',{exact:true}).click();
  await page.locator('#loadSampleBtn').waitFor();
  assert.equal(ctx.db.prepare('SELECT count(*) n FROM surveys').get().n,beforeTrial);
  console.log('顾问运维室副主任示例载入、汇总及退出隔离检查通过');
  console.log('六阶段、六岗、在用 AI 场景、统一记录、看板、评估、设置及旧地址检查通过');
} finally {
  await Promise.race([
    browser?.close().catch(() => {}),
    new Promise(resolve => setTimeout(resolve, 3000))
  ]);
  await Promise.race([
    new Promise(resolve => {
      server.close(resolve);
      server.closeAllConnections?.();
    }),
    new Promise(resolve => setTimeout(resolve, 3000))
  ]);
  ctx.close();
}
process.exit(0);
