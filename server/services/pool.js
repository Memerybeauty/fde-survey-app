import {randomUUID} from 'node:crypto';
import {badRequest, conflict} from '../errors.js';
import {digest, infer, normalize} from './insight-model.js';

const fields = ['title','problem','input','output','acceptance','sop','riskLevel','riskNote'];
const required = fields.slice(0,5);
const take = (v,keys) => Object.fromEntries(keys.map(k=>[k,v[k]]));
const sopValues = ['有','有完整 SOP','有部分 SOP','没有','不确定'];
const validText = x => typeof x==='string' && x.length<=4000;
const points = x => Number.isInteger(x) && x>=0 && x<=100;

// Recompute legacy merged cards from their original sources, not historical weights.
function sourceBonus(card){
  if(card.parents?.length)return Math.max(...card.parents.map(sourceBonus));
  if(card.origin==='聚合需求'&&card.sources?.length)return Math.max(...card.sources.map(sourceBonus));
  return card.origin==='自主提报'?15:card.origin==='场景改善'?12:8;
}

export function finalScore(ai,review) {
  if (!ai&&!review) return null;
  return {...ai,aiValue:ai?.value,aiFeasibility:ai?.feasibility,manual:!!review,
    value:review?.value??ai?.value,feasibility:review?.feasibility??ai?.feasibility};
}

