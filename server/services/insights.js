import {createPool,finalScore} from './pool.js';
import {allocate,estimate,decision,strategy} from './opportunity.js';
import {digest,version,model,dimensions,prompts,infer,normalize,skills} from './insight-model.js';
import {badRequest} from '../errors.js';

const pick=(obj,keys)=>Object.fromEntries(keys.split(' ').map(k=>[k,obj?.[k]]));
const grade=n=>['D','C','B','A'][Math.min(3,n)];
const useful=v=>typeof v==='string'&&!!normalize(v)&&! /^(未命名|暂无$|待填$|无$)/.test(v.trim());
const clean=(data,s)=>JSON.parse(JSON.stringify(data,(_,v)=>{
 if(typeof v!=='string')return v;
 for(const id of [s.employeeNo,s.name])if(id)v=v.replaceAll(String(id),'[匿名]');
 return v.replace(/sk-[\w-]+|[\w.+-]+@[\w.-]+|\d{7,}[Xx]?/g,'[已隐藏]').slice(0,900);
}));
const withoutTime=obj=>JSON.parse(JSON.stringify(obj,(_,v)=>typeof v==='string'?
      v.replace(/(?:每[年月周天日次]|[年月周日]均?)?\s*\d+(?:[.．]\d+)?\s*(?:分钟|小时|工时|人天|天|次|hours?\b|h\b)(?:\s*[/／][年月周日次])?/gi,''):v));
