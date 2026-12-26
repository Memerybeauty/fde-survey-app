import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../server/app.js';
import {
  breakdown,
  confirmActivities,
  preview,
  previewActivities,
  previewWorkItems,
  saveWorkItems
} from '../server/services/breakdown.js';

function setup(t) {
  const ctx=createApp({dbPath:':memory:'});
  t.after(()=>ctx.close());
  return ctx.service;
}
test('官方案例支持离线阅读，内部编辑优先',t=>{
  const service=setup(t);
  const c=service.matcher.bySid(405);
  assert.equal(new URL(c.src).hostname,'www.workbuddy.cn');
  assert.ok(c.solution && c.input && c.output);
  service.editCase(405,{solution:'自定义步骤'});
  assert.equal(service.matcher.bySid(405).solution,'自定义步骤');
});
test('内容岗位按职责分组，重新分配及参与信息在复制后保留',t=>{
  const service=setup(t);
  const {id}=service.createSurvey({});
  service.applyPreset(id,'content');
  const old=service.aggregate(id).form;
  old.activities.forEach(a=>a.duty='d0');
  service.updateSurvey(id,{form:old});
  const s=service.aggregate(id);
  assert.equal(new Set(s.form.activities.map(a=>a.duty)).size,6);
  const a=s.form.activities[0];
  service.updateActivity(id,a.id,{participant:'编辑',participantDepartment:'市场部'});
  a.duty=s.duties[3].id;
  a.dutyExplicit=true;
  service.updateSurvey(id,{form:s.form});
  const copy=service.duplicateSurvey(id);
  assert.equal(copy.activities[0].participantDepartment,'市场部');
  assert.equal(copy.activities[0].participant,'编辑');
  assert.equal(copy.form.activities[0].duty,a.duty);
});
test('模型拆解只发送岗位信息，去重、预览校验、部分应用和降级',async t=>{
  const service=setup(t);
  const {id}=service.createSurvey({employeeNo:'private-id',name:'private-name',role:'编辑'});
  let calls=0;
  const request=async(url,opts)=>{
    calls++;
    assert.doesNotMatch(opts.body,/private-/);
    const rows=['查证出处','查证出处','编辑文章'].map(task=>({duty:'内容审核',task,output:task==='查证出处'?'出处核验清单':'修订稿'}));
    return {ok:true,json:async()=>({choices:[{message:{content:JSON.stringify({rows})}}]})};
  };
  const a=await preview(service,id,'mock',request);
  assert.equal(a.rows.length,2);
  const next=breakdown(service,id,[a.rows[0].key],a.previewId);
  assert.equal(next.activities.length,1);
  assert.equal(next.activities[0].name,'查证出处');
  assert.equal(calls,1);
  assert.throws(()=>breakdown(service,id,[a.rows[0].key],a.previewId),/过期/);
  const b=await preview(service,id,'mock',request);
  service.updateSurvey(id,{positioning:'新的定位'});
  assert.throws(()=>breakdown(service,id,[b.rows[0].key],b.previewId),/过期/);
  const fallback=await preview(service,id,'mock',async()=>({ok:false}));
  assert.match(fallback.notice,/本地/);
});

