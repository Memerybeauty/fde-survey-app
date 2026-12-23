import {allocate,estimate,decision,strategy} from './opportunity.js';
import {active,confirmedHours,savingRange} from '../../public/js/model.js';
import {dictionary,digest,version,model,dimensions,prompts,infer,normalize} from './insight-model.js';
import {badRequest} from '../errors.js';

const pick=(obj,keys)=>Object.fromEntries(keys.split(' ').map(k=>[k,obj?.[k]]));
const grade=n=>['D','C','B','A'][Math.min(3,n)];
const useful=v=>typeof v==='string'&&!!normalize(v)&&! /^(未命名|暂无$|待填$|无$)/.test(v.trim());
const clean=(data,s)=>JSON.parse(JSON.stringify(data,(_,v)=>{
 if(typeof v!=='string')return v;
 for(const id of [s.employeeNo,s.name])if(id)v=v.replaceAll(String(id),'[匿名]');
 return v.replace(/sk-[\w-]+|[\w.+-]+@[\w.-]+|\d{7,}[Xx]?/g,'[已隐藏]').slice(0,900);
}));
export function createInsights(service){
 const {db,insightOptions:opts={}}=service;
 db.exec(`CREATE TABLE IF NOT EXISTS ai_results(hash TEXT PRIMARY KEY, kind TEXT, payload TEXT, stamp INTEGER);
 CREATE TABLE IF NOT EXISTS ai_decisions(id TEXT PRIMARY KEY,survey TEXT REFERENCES surveys(id) ON DELETE CASCADE,activity TEXT,payload TEXT);
 CREATE TABLE IF NOT EXISTS ai_review_log(seq INTEGER PRIMARY KEY,survey TEXT REFERENCES surveys(id) ON DELETE CASCADE,idea TEXT,payload TEXT);
 CREATE TABLE IF NOT EXISTS ai_pilots(id TEXT PRIMARY KEY,survey TEXT REFERENCES surveys(id) ON DELETE CASCADE,payload TEXT);
 CREATE TABLE IF NOT EXISTS ai_runs(id INTEGER PRIMARY KEY,payload TEXT);`);
 const last=db.prepare('SELECT payload FROM ai_runs ORDER BY id DESC LIMIT 1').get();
 let job=last?JSON.parse(last.payload):{};
 if(job.running)job={...job,running:false,error:'上次任务中断，请重试'};
 const available=!!(opts.key??process.env.DEEPSEEK_API_KEY);
 const read=db.prepare('SELECT payload FROM ai_results WHERE hash=?');
 function build(records,tabs,reviews={}){
  const settings=service.settings(),dict=Object.fromEntries(Object.keys(dictionary).map(k=>[k,settings[k]]));
  const work=new Map(), byId=new Map(records.map(s=>[s.id,s])), acts=new Map(),ideas=[],groups=[],items=[];
  const history=new Map(),pilots=new Map();
  for(const row of db.prepare('SELECT * FROM ai_review_log ORDER BY seq DESC').all()){
   if(!history.has(row.idea))history.set(row.idea,[]);
   history.get(row.idea).push(JSON.parse(row.payload));
  }
  for(const row of db.prepare('SELECT * FROM ai_pilots').all())pilots.set(row.id,JSON.parse(row.payload));
  const decisions=new Map(db.prepare('SELECT payload FROM ai_decisions').all().map(r=>{const d=JSON.parse(r.payload);return [d.id,d]}));
  function task(kind,input){
   const hash=digest([kind==='mine'?'2026.12-v2':version,model,prompts[kind],input]);
   const cached=read.get(hash);
   if(!cached)work.set(hash,{kind,input});
   return cached?JSON.parse(cached.payload):null;
  }
  for(const s of records)for(const a of active(s)){
   if(!useful(a.name))continue;
   const raw=s.raw?.activities?.find(v=>v.id===a.id);
   const hours=confirmedHours(a,s.config);
   const duty=s.duties.find(d=>d.id===a.duty);
   const context=clean({role:s.role,positioning:s.positioning,duty:pick(duty,'name title desc deliverable'),
    ...pick(a,'name category impact description materials deliverable systems steps inputs actions outputs pains level access rule risk production goal benefit'),
    ...pick(raw,'hasSop standardProcess dataForm sensitive'),hours,
    productionDetailsProvided:a.production==='是'&&!!(a.productionSystem&&(a.productionFields||a.productionApi)),review:pick(reviews[s.id+'/'+a.id],'api tech cost')},s);
   const risk=a.production!=='否'||a.risk!=='不涉及'||raw?.sensitive===true;
   const quality=grade(1+Number(useful(a.description))+Number(useful(a.materials)&&useful(a.deliverable)));
   acts.set(s.id+'/'+a.id,{context,raw,s,a,meta:{sid:s.id,aid:a.id,role:s.role,department:s.department,activity:a.name,
    quality,risk,hours,saving:savingRange(hours,a.benefit)}});
  }
  const pool=tabs.AI需求池;
  const existing=new Map();
  const duplicates=new Set();
  for(let i=1;i<pool.length;i++){
   const r=pool[i];
   const sig=digest([r[0],r[1],...r.slice(3,8).map(x=>normalize(x||''))]);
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
   const {meta,s,raw}=entry;
   if(seen.has(d.id))return;
   seen.add(d.id);
   const cases=raw?service.matcher.forActivity(raw,s.role,2).map(c=>pick(c,'sid t')):[];
   ideas.push({...meta,...d,cases,history:history.get(d.id)||[]});
   if(d.status==='已采纳'&&!pool.slice(1).some(r=>r[0]===meta.sid&&r[1]===meta.aid&&normalize(r[3]||'')===normalize(d.title))){
    const r=[meta.sid,meta.aid,'AI 建议已采纳',d.title,d.reason,d.input,d.output,d.checks,d.cap,'','',''];
    r.sourceId=d.id;
    pool.push(r);
   }
  }
  for(const entry of acts.values()){
   const {s,a,context}=entry;
   const refs=existing.get(s.id)||[];
   const found=task('mine',{capabilities:dict.capabilities,activity:context,existing:refs});
   if(found)analyzed++;
   for(const v of found||[]){
    const id=digest([s.id,a.id,normalize(v.title)]);
    include(decisions.get(id)||{...pick(v,'title kind cap reason input output plan checks risk reuse difficulty'),riskText:v.risk,
     risk:entry.meta.risk,related:refs[v.related]?.name,id,status:'待评审'},entry);
   }
  }
  for(const d of decisions.values()){
   const entry=acts.get(d.sid+'/'+d.aid);
   if(entry)include(d,entry);
  }
  pool[0].push('AI价值','AI可行性','置信度','AI依据');
  for(let i=1;i<pool.length;i++){
   const r=pool[i],s=byId.get(r[0]),entry=acts.get(r[0]+'/'+r[1]);
   const sig=digest(r.slice(0,8));
   const demand=clean({name:r[3],problem:r[4],input:r[5],output:r[6],acceptance:r[7],form:r[8]},s);
   const score=task('score',{...dict,role:clean(s.role||'',s),activity:entry?.context,limit:entry?.meta.saving[1],demand});
   const high=score?.value>=60&&score?.feasibility>=60;
   const filled=r.slice(3,8).filter(useful).length;
   const quality=grade(filled===5&&entry?3:filled>=3?2:1);
   const [gate,gateReason]=decision(entry?.context,score,quality);
   const id=digest([s.id,r.sourceId||sig]);
   const benefit=estimate(entry?.meta.hours,score,entry?.meta.saving[1]);
   items.push({...entry?.meta,sid:s.id,aid:r[1],department:s.department,role:s.role,person:digest(s.employeeNo||s.id),
    id,adopted:r[2]==='AI 建议已采纳',...benefit,pilot:pilots.get(id),quality,gate,gateReason,risk:gate==='专项风险评估'||gate==='暂不建议实施',high,title:r[3]||r[4],score,index:i});
   r.push(score?.value,score?.feasibility,score?.confidence,score?.reason);
  }
  for(const cap of dict.capabilities){
   const set=items.filter(v=>v.score?.cap===cap).sort((a,b)=>a.id.localeCompare(b.id));
   for(let j=0;j<set.length;j+=30){
    const batch=set.slice(j,j+30);
    if(batch.length<2)continue;
    const result=task('cluster',{cap,items:batch.map((v,id)=>({id,...pick(v.score,'root actions tech cause'),...clean({name:v.title,input:pool[v.index][5],output:pool[v.index][6]},byId.get(v.sid))}))});
    for(const g of result||[])groups.push({...g,cap,members:g.members.map(n=>batch[n].index)});
   }
  }
  tabs.指标口径.push(['AI 应用机会分析','DeepSeek 依据需求和活动资料初评。各轴已知权重至少 60% 才归一到百分制，双轴均达到 60 分为双高。与专业评估规则分别计算。'],
    ['资料等级','需求五项齐全并关联有效活动为 A，至少三项为 B，其余有效需求为 C。无有效内容及同一活动完全重复的需求排除。'],
    ['AI 建议','人工采纳才计入 AI 需求池。原始调研概览、个人填写数、原始 JSON 记录不回写建议。']);
  allocate(items);
  const strategyInfo=strategy(items,ideas,groups,task,(v,sid)=>clean(v||'',byId.get(sid)),records.length);
  const pending=Array.from(work.values()).filter(v=>['score','cluster'].includes(v.kind)).length;
  return {tabs,work,info:{...strategyInfo,available,dimensions,version,model,job,items,ideas,groups,pending,analyzed,total:acts.size,samples:records.length}};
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
  job={mode,running:true,total:tasks.length,done:0,failed:0,tokens:0,model,version,start:Date.now()};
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
     }catch{job.failed++}
     job.done++;save();
    }
   }
   await processTasks(tasks);
   if(mode==='strategy'||mode==='mine'){
    // Each pass can discover new cross-batch matches. Run only the next uncached batch.
    while(!job.failed){
     const pending=[...rebuild().work].filter(([k,v])=>['screen','summary'].includes(v.kind)&&!attempted.has(k));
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
  if(!v||!['已采纳','已关联','暂缓','不采纳','待评审'].includes(status)||typeof note!=='string'||note.length>500)throw badRequest('请核对评审信息');
  const link=items.find(x=>x.id===target&&x.id!==digest([v.sid,id]));
  if(status==='已关联'&&!link)throw badRequest('请选择已有需求');
  const d={...pick(v,'id sid aid title kind cap reason input output plan checks riskText reuse difficulty related'),status,note,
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
 return {build,run,decide,review,pilot,status:()=>job};
}

export function sheets({items,groups,ideas,job,dimensions,version,model},panel){
 const rows=items.map(v=>[v.index,v.sid,v.activity,v.title,v.score?.value,v.score?.feasibility,v.gate,v.quality,v.score?.confidence,
  v.score?.reason,v.score?.plan,v.score?.gaps,model,version,v.gateReason,v.hours,v.gross,v.net,v.allocated,v.pilot?.stage,v.pilot?.actual,v.pilot?.note,...dimensions.flatMap((_,i)=>[v.score?.scores[i],v.score?.evidence[i]])]);
 const header=['序号','调研','业务活动','需求','价值','可行性','建议','资料等级','置信度','依据','试点计划','缺口','模型','版本','风险依据','核定个人年工时','预计替代','单项净节省','去重分摊','试点进度','实际年节省','试点记录',...dimensions.flatMap(([k])=>[k,'依据·'+k])];
 const caps=[...new Set(items.map(v=>v.score?.cap).filter(Boolean))];
 const out={
  需求评估:[header,...rows],双高试点候选:[header,...rows.filter((_,i)=>items[i].high)],
  根因分类:[['序号','名称','根因','能力','技术','动作','依据','补充分类'],...items.map(v=>[v.index,v.title,v.score?.root,v.score?.cap,v.score?.tech,v.score?.actions,v.score?.cause,v.score?.extra])],
  能力覆盖:[['能力','需求','岗位','人数','双高','已核定个人年工时'],...caps.map(c=>{
   const list=items.filter(v=>v.score?.cap===c);
   return [c,list.length,new Set(list.map(v=>v.role)).size,new Set(list.map(v=>v.person)).size,list.filter(v=>v.high).length,
    [...new Map(list.map(v=>[v.sid+'/'+v.aid,v.hours])).values()].reduce((n,h)=>n+(h||0),0)];
  })],
  共性聚类:[['能力','主题','需求序号','共用步骤','差异'],...groups.map(g=>[g.cap,g.title,g.members,g.shared,g.difference])],
  机会挖掘:[['编号','调研','岗位','业务活动','建议','类型','能力','依据','资料','成果','实施','验证','风险','难度','推广','已有需求','价值预评','可行预评','合并至','筛选理由','优先评审'],...ideas.map(v=>[v.id,v.sid,v.role,v.activity,v.title,v.kind,v.cap,v.reason,v.input,v.output,v.plan,v.checks,v.riskText,v.difficulty,v.reuse,v.related,v.screen?.value,v.screen?.feasibility,v.mergedInto,v.screen?.reason,v.priority?'是':''])],
  评审记录:[['编号','建议','状态','关联','意见','时间'],...ideas.flatMap(v=>(v.history.length?v.history:[v]).map(d=>[v.id,v.title,d.status,d.linked,d.note,d.time?new Date(d.time).toISOString():'']))],
  共建计划:[['主题','需求序号','建设步骤'],...groups.map(g=>[g.title,g.members,g.plan])]
 };
 return Object.fromEntries(Object.entries(out).filter((_,i)=>!panel||[1,1,2,2,2,3,3,2][i]===Number(panel)));
}
