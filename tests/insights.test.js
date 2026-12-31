import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import { validate, skills } from '../server/services/insight-model.js';
import { analyze } from '../server/services/analysis.js';
import { sheets } from '../server/services/insights.js';

const score = {
  level:0,caseId:null,valueReason:"业务改善",feasibilityReason:"规则明确",
  boundary: '普通只读',
  boundaryReason: '资料可脱敏读取',
  reach: 50,
  overhead: 20,
  scores: Array(11).fill(4),
  evidence: Array(11).fill('依据'),
  plan: '先人工复核再试点',
  reason: '需求和工时明确',
  actions: '提取并汇总',
  confidence: '中',
  gaps: '补齐验收样本'
};

function validSurvey(service) {
  const { id } = service.createSurvey({
    integrated: true,
    role: 'AI产品经理',
    profile: {
      employeeNo: 'EMP-INS-001',
      name: '隐私姓名',
      department: '信息中心-AI研究室',
      role: 'AI产品经理',
      summary: '汇总AI开发进度并形成跟踪清单'
    }
  });
  service.updateSurvey(id, {
    profile: {
      employeeNo: 'EMP-INS-001',
      name: '隐私姓名',
      department: '信息中心-AI研究室',
      role: 'AI产品经理',
      summary: '汇总AI开发进度并形成跟踪清单'
    },
    duties: [{ id: 'wi_ins', name: '汇总AI开发进度', desc: '收集进度并形成清单', deliverable: '' }]
  });
  service.addActivity(id, {
    name: '汇总AI开发进度',
    description: '收集各项目进度，整理延期问题并形成跟踪清单',
    deliverable: 'AI开发进度跟踪清单',
    monthlyCount: 10,
    minutes: 30,
    included: true
  });
  const current = service.aggregate(id);
  const form = current.form;
  form.workItems = [{ id: 'wi_ins', title: '汇总AI开发进度', description: '收集进度并形成清单', sourceQuote: '汇总AI开发进度' }];
  form.usage = '偶尔';
  form.aiScenarioUse = '无';
  const activity = form.activities[0];
  Object.assign(activity, {
    focus: true,
    pains: ['人工收集进度耗时且容易遗漏延期问题'],
    inputs: ['项目周报、任务看板、会议纪要'],
    actions: ['提取进展、延期和待办并汇总'],
    outputs: ['项目进度跟踪清单和风险摘要'],
    sopStatus: '不确定',
    response: '自动生成'
  });
  service.updateSurvey(id, { form });
  return service.submit(id);
}

test('两个分析 Skill 已注册，评分校验不依赖旧字典', () => {
  assert.deepEqual(skills.map((skill) => skill.id), ['overall-demand-analysis', 'opportunity-mining']);
  const input={cases:[],demand:{sourcePoints:4}};
  const value=validate('score',score,input);
  assert.equal(value.value,64);
  assert.equal(value.feasibility,68);
  assert.equal(value.confidence,'中');
  assert.throws(()=>validate('score',{...score,scores:Array(11).fill(6)},input));
  assert.throws(()=>validate('score',{...score,level:3,caseId:99},input));
});

