import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../server/app.js';
import {validate,dictionary} from '../server/services/insight-model.js';
import {analyze} from '../server/services/analysis.js';
import {sheets} from '../server/services/insights.js';
const score={boundary:'未知',boundaryReason:'材料不足',reach:null,overhead:null,scores:Array(13).fill(60),evidence:Array(13).fill('依据'),root:dictionary.roots[0],cap:dictionary.capabilities[0],tech:dictionary.technologies[0],
 cause:'重复',plan:'步骤',reason:'原因',actions:'提取',confidence:'中',gaps:'缺口'};
test('各轴独立核定权重，拒绝越界、残缺及错误聚类',()=>{
 const v=validate('score',{...score,scores:[null,null,...score.scores.slice(2)]},dictionary);
 assert.equal(v.value,null);assert.equal(v.feasibility,60);assert.equal(v.confidence,'低');
 assert.throws(()=>validate('score',{...score,scores:Array(13).fill(110)},dictionary));
 assert.throws(()=>validate('cluster',{groups:[{members:[0,0],title:'组',shared:'通用',difference:'差异',plan:'试点'}]},{items:[{},{}]}));
});
test('隔离评分与挖掘，按内容缓存，采纳和撤回不改调查，八表可追溯',async t=>{
 const calls=[];
 const ctx=createApp({dbPath:':memory:',insightOptions:{key:'mock',request:async(_,options)=>{
  const input=JSON.parse(JSON.parse(options.body).messages[1].content);
  calls.push(input);
  const response=input.candidates?{rows:input.candidates.map(v=>({id:v.id,value:75,feasibility:80,reason:'具备材料'}))}:input.demands?{paragraphs:Array(7).fill('试点核验')}:input.demand?score:input.items?{groups:[{title:'整合',members:input.items.map(v=>v.id),difference:'字段',shared:'校验',plan:'分步'}]}:
  {ideas:[{title:'手册'+input.activity.name,kind:'全新机会',reason:'培训',input:'文档',output:'手册',checks:'核验',plan:'生成',risk:'待确认',reuse:'培训',difficulty:'中',cap:score.cap}]};
  return {ok:true,json:async()=>({choices:[{message:{content:JSON.stringify(response)}}],usage:{total_tokens:15}})};
 }}});
 t.after(()=>ctx.close());
 const service=ctx.service,engine=service.insights;
 const {id}=service.copySurvey(service.sample);
 const initial=service.aggregate(id);
 service.updateSurvey(id,{form:{...initial.form,aiScenarioUse:'无'}});
 service.submit(id);
 const raw=service.aggregate(id),records=[{...raw.form,raw,requirements:raw.requirements.filter(r=>!r.focusCard)}];
 const build=()=>engine.build(records,analyze(records));
 const run=async mode=>{
  engine.run(build,mode);
  while(engine.status().running)await new Promise(r=>setTimeout(r,5));
  assert.equal(engine.status().failed,0);
  return build().info;
 };
 const scored=await run('score');
 assert.equal(scored.items.length,6);assert.ok(scored.items.every(v=>v.high));
 assert.equal(scored.groups.length,1);
 const n=calls.length;await run('score');assert.equal(calls.length,n);
 const mined=await run('mine');
 assert.equal(mined.analyzed,10);assert.equal(mined.ideas.length,10);
 assert.equal(mined.items.length,6);
 assert.ok(!JSON.stringify(calls).includes(raw.profile.employeeNo));
 assert.ok(!JSON.stringify(calls).includes(raw.profile.name));
 assert.equal(mined.summary.length,7);
 assert.match(mined.summary[0],/6 条需求/);
 assert.equal(mined.ideas.filter(v=>v.priority).length,10);
 assert.equal(mined.missing,0);
 const batch=mined.ideas.slice(1,3).map(v=>({id:v.id,status:'暂缓',note:'测试',previous:0}));
 assert.throws(()=>engine.review(mined,[batch[0],{...batch[1],id:'missing'}]));
 assert.equal(build().info.ideas[1].status,'待评审');
 engine.review(mined,batch);
 assert.throws(()=>engine.review(build().info,batch));
 assert.equal(build().info.ideas[2].history.length,1);
 engine.pilot(mined,{id:mined.items[0].id,actual:0,stage:'验证中',note:'试点'});
 assert.equal(build().info.items[0].pilot.actual,0);
 const idea=mined.ideas[0];
 const decide=status=>engine.decide(build().info,{id:idea.id,status,note:'已审'});
 assert.throws(()=>decide('已关联'));
 decide('已采纳');decide('已采纳');
 const result=await run('score');
 assert.equal(result.items.length,7);assert.equal(result.pending,0);
 assert.equal(Object.keys(sheets(result)).length,8);
 assert.equal(build().tabs.AI需求池.length,8);
 decide('暂缓');assert.equal(build().info.items.length,6);
 assert.deepEqual(service.aggregate(id),raw);
});

import {allocate,estimate,decision} from '../server/services/opportunity.js';
test('风险与缺资料分开，生产场景离线验证，禁止项和直接试点独立判断',()=>{
 const safe={risk:'不涉及',production:'否',access:'直接获取',rule:'明确'};
 const direct={boundary:'普通只读',value:60,feasibility:60,confidence:'中'};
 assert.equal(decision({},direct,'A')[0],'信息待补充');
 assert.equal(decision(safe,direct,'A')[0],'可直接试点');
 assert.equal(decision({...safe,production:'是'},direct,'A')[0],'专项风险评估');
 assert.equal(decision({...safe,production:'是'},{...direct,boundary:'脱敏离线'},'A')[0],'建议验证');
 assert.equal(decision(safe,{...direct,boundary:'明确禁止'},'A')[0],'暂不建议实施');
});
test('扣除复核投入，重叠收益保守分摊，缺失工时不计为零',()=>{
 const s={reach:50,overhead:20};
 assert.deepEqual(estimate(null,s),{});
 assert.deepEqual(estimate(100,s,30),{gross:50,net:30});
 const list=[40,20,20].map(net=>({sid:'s',aid:'a',hours:100,net}));
 allocate(list);
 assert.deepEqual(list.map(v=>v.allocated),[20,10,10]);
});
test('相似建议不得循环引用，报告必须覆盖七个章节',()=>{
 const rows=[0,1].map(id=>({id,merge:1-id,value:60,feasibility:65,reason:'同类'}));
 assert.throws(()=>validate('screen',{rows},{refs:[],candidates:[{},{}]}));
 assert.throws(()=>validate('summary',{paragraphs:['只有概览']},{}));
});