export function createPool(db,opts) {
  // One immutable event per revision. Merges consume source IDs without rewriting surveys.
  db.exec(`CREATE TABLE IF NOT EXISTS demand_events(
    seq INTEGER PRIMARY KEY, demand TEXT NOT NULL, payload TEXT NOT NULL
  )`);
  const insert=db.prepare('INSERT INTO demand_events(demand,payload) VALUES(?,?)');
  function project(rows,ideas,byId) {
    const events=new Map(),hidden=new Map();
    for(const {demand,payload,seq} of db.prepare('SELECT * FROM demand_events ORDER BY seq').all()){
      const event={...JSON.parse(payload),seq};
      if(!events.has(demand))events.set(demand,[]);
      events.get(demand).push(event);
      if(event.attached)hidden.set(event.attached.id,demand);
      for(const parent of event.parents||[]) hidden.set(parent.id,demand);
    }
    for(const idea of ideas){
      idea.poolId=digest([idea.sid,idea.id]);
      const history=events.get(idea.poolId)||[];
      const lastEdit=history.findLast(x=>x.data);
      Object.assign(idea,lastEdit?.data);
      idea.review=lastEdit?.review;
      idea.problem=idea.problem??idea.reason;
      idea.acceptance=idea.acceptance??idea.checks;
      idea.sop=idea.sop||'不确定';
      idea.revision=history.at(-1)?.seq||0;
      idea.changes=history;
      if(hidden.has(idea.poolId)){
        idea.status='已聚合';
        idea.linked=hidden.get(idea.poolId);
      }
    }
    for(const [id,list] of events){
      const parents=list[0].parents;
      if(!parents)continue;
      const sources=parents.flatMap(p=>p.sources);
      // Keep every original ID accessible after further rounds of aggregation.
      const lineage=parents.flatMap(p=>[...(p.lineage||[]),{id:p.id,title:p.title,origin:p.origin}]);
      const anchor=sources.find(p=>byId.has(p.sid));
      if(!anchor)continue;
      const row=[anchor.sid,'','聚合需求','','','','','','不确定','聚合需求',sources.flatMap(p=>p.workItems||[]),sources.map(p=>p.activity).filter(Boolean).join('、')];
      Object.assign(row,{poolId:id,parents,sources,lineage});
      rows.push(row);
    }
    for(let i=rows.length-1;i>=1;i--){
      const r=rows[i],id=r.poolId||digest([r[0],r.sourceId||r.recordKey||digest(r.slice(0,8))]);
      if(hidden.has(id)){rows.splice(i,1);continue}
      const origin=r.parents?'聚合需求':r.sourceId?'AI 挖掘':r[9]==='重点场景'?'场景改善':'自主提报';
      const history=events.get(id)||[],latest=history.at(-1);
      // Attaching a source advances the revision without replacing the target's assessment.
      const lastEdit=history.findLast(x=>x.data);
      const data=lastEdit?.data;
      const attached=history.flatMap(x=>x.attached?[x.attached,...x.attached.included]:[]);
      const lineage=[...(r.lineage||[]),...attached.map(p=>take(p,['id','title','origin']))];
      if(data)r.splice(3,6,...required.map(k=>data[k]),data.sop);
      const owner=byId.get(r[0]);
      const sourcePoints=sourceBonus({origin,parents:r.parents});
      const sources=r.sources||[{sid:r[0],activity:r[11],workItems:r[10],name:owner.name,role:owner.role,department:owner.department,origin}];
      r.card={id,origin,sourcePoints,sources,lineage,attached,parents:r.parents,changes:history,revision:latest?.seq||0,
        ...Object.fromEntries(required.map((k,j)=>[k,r[3+j]])),sop:r[8],riskLevel:data?.riskLevel,riskNote:data?.riskNote,review:lastEdit?.review};
    }
  }

  function selected(info,refs){
    if(!Array.isArray(refs)||!refs.length||refs.some(x=>!x||typeof x.id!=='string')||new Set(refs.map(x=>x.id)).size!==refs.length)throw badRequest('请选择不同的需求卡片');
    return refs.map(({id,revision})=>{
      const item=info.items.find(x=>x.id===id);
      const idea=info.ideas.find(x=>x.poolId===id && !['已聚合','已采纳'].includes(x.status));
      const v=item||idea;
      if(!v||v.revision!==revision)throw conflict('需求已变化，请刷新后重试');
      return {id,...take(v,fields),lineage:v.lineage,review:v.review,sourcePoints:v.sourcePoints??8,origin:v.origin||'AI 挖掘',
        sources:v.sources||[take(v,['sid','activity','workItems','name','role','department','origin'])]};
    });
  }
  async function preview(info,refs,clean){
    const parents=selected(info,refs);
    if(parents.length<2||!info.available)throw badRequest('请先选择多条需求并配置模型');
    const input=parents.map(p=>take(p,required));
    const safe=parents.flatMap(p=>p.sources).reduce((value,s)=>clean(value,s),input);
    try {
      return await infer('merge',{demands:safe},opts,{tokens:0});
    } catch {
      throw badRequest('AI 聚合草稿生成失败，请稍后重试或手工编写');
    }
  }
  function save(info,{refs,data,review,attach,restore}){
    const parents=selected(info,refs);
    if(restore===true){
      const [target]=parents;
      if(parents.length!==1||!target.review||review||attach||data)throw badRequest('请选择已人工评分的需求');
      const history=info.items.find(v=>v.id===target.id)?.changes||info.ideas.find(v=>v.poolId===target.id).changes;
      insert.run(target.id,JSON.stringify({time:Date.now(),data:history.findLast(x=>x.data).data,review:null,restore:true}));
      return {id:target.id};
    }
    if(attach===true){
      const [source,target]=parents;
      if(parents.length!==2||!info.items.some(x=>x.id===target.id)||data||review)
        throw badRequest('请选择一条已有需求作为合并目标');
      const item=info.items.find(x=>x.id===source.id);
      const included=(item?.attached||[]).map(({included,...entry})=>entry);
      insert.run(target.id,JSON.stringify({time:Date.now(),attached:{...source,included}}));
      return {id:target.id};
    }
    const merge=parents.length>1;
    if(!data||fields.some(k=>!validText(data[k]))||!data.title.trim()||!sopValues.includes(data.sop)||
       !['','高','中','低'].includes(data.riskLevel)) throw badRequest('请核对需求名称、SOP 与风险字段');
    if(merge && (required.some(k=>!data[k].trim())||parents.some(p=>required.slice(1).every(k=>normalize(p[k]||'')===normalize(data[k])))))
      throw badRequest('请重新描述聚合后的问题、输入、输出和验收标准');
    if(review && (merge||!points(review.value)||!points(review.feasibility)||(review.role!==undefined&&!['专家','领导'].includes(review.role))||
      !validText(review.opinion)||!review.opinion.trim()||['name','plan'].some(k=>review[k]!==undefined&&!validText(review[k]))))
      throw badRequest('请填写两项 0–100 的整数评分和评估意见');
    const id=merge?randomUUID():parents[0].id;
    const time=Date.now();
    const previous=parents[0].review;
    const changed=[...required,'sop'].some(k=>data[k]!==parents[0][k]);
    const event={time,data:take(data,fields),review:review?{...take(review,['value','feasibility','name','role','opinion','plan']),time}:changed?null:previous};
    if(merge)event.parents=parents;
    else event.before=take(parents[0],fields);
    insert.run(id,JSON.stringify(event));
    return {id};
  }
  return {project,save,preview};
}