test('V3 评分、机会挖掘、采纳和试点不回写调查', async (t) => {
  const calls = [];
  const ctx = createApp({
    dbPath: ':memory:',
    insightOptions: {
      key: 'mock',
      request: async (_, options) => {
        const input = JSON.parse(JSON.parse(options.body).messages[1].content);
        calls.push(input);
        const response = input.candidates
          ? { rows: input.candidates.map((v) => ({ id: v.id, value: 80, feasibility: 75, merge: null, ref: null, reason: '资料充分' })) }
          : input.demands
            ? { paragraphs: Array(7).fill('基于当前 V3 调研生成试点建议') }
            : input.demand
              ? score
              : input.items
                ? { groups: [{ title: '进度汇总能力', members: input.items.map((v) => v.id), difference: '数据源不同', shared: '提取汇总', plan: '先试点' }] }
                : { ideas: [{ title: '开发进度助手', kind: '全新机会', theme: '进度汇总自动化', related: null, reason: '人工汇总重复', input: '项目进度记录', output: '进度清单', plan: '先试运行', checks: '人工抽查', risk: '需核验数据权限', reuse: '项目管理岗位', difficulty: '中' }] };
        return { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify(response) } }], usage: { total_tokens: 12 } }) };
      }
    }
  });
  t.after(() => ctx.close());
  const service = ctx.service;
  const raw = validSurvey(service);
  const engine = service.insights;
  const records = [{ ...raw.form, raw, requirements: raw.requirements.filter((requirement) => !requirement.focusCard) }];
  const build = () => engine.build(records, analyze(records));
  const run = async (mode) => {
    engine.run(build, mode);
    while (engine.status().running) await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(engine.status().failed, 0, JSON.stringify(engine.status()));
    return build().info;
  };

  const scored = await run('score');
  assert.equal(scored.items.length, 1);
  assert.equal(scored.items[0].hours, 60);
  assert.equal(scored.items[0].high,true);
  assert.equal(scored.items[0].gate,'可直接试点');
  assert.ok(calls[0].cases.length);
  assert.doesNotMatch(JSON.stringify(calls[0]),/"(hours|limit|annualHours|monthlyCount|minutes)":/);
  const activity=records[0].activities[0];
  const before={...activity};
  Object.assign(activity,{annualHours:8760,minutes:500,monthlyCount:300});
  assert.equal(build().info.pending,0);
  assert.deepEqual(build().info.items[0].score,scored.items[0].score);
  Object.assign(activity,before);
  assert.equal(scored.groups.length, 0, '单项不触发聚类');
  const callsAfterScore = calls.length;
  await run('score');
  assert.equal(calls.length, callsAfterScore, '相同内容复用缓存');

  const mined = await run('mine');
  assert.equal(mined.analyzed, 1);
  assert.equal(mined.ideas.length, 1);
  assert.equal(mined.ideas[0].theme, '进度汇总自动化');
  assert.ok(!mined.summary,'挖掘不自动生成综合报告');
  const strategy = await run('strategy');
  assert.equal(strategy.summary.length, 7);
  assert.match(strategy.summary[0], /1 份调研/);
  assert.ok(!JSON.stringify(calls).includes(raw.profile.employeeNo));
  assert.ok(!JSON.stringify(calls).includes(raw.profile.name));

  const idea = mined.ideas[0];
  assert.throws(() => engine.decide(build().info, { id: idea.id, status: '已关联', note: '' }));
  engine.decide(build().info, { id: idea.id, status: '已采纳', note: '纳入试点' });
  const afterAdopt = await run('score');
  assert.equal(afterAdopt.items.length, 2);
  assert.equal(Object.keys(sheets(afterAdopt)).length, 4);
  assert.equal(build().tabs.AI需求池.length, 3);

  engine.pilot(afterAdopt, { id: afterAdopt.items[0].id, actual: 0, stage: '验证中', note: '试点' });
  assert.equal(build().info.items[0].pilot.actual, 0);
  engine.decide(build().info, { id: idea.id, status: '暂缓', note: '稍后评估' });
  assert.equal(build().info.items.length, 1);
  assert.deepEqual(service.aggregate(raw.id).requirements.filter((r) => !r.focusCard).length, 0);
});

import { allocate, estimate, decision } from '../server/services/opportunity.js';

test('V3 AI 建议分层：禁止项、专项风险、缺资料和可直接试点', () => {
  const direct = { boundary: '普通只读', value: 60, feasibility: 60, confidence: '中' };
  assert.equal(decision(direct, 'A')[0], '可直接试点');
  assert.equal(decision({ ...direct, boundary: '明确禁止' }, 'A')[0], '暂不建议实施');
  assert.equal(decision({ ...direct, boundary: '涉敏或写入' }, 'A')[0], '专项风险评估');
  assert.equal(decision({ ...direct, boundary: '未知' }, 'A')[0], '信息待补充');
  assert.equal(decision(null, 'A')[0], '信息待补充');
  assert.equal(decision(direct, 'C')[0], '信息待补充');
});

test('扣除复核投入，重叠收益保守分摊，缺失工时不计为零', () => {
  const s = { reach: 50, overhead: 20 };
  assert.deepEqual(estimate(null, s), {});
  assert.deepEqual(estimate(100, s, 30), { gross: 50, net: 30 });
  const list = [40, 20, 20].map((net) => ({ sid: 's', aid: 'a', hours: 100, net }));
  allocate(list);
  assert.deepEqual(list.map((v) => v.allocated), [20, 10, 10]);
});