test('新流程先从日常工作拆工作事项，再根据确认事项生成业务活动，不使用模板或案例', async (t) => {
  const service = setup(t);
  const { id } = service.createSurvey({ integrated: true, role: 'AI产品经理', profile: { summary: '' } });
  service.applyPreset(id, 'consult_oa');
  assert.ok(service.aggregate(id).activities.length > 0);
  const text = '每天核对开发任务进度，收集延期原因并记录问题；每周汇总进度偏差，形成跟踪清单交给项目负责人复核。';
  const workRequest = async (_, opts) => {
    const payload = JSON.parse(JSON.parse(opts.body).messages[1].content);
    assert.equal(payload.日常工作与具体事项, text);
    assert.deepEqual(Object.keys(payload).sort(), ['岗位', '日常工作与具体事项'].sort());
    assert.ok(!opts.body.includes('岗位预设'));
    return { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify({
      items: [
        { title: '核对开发任务进度', description: '对照计划核查当前阶段和完成状态', sourceQuote: '每天核对开发任务进度' },
        { title: '记录问题与延期原因', description: '收集延期原因并登记待处理问题', sourceQuote: '收集延期原因并记录问题' }
      ]
    }) } }] }) };
  };
  const work = await previewWorkItems(service, id, text, { key: 'mock', request: workRequest });
  assert.equal(work.items.length, 2);
  assert.ok(work.items.every((item) => item.id.startsWith('wi_')));
  const repeated = await previewWorkItems(service, id, text, { key: 'mock', request: workRequest }, work.items);
  assert.equal(repeated.added, 0);
  assert.equal(repeated.merged, 2);
  assert.deepEqual(repeated.items.map((item) => item.id), work.items.map((item) => item.id));
  await assert.rejects(previewWorkItems(service, id, text, { key: '', request: workRequest }), { status: 503 });

  const saved = saveWorkItems(service, id, work.items);
  assert.equal(saved.form.workItems.length, 2);
  assert.equal(saved.activities.length, 0, '旧模板活动不会进入新业务矩阵');
  assert.equal(saved.positioning, '');
  assert.deepEqual(saved.duties.map((item) => item.name), ['核对开发任务进度', '记录问题与延期原因']);

  const activityRequest = async (_, opts) => {
    const payload = JSON.parse(JSON.parse(opts.body).messages[1].content);
    assert.equal(payload.工作事项.length, 2);
    return { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify({
      activities: [{
        name: '开发进度与问题跟踪',
        description: '汇总任务进度、问题与延期原因，形成跟踪清单',
        deliverable: '进度与问题跟踪清单',
        sourceWorkItemIds: work.items.map((item) => item.id)
      }]
    }) } }] }) };
  };
  const preview = await previewActivities(service, id, { key: 'mock', request: activityRequest });
  assert.equal(preview.activities.length, 1);
  assert.equal(preview.activities[0].sourceWorkItemIds.length, 2);
  await assert.rejects(previewActivities(service, id, { key: '', request: activityRequest }), { status: 503 });

  const generated = confirmActivities(service, id, {
    selected: [preview.activities[0].key],
    previewId: preview.previewId
  });
  assert.equal(generated.activities.length, 1);
  assert.equal(generated.activities[0].name, '开发进度与问题跟踪');
  assert.equal(generated.form.activities[0].workItemIds.length, 2);
  assert.equal(generated.form.activities[0].aiGenerated, true);
  assert.deepEqual(generated.form.activities[0].workItemIds, work.items.map((item) => item.id));
  assert.ok(generated.form.generatedActivitySignature);
  const changed = saveWorkItems(service, id, [
    { ...work.items[0], title: '核对每周开发任务进度' },
    work.items[1]
  ]);
  assert.equal(changed.activities.length, 0, '工作事项变化后旧 AI 生成活动失效');
});

import {qualityActivities} from '../public/js/activity-quality.js';
import {issues} from '../public/js/model.js';
test('质量筛选排除无动作碎片，同名优先保留更完整的活动',()=>{
  const a={name:'核对订单',description:'逐笔比对订单和付款记录'};
  const b={...a,deliverable:'差异清单'};
  assert.deepEqual(qualityActivities([a,b,...['知识库','业务价值','数据准备度','可追溯'].map(name=>({name,description:name}))]),[b]);
});
test('生产写入必须有系统及字段表或接口之一',t=>{
  const service=setup(t);
  const s=service.createSurvey({});
  service.applyPreset(s.id,'content');
  const f=service.aggregate(s.id).form;
  const a=f.activities[0];
  Object.assign(a,{included:true,focus:true,production:'是'});
  const invalid=()=>issues(f)[3].some(m=>m.includes('生产系统名称'));
  assert.ok(invalid());
  a.productionSystem='ERP';
  assert.ok(invalid());
  a.productionFields='订单表 状态';
  assert.ok(!invalid());
  a.productionFields=' ';
  a.productionApi='状态同步接口';
  assert.ok(!invalid());
  a.productionSystem='';
  assert.ok(invalid());
  a.production='否';
  assert.ok(!invalid());
});
test('重点场景填写核心字段后，数据与执行条件可作为试点评估选填',t=>{
  const service=setup(t);
  const s=service.createSurvey({});
  service.applyPreset(s.id,'content');
  const f=service.aggregate(s.id).form;
  const a=f.activities[0];
  Object.assign(a,{
    included:true,focus:true,pains:['重复劳动'],inputs:['文档'],actions:['整理文档'],outputs:['数据报表'],level:undefined,goal:undefined,
    steps:[],access:undefined,rule:undefined,risk:undefined,production:undefined,benefit:undefined,sensitiveTypes:[],response:'自动生成'
  });
  assert.deepEqual(issues(f)[3],[]);
  a.production='是';
  assert.ok(issues(f)[3].some(m=>m.includes('生产系统名称')));
});
test('同职责渠道重复合并，名词碎片过滤，保留独立事项',async t=>{
  const service=setup(t);
  const {id}=service.createSurvey({});
  const rows=['推动 AI 能力在电商营销场景落地','推动 AI 能力在终端营销场景落地','数据准备度','核对渠道清单'].map(task=>({task,duty:'跨部门协同',description:'核对渠道需求并跟进营销应用上线',output:'/'}));
  const p=await preview(service,id,'mock',async()=>({ok:true,json:async()=>({choices:[{message:{content:JSON.stringify({rows})}}]})}));
  assert.equal(p.rows.length,2);
  assert.match(p.rows[0].task.name,/电商、终端/);
  const saved=breakdown(service,id,p.rows.map(r=>r.key),p.previewId);
  assert.equal(saved.duties.length,1);
  assert.equal(saved.activities.length,2);
});