export function createInsights(service){
 const {db,insightOptions:opts={}}=service;
 db.exec(`CREATE TABLE IF NOT EXISTS ai_results(hash TEXT PRIMARY KEY, kind TEXT, payload TEXT, stamp INTEGER);
 CREATE TABLE IF NOT EXISTS ai_decisions(id TEXT PRIMARY KEY,survey TEXT REFERENCES surveys(id) ON DELETE CASCADE,activity TEXT,payload TEXT);
 CREATE TABLE IF NOT EXISTS ai_review_log(seq INTEGER PRIMARY KEY,survey TEXT REFERENCES surveys(id) ON DELETE CASCADE,idea TEXT,payload TEXT);
 CREATE TABLE IF NOT EXISTS ai_pilots(id TEXT PRIMARY KEY,survey TEXT REFERENCES surveys(id) ON DELETE CASCADE,payload TEXT);
 CREATE TABLE IF NOT EXISTS ai_runs(id INTEGER PRIMARY KEY,payload TEXT);`);
 const cards=createPool(db,opts);
 const last=db.prepare('SELECT payload FROM ai_runs ORDER BY id DESC LIMIT 1').get();
 let job=last?JSON.parse(last.payload):{};
 if(job.running)job={...job,running:false,error:'上次任务中断，请重试'};
 const available=!!(opts.key??process.env.DEEPSEEK_API_KEY);
 const read=db.prepare('SELECT payload FROM ai_results WHERE hash=?');
  function build(records,tabs){
  const work=new Map(), byId=new Map(records.map(s=>[s.id,s])), acts=new Map(),ideas=[],groups=[],items=[];
  const history=new Map(),pilots=new Map();
  for(const row of db.prepare('SELECT * FROM ai_review_log ORDER BY seq DESC').all()){
   if(!history.has(row.idea))history.set(row.idea,[]);
   history.get(row.idea).push(JSON.parse(row.payload));
  }
  for(const row of db.prepare('SELECT * FROM ai_pilots').all())pilots.set(row.id,JSON.parse(row.payload));
  const decisions=new Map(db.prepare('SELECT payload FROM ai_decisions').all().map(r=>{const d=JSON.parse(r.payload);return [d.id,d]}));
  function task(kind,input){
   const hash=digest([['mine','screen'].includes(kind)?'2026.12-v6-pool':version,model,prompts[kind],input]);
   const cached=read.get(hash);
   if(!cached)work.set(hash,{kind,input});
   return cached?JSON.parse(cached.payload):null;
  }
  for(const s of records)for(const a of (s.activities||[]).filter(a=>a.included)){
   if(!useful(a.name))continue;
   const hours=a.hoursFilled?Number(a.annualHours)||0:null;
   const workItems=(s.workItems||[]).filter(item=>(a.workItemIds||[]).includes(item.id)||a.duty===item.id)
    .map(item=>({title:item.title,operation:item.description}));
   const context=clean({profile:pick(s,'summary usage aiTools models aiScenarioUse'),adopted:(s.aiScenarios||[]).map(v=>pick(v,'name content status hasSop isAgent isSkill embeddedInSystem hardwareSoftware')),role:s.role,department:s.department,workItems,
    activity:{...pick(a,'name description deliverable monthlyCount minutes annualHours'),hours},
    focus:a.focus?pick(a,'sopStatus pains inputs actions outputs'):null,hours},s);
   const quality=grade(1+Number(useful(a.description))+Number(useful(a.inputs?.join('；'))&&useful((a.actions?.join('；')||a.deliverable))));
   acts.set(s.id+'/'+a.id,{context,raw:s.raw,s,a,meta:{sid:s.id,aid:a.id,role:s.role,department:s.department,activity:a.name,
    workItems:workItems.map(item=>item.title),quality,hours,saving:[null,hours]}});
  }
  const pool=tabs.AI需求池;
  const existing=new Map();
  const duplicates=new Set();
  for(let i=1;i<pool.length;i++){
   const r=pool[i];
   const sig=digest([r[0],r.recordKey,r[1],...r.slice(3,8).map(x=>normalize(x||''))]);
   if(duplicates.has(sig)||!r.slice(3,8).some(useful)){pool.splice(i--,1);continue}
   duplicates.add(sig);
  }
  for(const r of pool.slice(1)){
   const list=existing.get(r[0])||[];
   list.push(clean({name:r[3],problem:r[4],output:r[6]},byId.get(r[0])));
   existing.set(r[0],list);
  }
  let analyzed=0;
  const seen=new Set();
  function include(d,entry){
   const {meta,s}=entry;
   if(seen.has(d.id))return;
   seen.add(d.id);
   ideas.push({...meta,...d,name:s.name,history:history.get(d.id)||[]});
   if(d.status==='已采纳'){
    const r=[meta.sid,meta.aid,'AI 建议已采纳',d.title,d.reason,d.input,d.output,d.checks,'不确定','AI 建议',meta.workItems,meta.activity];
    r.sourceId=d.id;
    pool.push(r);
   }
  }
  for(const entry of acts.values()){
   const {s,a,context}=entry;
   const refs=existing.get(s.id)||[];
   const found=task('mine',{activity:context,existing:refs});
   if(found)analyzed++;
   for(const v of found||[]){
    const id=digest([s.id,a.id,normalize(v.title)]);
    include(decisions.get(id)||{...pick(v,'title kind theme reason input output plan checks reuse difficulty'),riskText:v.risk,
     risk:entry.meta.risk,related:refs[v.related]?.name,id,status:'待评审'},entry);
   }
  }
  for(const d of decisions.values()){
   const entry=acts.get(d.sid+'/'+d.aid);
   if(entry)include(d,entry);
  }
  cards.project(pool,ideas,byId);
  pool[0].push('综合价值','综合可行性','置信度','AI依据','需求编号','来源标签','风险等级','风险说明','AI价值','AI可行性','评估人','评估角色','人工价值','人工可行性','评估意见','推进建议','评估时间','聚合来源','来源分','SOP分');
  const scoreFor=(card,s,entry)=>{
    const demand=clean({...pick(card,'title problem input output acceptance sourcePoints origin'),name:card.title,hasSop:card.sop,actions:entry?.a.actions},s);
    // Only task content enters case retrieval and scoring, never workload statistics.
    const context=card.parents?{sources:card.sources.map(x=>clean(pick(x,'activity workItems role department'),x))}:
      clean(pick(entry?.a,'name description deliverable'),s);
    const safe=withoutTime((card.sources||[]).reduce((value,source)=>clean(value,source),demand));
    const activity=withoutTime(context);
    const query=[safe.title,safe.problem,safe.input,safe.output,activity.name].filter(Boolean).join(' ');
    const cases=service.matcher.search(query,s.role,6).filter(c=>/^https?:/.test(c.src)).map(c=>
      clean(pick({...c,official:service.matcher.bySid(c.sid)?.official},'sid t pain input output solution effect official'),s));
    const score=task('score',{role:card.parents?'跨来源聚合':clean(s.role||'',s),activity,demand:safe,cases});
    if(score?.caseId)score.caseUrl=service.matcher.bySid(score.caseId)?.src;
    return score;
  };
  for(const idea of ideas){
    if(idea.status==='已聚合'||idea.status==='已采纳')continue;
    idea.score=finalScore(scoreFor({...idea,sourcePoints:4,origin:'AI 挖掘'},byId.get(idea.sid),acts.get(idea.sid+'/'+idea.aid)),idea.review);
  }
  for(let i=1;i<pool.length;i++){
   const r=pool[i],s=byId.get(r[0]),entry=acts.get(r[0]+'/'+r[1]);
   const {id,review}=r.card;
   const score=finalScore(scoreFor(r.card,s,entry),review);
   const high=score?.value>=60&&score?.feasibility>=60;
   const filled=r.slice(3,8).filter(useful).length;
   const quality=grade(filled===5&&entry?3:filled>=3?2:1);
   let [gate,gateReason]=decision(score,quality);
   const riskLevel=r.card.riskLevel||(['涉敏或写入','明确禁止'].includes(score?.boundary)?'高':score?.boundary==='未知'?'中':score?'低':'');
   if(riskLevel==='高' && gate!=='暂不建议实施'){gate='专项风险评估';gateReason=r.card.riskNote||'高风险需求须专项审核'}
   const legacyId=digest([s.id,r.sourceId||digest(r.slice(0,8))]);
   const benefit=estimate(entry?.meta.hours,score,entry?.meta.saving[1]);
   items.push({...entry?.meta,sid:s.id,aid:r[1],department:s.department,role:s.role,person:digest(s.employeeNo||s.id),
     ...r.card,riskLevel,name:s.name,activity:r[11],workItems:r[10],adopted:r[2]==='AI 建议已采纳',...benefit,pilot:pilots.get(id)||pilots.get(legacyId),quality,gate,gateReason,risk:gate==='专项风险评估'||gate==='暂不建议实施',high,title:r[3]||r[4],score,index:i});
   r.push(score?.value,score?.feasibility,score?.confidence,score?.reason,id,r.card.origin,riskLevel,r.card.riskNote,score?.aiValue,score?.aiFeasibility,review?.name,review?.role,review?.value,review?.feasibility,review?.opinion,review?.plan,review?new Date(review.time).toISOString():'',r.card.lineage.map(v=>v.id).join('、'),r.card.sourcePoints,score?.sopPoints);
  }
  tabs.指标口径.push(['AI 应用机会分析','FDE 五级评价按权重的 20% 至 100% 计分，缺少依据不加分。外部案例每轴最多 10 分，不限制总分。工时不计分，人工评分直接覆盖 AI 评分，双轴均达到 60 分为双高。'],
    ['资料等级','需求五项齐全并关联有效活动为 A，至少三项为 B，其余有效需求为 C。仅排除空白和同一来源的重复记录。'],
    ['AI 建议','人工采纳才计入 AI 需求池。原始调研概览、个人填写数、原始 JSON 记录不回写建议。']);
  allocate(items);
  for(const v of ideas) {
    const card=items.find(x=>x.id===v.poolId);
    if(card){v.score=card.score;v.review=card.review;}
    v.riskLevel ||= ['涉敏或写入','明确禁止'].includes(v.score?.boundary)?'高':v.score?.boundary==='未知'?'中':v.score?'低':'';
  }
  const strategyInfo=strategy(items,ideas,groups,task,(v,sid)=>clean(v||'',byId.get(sid)),records.length);
  const pending=Array.from(work.values()).filter(v=>v.kind==='score').length;
  return {tabs,work,info:{...strategyInfo,available,dimensions,skills,version,model,job,items,ideas,groups,pending,analyzed,total:acts.size,samples:records.length}};
 }
 function run(rebuild,mode){
  if(job.running||!available)return job;
  const collect=()=>[...rebuild().work].filter(([,v])=>mode==='mine'?v.kind==='mine':mode==='strategy'?v.kind==='screen':['score','cluster'].includes(v.kind));
  const tasks=collect();
  if(mode==='strategy'&&!tasks.length)tasks.push(...[...rebuild().work].filter(([,v])=>v.kind==='summary'));
  // Cluster once after all pending scores are available.
  if(mode==='score'&&tasks.some(([,v])=>v.kind==='score')){
   for(let i=tasks.length-1;i>=0;i--)if(tasks[i][1].kind==='cluster')tasks.splice(i,1);
  }
  if(!tasks.length)return job;
  const id=db.prepare("INSERT INTO ai_runs(payload) VALUES('{}')").run().lastInsertRowid;
  job={mode,running:true,total:tasks.length,done:0,failed:0,tokens:0,model,version,start:Date.now(),kinds:tasks.map(([,v])=>v.kind)};
  const save=()=>db.prepare('UPDATE ai_runs SET payload=? WHERE id=?').run(JSON.stringify(job),id);
  save();
  (async()=>{
   const attempted=new Set();
   async function processTasks(queue){
    for(const [hash,{kind,input}] of queue){
     attempted.add(hash);
     try{
      const result=await infer(kind,input,opts,job);
      db.prepare('INSERT OR REPLACE INTO ai_results VALUES(?,?,?,?)').run(hash,kind,JSON.stringify(result),Date.now());
     }catch(err){job.failed++;job.error=err?.message||String(err)}
     job.done++;save();
    }
   }
   await processTasks(tasks);
   if(mode==='strategy'||mode==='mine'){
    // Each pass can discover new cross-batch matches. Run only the next uncached batch.
    const followUp=mode==='mine'?['score','screen']:['score','screen','summary'];
    while(!job.failed){
     const pending=[...rebuild().work].filter(([k,v])=>followUp.includes(v.kind)&&!attempted.has(k));
     if(!pending.length)break;
     job.total+=pending.length;
     await processTasks(pending);
    }
   }
   if(mode==='score'){
    const rest=collect().filter(([k,v])=>v.kind==='cluster'&&!attempted.has(k));
    job.total+=rest.length;
    await processTasks(rest);
   }
  })().catch(()=>job.error='任务中断').finally(()=>{job.running=false;job.end=Date.now();save()});
  return job;
 }
 function decide({ideas,items},{id,status,target,note}){
  const v=ideas.find(x=>x.id===id);
  if(!v||v.status==='已聚合'||!['已采纳','已关联','暂缓','不采纳','待评审'].includes(status)||typeof note!=='string'||note.length>500)throw badRequest('请核对评审信息');
  const link=items.find(x=>x.id===target&&x.id!==digest([v.sid,id]));
  if(status==='已关联'&&!link)throw badRequest('请选择已有需求');
  const d={...pick(v,'id sid aid title kind theme reason input output plan checks riskText reuse difficulty related'),status,note,
   target:status==='已关联'?link.id:null,linked:status==='已关联'?link.title:null,time:Date.now()};
  const log=db.prepare('INSERT INTO ai_review_log(survey,idea,payload) VALUES(?,?,?)');
  if(v.time&&!v.history.length)log.run(v.sid,id,JSON.stringify(pick(v,'status time note linked')));
  log.run(v.sid,id,JSON.stringify(pick(d,'status time note linked')));
  db.prepare('INSERT OR REPLACE INTO ai_decisions VALUES(?,?,?,?)').run(id,v.sid,v.aid,JSON.stringify(d));
 }
 function review(info,changes){
  if(!Array.isArray(changes)||!changes.length||new Set(changes.map(c=>c.id)).size!==changes.length)throw badRequest('评审选择无效');
  db.exec('BEGIN IMMEDIATE');
  try{
   for(const c of changes){
    const idea=info.ideas.find(v=>v.id===c.id);
    if(!idea||c.previous!==undefined&&(idea.time||0)!==c.previous)throw badRequest('评审已变化，请刷新核对');
    if(c.status==='已采纳'&&idea.mergedInto&&idea.status!=='已采纳'&&!c.confirmDuplicate)throw badRequest('建议已有相似项，请先确认是否独立采纳');
    if(changes.length>1&&(!['不采纳','暂缓'].includes(c.status)||idea.status!=='待评审'))throw badRequest('仅支持批量处理待评审建议');
    decide(info,c);
   }
   db.exec('COMMIT');
  }catch(err){db.exec('ROLLBACK');throw err}
 }
 function pilot({items},{id,stage,actual,note}){
  const v=items.find(x=>x.id===id);
  if(!v||!['待启动','验证中','已完成','已暂停'].includes(stage)||typeof note!=='string'||note.length>500||
    actual!==null&&(!Number.isFinite(actual)||actual<0||v.hours!=null&&actual>v.hours))throw badRequest('请核对试点阶段和实际年节省工时');
  db.prepare('INSERT OR REPLACE INTO ai_pilots VALUES(?,?,?)').run(id,v.sid,JSON.stringify({stage,actual,note,time:Date.now()}));
 }
 return {build,run,decide,review,pilot,status:()=>job,save:cards.save,preview:(info,refs)=>cards.preview(info,refs,clean)};
}