test('相似建议不得循环引用，报告必须覆盖七个章节', () => {
  const rows = [0, 1].map((id) => ({ id, merge: 1 - id, value: 60, feasibility: 65, reason: '同类' }));
  assert.throws(() => validate('screen', { rows }, { refs: [], candidates: [{}, {}] }));
  assert.throws(() => validate('summary', { paragraphs: ['只有概览'] }, {}));
});

const refCase={sid:1,t:'进度核对',input:'输入',output:'输出',solution:'方案',effect:'上线后实测'};
const evaluate=(sourcePoints,hasSop='不确定',level=4,c=refCase,points=4)=>validate('score',{
  ...score,caseId:level?1:null,level,scores:Array(11).fill(points)
},{cases:[c],demand:{sourcePoints,hasSop}});

test('FDE 五级权重、来源梯度和 SOP 加分在总分计算后取整',()=>{
  assert.deepEqual([15,12,8,4].map(n=>evaluate(n).value),[83,80,76,72]);
  assert.deepEqual(['有完整 SOP','有部分 SOP','没有','不确定'].map(x=>evaluate(15,x).feasibility),[81,79,76,76]);
  for(const n of [1,2,3,4,5]){
    const result=evaluate(15,'有',4,refCase,n);
    assert.equal(result.value,17*n+15);
    assert.equal(result.feasibility,19*n+5);
  }
  for(const n of [0,1.5,6,'3'])assert.throws(()=>evaluate(15,'有',4,refCase,n));
});

test('缺少案例不封顶，案例只影响两项，使用建议不能当成实际效果',()=>{
  const none=evaluate(15,'有',0,refCase,5);
  assert.equal(none.value,90);
  assert.equal(none.feasibility,90);
  assert.deepEqual(none.missing,['外部成功案例','外部案例匹配度']);
  assert.equal(none.scores[5],5);
  assert.equal(evaluate(15,'有',4,{...refCase,official:true}).scores[4],null);
  const brief=evaluate(15,'有',4,{sid:1},5);
  assert.equal(brief.level,2);
  assert.equal(brief.scores[10],3);
  assert.equal(brief.scores[4],null);
  assert.equal(brief.value,90);
  assert.equal(brief.feasibility,96);
  const missing=evaluate(15,'有',0,refCase,null);
  assert.equal(missing.value,15);
  assert.equal(missing.confidence,'低');
});