test('拆解预览先过滤和归并，采纳后全部满足矩阵质量条件，重复拆解不再推荐',async t=>{
  const service=setup(t);
  const {id}=service.createSurvey({integrated:true,role:'业务分析师'});
  const rows=[
    {task:'业务价值',description:'分析需求价值并进行评估',output:'评分表'},
    {task:'核对事项',description:'核对事项',output:'/'},
    {task:'每周编写业务周报',materials:'销售清单'},
    {task:'汇总电商渠道销量编写业务周报',description:'汇总电商渠道销量',output:'业务周报'},
    {task:'汇总线下渠道销量制作业务周报',description:'汇总线下渠道销量',output:'业务周报'},
    {task:'撰写业务周报',description:'汇总各渠道销量并标记异常波动',output:'业务周报',systems:'报表系统'},
    {task:'审核业务周报',description:'检查周报中的统计口径和异常说明',output:'审核意见'}
  ].map(r=>({...r,duty:'运营分析'}));
  const request=async()=>({ok:true,json:async()=>({choices:[{message:{content:JSON.stringify({rows})}}]})});
  const p=await preview(service,id,'mock',request);
  assert.equal(p.rows.length,2);
  assert.equal(p.rows[0].task.materials,'销售清单');
  assert.match(p.rows[0].task.description,/电商/);
  assert.match(p.rows[0].task.description,/线下/);
  assert.equal(p.rows[0].task.systems,'报表系统');
  const saved=breakdown(service,id,p.rows.map(r=>r.key),p.previewId);
  assert.equal(qualityActivities(saved.activities).length,2);
  assert.equal(saved.activities[0].dataUsed,'销售清单');
  assert.equal((await preview(service,id,'mock',request)).rows.length,0);
});

import {savingRange} from '../public/js/model.js';
test('低质量草稿不参与盘点、批量纳入及重点统计，补充完整后恢复',t=>{
  const service=setup(t);
  const {id}=service.createSurvey({integrated:true});
  service.applyPreset(id,'consult_oa');
  const before=service.aggregate(id);
  const next=service.addActivity(id,{name:'数据准备度',included:true});
  const bad=next.activities.at(-1);
  assert.equal(bad.included,false);
  assert.equal(next.metrics.includedCount,before.metrics.includedCount);
  assert.equal(next.metrics.totalActivities,before.metrics.totalActivities);
  assert.equal(service.bulkInclude(id,true).activities.at(-1).included,false);
  const updated=service.updateActivity(id,bad.id,{name:'核查资料完整性',deliverable:'缺失资料清单'});
  assert.equal(updated.activities.at(-1).included,true);
  assert.equal(updated.metrics.includedCount,before.metrics.totalActivities+1);
  assert.deepEqual(savingRange(120,'10%～30%'),[12,36]);
  assert.deepEqual(savingRange(120,'无法判断'),[null,null]);
});