export function sheets({items,ideas,dimensions,version,model},panel){
 const rows=items.map(v=>[v.index,v.sid,v.activity,v.title,v.score?.value,v.score?.feasibility,v.gate,v.quality,v.score?.confidence,
  v.score?.reason,v.score?.plan,v.score?.gaps,model,version,v.gateReason,v.hours,v.gross,v.net,v.allocated,v.pilot?.stage,v.pilot?.actual,v.pilot?.note,v.origin,v.problem,v.input,v.output,v.acceptance,v.sop,v.sourcePoints,v.score?.sopPoints,v.riskLevel,v.riskNote,v.score?.aiValue,v.score?.aiFeasibility,v.review?.name,v.review?.role,v.review?.value,v.review?.feasibility,v.review?.opinion,v.review?.plan,v.review?new Date(v.review.time).toISOString():'',v.id,v.lineage?.map(p=>p.title).join('、'),v.score?.match,v.score?.caseTitle,v.score?.caseUrl,v.score?.missing?.join("、"),v.score?.valueReason,v.score?.feasibilityReason,...dimensions.flatMap((_,i)=>[v.score?.scores[i],v.score?.evidence[i]])]);
 const header=['序号','调研','业务活动','需求','价值','可行性','建议','资料等级','置信度','依据','试点计划','缺口','模型','版本','风险依据','预计年工时','预计替代','单项净节省','去重分摊','试点进度','实际年节省','试点记录','来源','问题','输入','输出','验收','SOP','来源分','SOP加分','风险等级','风险说明','AI价值','AI可行性','评估人','评估身份','人工价值','人工可行性','评估意见','推进建议','评估时间','需求编号','聚合来源','匹配等级','外部案例','案例链接','缺少依据的维度','价值说明','可行性说明',...dimensions.flatMap(([k,w])=>[k+'（1–5级，权重'+w+'）','依据·'+k])];
 const out={
  需求评估:[header,...rows],双高试点候选:[header,...rows.filter((_,i)=>items[i].high)],
  机会挖掘:[['编号','调研','岗位','业务活动','建议','类型','主题','依据','资料','成果','实施','验证','风险','难度','推广','已有需求','价值预评','可行预评','相似项建议','筛选理由','优先评审','需求问题','验收','SOP','风险等级','状态','候选价值','候选可行性','匹配等级','外部案例','案例链接','AI价值','AI可行性','评估意见','置信度','缺少依据的维度','价值说明','可行性说明'],...ideas.map(v=>[v.id,v.sid,v.role,v.activity,v.title,v.kind,v.theme,v.reason,v.input,v.output,v.plan,v.checks,v.riskText,v.difficulty,v.reuse,v.related,v.screen?.value,v.screen?.feasibility,v.mergedInto,v.screen?.reason,v.priority?'是':'',v.problem,v.acceptance,v.sop,v.riskLevel,v.status,v.score?.value,v.score?.feasibility,v.score?.match,v.score?.caseTitle,v.score?.caseUrl,v.score?.aiValue,v.score?.aiFeasibility,v.review?.opinion,v.score?.confidence,v.score?.missing?.join("、"),v.score?.valueReason,v.score?.feasibilityReason])],
  评审记录:[['编号','建议','状态','关联','意见','时间'],...ideas.flatMap(v=>(v.history.length?v.history:[v]).map(d=>[v.id,v.title,d.status,d.linked,d.note,d.time?new Date(d.time).toISOString():'']))]
 };
 return Object.fromEntries(Object.entries(out).filter((_,i)=>!panel||[1,1,2,2][i]===Number(panel)));
}