test('人工评估、候选独立入池、嵌套聚合均保留来源和原始记录',async t=>{
  const ctx=createApp({dbPath:':memory:',insightOptions:{key:'mock',request:async(_,opts)=>{
    const input=JSON.parse(JSON.parse(opts.body).messages[1].content);
    const content=input.demand?score:input.activity?{ideas:[{title:'跟踪任务',kind:'全新机会',theme:'进度',related:null,reason:'重复核对',input:'表单',output:'提醒',checks:'人工核验',plan:'按编号',risk:'权限',reuse:'跨组',difficulty:'低'}]}:
      input.candidates?{rows:input.candidates.map(({id})=>({id,value:75,feasibility:75,reason:'已有输入'}))}:{paragraphs:Array(7).fill('摘要')};
    return {ok:true,json:async()=>({choices:[{message:{content:JSON.stringify(content)}}]})};
  }}});
  t.after(()=>ctx.close());
  const raw=validSurvey(ctx.service),engine=ctx.service.insights;
  const records=[{...raw.form,raw,requirements:[]}];
  const build=()=>engine.build(records,analyze(records));
  const get=()=>build().info;
  async function run(mode){
    engine.run(build,mode);
    while(engine.status().running)await new Promise(r=>setTimeout(r,5));
    assert.equal(engine.status().failed,0);
  }
  await run('mine');
  const {items:[item],ideas:[idea]}=get();
  assert.equal(get().items.length,1);
  assert.equal(idea.score.sourcePoints,4);
  const ref=v=>({id:v.id,revision:v.revision});
  const data={title:'进度分析',problem:'采集进度',input:'周报',output:'延期提醒',acceptance:'人工抽查',sop:'有',riskLevel:'高',riskNote:'核对权限'};
  const review={role:'专家',name:'测试',value:95,feasibility:85,opinion:'可验证',plan:'试点'};
  engine.save(get(),{refs:[ref(item)],data,review});
  assert.throws(()=>engine.save(get(),{refs:[ref(item)],data}),/变化/);
  await run('score');
  const updated=get().items[0];
  assert.equal(updated.score.value,95);
  assert.equal(updated.score.feasibility,85);
  assert.equal(updated.gate,'专项风险评估');
  assert.equal(updated.score.aiValue,72);
  engine.save(get(),{refs:[ref(updated)],restore:true});
  assert.equal(get().items[0].score.value,updated.score.aiValue);
  assert.equal(get().items[0].score.feasibility,updated.score.aiFeasibility);
  assert.throws(()=>engine.save(get(),{refs:[ref(updated)],restore:true}),/变化/);
  const ideaRef={id:idea.poolId,revision:idea.revision};
  engine.save(get(),{refs:[ideaRef],data:{...data,title:idea.title},review:{...review,value:0,feasibility:100}});
  assert.equal(get().ideas[0].score.value,0);
  assert.equal(get().ideas[0].score.feasibility,100);
  engine.review(get(),[{id:idea.id,status:'已采纳',note:''}]);
  const both=get().items;
  assert.equal(both.length,2);
  assert.equal(both[1].sourcePoints,8);
  assert.throws(()=>engine.save(get(),{refs:both.map(ref),data}),/重新描述/);
  const result=engine.save(get(),{refs:both.map(ref),data:{...data,title:'聚合进度',problem:'核对任务后汇报延期原因',riskLevel:'中'}});
  const merged=get().items;
  assert.equal(merged.length,1);
  assert.equal(merged[0].id,result.id);
  assert.equal(merged[0].parents.length,2);
  assert.equal(merged[0].sourcePoints,12);
  assert.equal(get().ideas[0].status,'已聚合');
  assert.equal(build().tabs.AI需求池.length,2);
  records[0].requirements=[{id:'extra',name:'归档核对',problem:'检查归档',input:'记录',output:'清单',acceptance:'复核'}];
  const next=get().items;
  assert.equal(next.length,2);
  engine.save(get(),{refs:next.map(ref),data:{...data,title:'进度汇报和归档',problem:'从进度核对到归档复查'}});
  assert.equal(get().items.length,1);
  assert.equal(get().items[0].lineage.length,4);
  assert.deepEqual(ctx.service.aggregate(raw.id).requirements,raw.requirements);
});

test('合并到已有需求保留目标，连续合并可追溯并拒绝重复提交',t=>{
  const ctx=createApp({dbPath:':memory:'});
  t.after(()=>ctx.close());
  const raw=validSurvey(ctx.service),engine=ctx.service.insights;
  const records=[{...raw.form,raw,requirements:['核对','归档'].map((name,i)=>({
    id:'extra'+i,name,problem:name+'耗时',input:'记录',output:'清单',acceptance:'复核'
  }))}];
  const get=()=>engine.build(records,analyze(records)).info;
  const ref=({id,revision})=>({id,revision});
  const [a,b,c]=get().items;
  const first={attach:true,refs:[ref(a),ref(b)]};
  assert.throws(()=>engine.save(get(),{attach:true,refs:[ref(a),ref(a)]}),/不同/);
  assert.equal(engine.save(get(),first).id,b.id);
  assert.throws(()=>engine.save(get(),first),/变化/);
  assert.throws(()=>engine.save(get(),{attach:true,refs:[ref(b),ref(c)]}),/变化/);
  const combined=get().items.find(x=>x.id===b.id);
  assert.equal(combined.attached[0].title,a.title);
  engine.save(get(),{attach:true,refs:[ref(combined),ref(c)]});
  const {items}=get();
  assert.equal(items.length,1);
  assert.equal(items[0].id,c.id);
  assert.equal(items[0].title,c.title);
  assert.deepEqual(items[0].attached.map(x=>x.id),[b.id,a.id]);
  assert.deepEqual(ctx.service.aggregate(raw.id).requirements,raw.requirements);
});
