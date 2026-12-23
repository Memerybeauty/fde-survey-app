// Estimate each application independently, then allocate shared activity capacity once.
export function estimate(hours,score,limit){
 if(!(hours>0)||!Number.isFinite(score?.reach)||!Number.isFinite(score?.overhead))return {};
 const gross=hours*score.reach/100;
 const net=Math.min(limit??hours,gross*(1-score.overhead/100));
 return {gross:+gross.toFixed(2),net:+net.toFixed(2)};
}
export function allocate(items){
 const buckets=new Map();
 for(const item of items){
  const key=item.sid+'/'+item.aid;
  if(item.net==null)continue;
  if(!buckets.has(key))buckets.set(key,[]);
  buckets.get(key).push(item);
 }
 for(const list of buckets.values()){
  // Without measured overlap assume the smaller gains are contained in the largest.
  const ceiling=Math.min(list[0].hours,Math.max(...list.map(v=>v.net)));
  const sum=list.reduce((s,v)=>s+v.net,0);
  for(const v of list)v.allocated=sum?Math.floor(ceiling*v.net/sum*100)/100:0;
 }
}
export function decision(context,score,quality){
 const hard=context?.production==='是'||context?.risk==='涉及'||context?.sensitive===true;
 const isolated=score?.boundary==='脱敏离线'&&score?.confidence!=='低';
 const unknown=!context||context.production!=='否'||context.risk!=='不涉及';
 if(score?.boundary==='明确禁止')return ['暂不建议实施',score.boundaryReason];
 if(score?.boundary==='涉敏或写入'||(hard&&!isolated))return ['专项风险评估',score?.boundary==='涉敏或写入'?score.boundaryReason:'原活动涉及敏感数据或生产写入，需核对本应用的权限和数据范围'];
 if(hard&&isolated)return ['建议验证','原活动存在风险，仅限核实脱敏与隔离后验证。'+score.boundaryReason];
 if(unknown||quality==='C'||!score||score.boundary==='未知'||score.value==null||score.feasibility==null)
  return ['信息待补充',unknown?'请核实敏感数据与生产写入情况':score?.gaps||'尚无有效评分'];
 if(score.value>=60&&score.feasibility>=60&&score.confidence!=='低'&&context.access==='直接获取'&&context.rule==='明确'&&['脱敏离线','普通只读'].includes(score.boundary))
  return ['可直接试点',score.boundaryReason];
 return ['建议验证',score.gaps];
}
export const sections=['调研概况','优先试点','共性能力建设','潜在应用','收益依据','数据准备与风险','实施顺序与验证'];
export function strategy(items,ideas,groups,task,clean,samples){
 const demands=items.map(v=>({id:v.index,title:clean(v.title,v.sid),cap:v.score?.cap,goal:v.score?.actions,value:v.score?.value,
  feasibility:v.score?.feasibility,gate:v.gate,hours:v.allocated,gaps:v.score?.gaps}));
 const pending=[...ideas].sort((a,b)=>a.cap.localeCompare(b.cap)||a.id.localeCompare(b.id));
 let missing=0;
 const leaders=[];
 for(let i=0;i<pending.length;i+=20){
  const batch=pending.slice(i,i+20);
  const candidates=batch.map((v,id)=>({id,title:clean(v.title,v.sid),cap:v.cap,activity:clean(v.activity,v.sid),input:clean(v.input,v.sid),output:clean(v.output,v.sid),risk:clean(v.riskText,v.sid),difficulty:v.difficulty}));
  const refs=[...demands.filter(d=>!items[d.id-1].adopted).map(d=>({title:d.title,output:d.goal})),...leaders];
  const result=task('screen',{candidates,refs});
  if(!result){missing=pending.length-i;break}
  for(const row of result){
   const v=batch[row.id];
   v.screen=row;
   if(row.merge!=null)v.mergedInto=batch[row.merge].title;
   else if(row.ref!=null)v.mergedInto=refs[row.ref].title;
   else leaders.push({title:clean(v.title,v.sid),output:clean(v.output,v.sid)});
  }
 }
 const opportunities=pending.filter(v=>v.status==='待评审'&&v.screen&&!v.mergedInto&&Math.min(v.screen.value,v.screen.feasibility)>=40).sort((a,b)=>b.screen.value+b.screen.feasibility-a.screen.value-a.screen.feasibility);
 // Keep one lead per source activity. Other actionable ideas stay visible for review.
 const sources=new Set();
 for(const v of opportunities){
  const key=v.sid+'/'+v.aid;
  if(Math.min(v.screen.value,v.screen.feasibility)<60||sources.has(key)||sources.size>=10)continue;
  sources.add(key);v.priority=true;
 }
 const totals=items.filter(v=>v.allocated!=null);
 const net=totals.length?+totals.reduce((n,v)=>n+v.allocated,0).toFixed(2):null;
 const summary=!missing&&samples&&(items.length||ideas.length)&&items.every(v=>v.score)?task('summary',{samples,net,known:totals.length,demands,
  groups:groups.filter(g=>g.members.length>1),opportunities:opportunities.slice(0,15).map(v=>({title:v.title,reason:v.screen.reason})),
  pilots:items.filter(v=>v.pilot).map(v=>({id:v.index,stage:v.pilot.stage,actual:v.pilot.actual}))}):null;
 if(summary){
  const risk=items.filter(v=>v.gate==='专项风险评估').length;
  const gaps=items.filter(v=>v.gate==='信息待补充').length;
  summary[0]=`本次共 ${samples} 份调研、${items.length} 条需求，其中 ${totals.length} 条可估算工时，${items.filter(v=>v.high).length} 条双高。需专项风险评估 ${risk} 条，待补充信息 ${gaps} 条。另有 ${sources.size} 条建议优先评审。${samples===1?'样本仅覆盖一份调研，不能外推至其他岗位。':''}`;
  for(let i=1;i<sections.length;i++){
   for(const suffix of ['：',':'])if(summary[i].startsWith(sections[i]+suffix))summary[i]=summary[i].slice(sections[i].length+1).trim();
  }
 }
 return {net,missing,summary,sections,known:totals.length};
}
