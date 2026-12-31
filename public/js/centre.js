import {esc as e} from './ui.js';
import {matrix,cardButton,assessment} from './analysis-charts.js';

const line=(k,v)=>v?`<p><b>${k}</b>　${e(v)}</p>`:'';
const button=(cmd,label,on=false)=>`<button class="btn btn--${on?'primary-soft':'ghost'}" data-do="${cmd}">${e(label)}</button>`;
const source=v=>`<a href="/#/survey/${encodeURIComponent(v.sid)}/s06" target="_blank" rel="noopener">${e([v.department,v.role,v.activity].filter(Boolean).join(' · '))||'查看来源'} ↗</a>`;
const rank=(a,b)=>Number(b.high)-Number(a.high)||(b.score?.value??-1)-(a.score?.value??-1)||(b.score?.feasibility??-1)-(a.score?.feasibility??-1);
const recommendations=['优先推荐','进一步评估','暂不推荐','相似建议','等待筛选'];
function grade(v){
 if(v.mergedInto)return 3;
 if(!v.screen)return 4;
 const min=Math.min(v.screen.value,v.screen.feasibility);
 return v.priority?0:min>=40?1:2;
}
function mining({ideas,analyzed,total,items,job,available,dimensions},state){
 const choices=['全部','待评审','已采纳','已关联','暂缓','不采纳','已聚合'];
 const kinds=['全部类型','全新机会','已有需求增强','传统自动化','流程改善'];
 const filtered=ideas.map((v,i)=>({...v,i})).filter(v=>(!state.status||v.status===choices[state.status])&&(!state.kind||v.kind===kinds[state.kind])&&(!state.recommend||grade(v)===state.recommend-1&&(state.recommend!==1||v.status==='待评审')));
 const grouped=new Map();
 for(const v of filtered.sort((a,b)=>Number(b.status==='待评审')-Number(a.status==='待评审')||grade(a)-grade(b)||(b.screen?.value||0)-(a.screen?.value||0))){
  const k=v.sid+'/'+v.aid;
  if(!grouped.has(k))grouped.set(k,[]);
  grouped.get(k).push(v);
 }
 const card=v=>{
  const i=v.i;
  const scores=v.score||v.screen;
  const locked=['已采纳','已聚合'].includes(v.status);
  return `<article class="idea" data-entry="${v.id}">
  ${v.status==='待评审'?`<input type="checkbox" data-batch="${i}" aria-label="选择建议 ${i+1}">`:''}
  ${cardButton({id:'item'+i,title:v.title,problem:v.problem||v.reason,category:v.kind,riskLevel:v.riskLevel,value:scores?.value,feasibility:scores?.feasibility})}
  <div class="idea-actions">${locked?(v.status==='已采纳'?'已独立入池':'已合并'):button('adopt:'+i,'独立入池',true)+button('ideaEdit:'+i,'补充需求')+button('ideaMerge:'+i,'合并到已有需求')}</div>
  <dialog class="pool-detail" data-detail="item${i}" data-id="idea-${v.id}" aria-labelledby="idea-title-${i}">
  <header><div><small>${e(v.activity)} · ${recommendations[grade(v)]}</small><h2 id="idea-title-${i}">${e(v.title)}</h2></div>
  <button class="btn btn--ghost" data-pool="close" autofocus>关闭</button></header>
  <div class="demand-body">
  <b>${e(v.status==='已聚合'?'已合并':v.status)} · ${e(v.kind)} · 难度 ${e(v.difficulty)}</b>
  ${assessment(v.score,dimensions,v.screen)}<h3>需求描述</h3>${line('筛选理由',v.screen?.reason)}${line('相似项参考',v.mergedInto)}${line('问题与目标',v.problem)}${line('SOP',v.sop)}${line('风险等级',v.riskLevel||'待评估')}${line('风险说明',v.riskNote)}${line('所需资料',v.input)}${line('交付物',v.output)}${line('实施路径',v.plan)}${line('试点验收',v.acceptance)}${line('风险',v.riskText)}${line('可推广至',v.reuse)}${line('已有需求',v.related)}${line('已关联',v.status==='已聚合'?items.find(t=>t.id===v.linked)?.title:v.linked)}
  <div class="row">${v.cases.map(c=>`<a href="/case.html?id=${Number(c.sid)}" target="_blank" rel="noopener">参考 · ${e(c.t)} ↗</a>`).join('')}</div>
  ${v.status==='已聚合'?'<p>已合并，来源已归档。</p>':`<h3>评审</h3>
  <div class="row"><select aria-label="评审状态"  id="status${i}" data-idea="${v.id}">${choices.slice(1,6).map(n=>`<option ${n===v.status?'selected':''}>${n}</option>`).join('')}</select>
  <select aria-label="关联需求" id="target${i}"><option value="">关联已有需求时选择</option>${items.map(t=>`<option value="${t.id}" ${v.target===t.id?'selected':''}>#${t.index} ${e(t.title)}</option>`).join('')}</select>
  <input id="note${i}" maxlength="500" placeholder="评审意见（选填）" value="${e(v.note||'')}">${button('decide:'+i,'保存评审',true)}</div>`}
  <small data-local></small>${v.history.length?`<details><summary>评审历史 · ${v.history.length}</summary>${v.history.map(d=>line(new Date(d.time).toLocaleString(),[d.status,d.linked,d.note].filter(Boolean).join(' · '))).join('')}</details>`:''}
  </div></dialog></article>`;
 };
 const picker=(key,label,options)=>`<select data-idea-filter="${key}" aria-label="${label}">${options.map((text,i)=>`<option value="${i}" ${state[key]===i?'selected':''}>${text}</option>`).join('')}</select>`;
 return `<section class="card pad idea-tools"><div class="spread"><h3>应用建议 · ${filtered.length} 条</h3><button class="btn btn--primary" data-do="mine" ${total===analyzed?'hidden':''} ${job.running||!available||total===analyzed?'disabled':''}>挖掘剩余 ${total-analyzed} 项活动</button></div>
 <div class="idea-filters">${picker('status','评审状态筛选',['全部状态',...choices.slice(1,-1),'已合并'])}${picker('kind','建议类型',kinds)}${picker('recommend','建议评级',['全部评级',...recommendations])}${button('resetIdeas','重置筛选')}</div>
 <div class="row batch-menu"><b>已勾选</b>${button('batch:0','批量暂缓')+button('batch:1','批量不采纳')}</div></section>
 <div class="pool ideas">${[...grouped.values()].map(list=>`<section class="op-groups">
 <h3><a href="/#/survey/${encodeURIComponent(list[0].sid)}/s06" target="_blank" rel="noopener">${e(list[0].activity)} ↗</a><small>${e(list[0].department)} · ${e(list[0].role)}</small></h3>
 <div class="pool-list">${list.map(card).join('')}</div></section>`).join('')||'<p>当前范围暂无建议。</p>'}</div>`;
}
function evaluation(items,report,job,state){
 const selected=items.filter(v=>(!state.origin||v.origin===state.origin)&&(!state.risk|| (v.riskLevel||'待评估')===state.risk));
 if(state.sort===1)selected.sort((a,b)=>(b.allocated??-1)-(a.allocated??-1));
 if(state.sort===2)selected.sort(rank);
 const picker=(key,label,values)=>`<select data-pick="${key}" aria-label="${label}"><option value="">全部${label}</option>${values.map(x=>`<option ${state[key]===x?'selected':''}>${x}</option>`).join('')}</select>`;
 const view={AI需求池:[report.AI需求池[0],...selected.map(v=>report.AI需求池[v.index])]};
 return `<div class="row pool-tools">${picker('origin','来源',['自主提报','场景改善','AI 挖掘','聚合需求'])}${picker('risk','风险',['高','中','低','待评估'])}
 ${['默认顺序','年节省','双高优先'].map((x,i)=>button('sort:'+i,x,state.sort===i)).join('')}</div>`+matrix(view,job.running);
}
function card(v){
 const review=v.review;
 const details=x=>['title','problem','input','output','acceptance','sop','riskLevel','riskNote'].map(k=>e(x[k])).filter(Boolean).join(' · ');
 return `${review?line('人工评估',review.role+' '+review.name+' · 价值 '+review.value+' · 可行性 '+review.feasibility)+line('评估意见',review.opinion)+line('推进建议',review.plan):''}
 ${v.attached.length?`<details><summary>已合并的需求 · ${v.attached.length}</summary>${v.attached.map(x=>line('来源',details(x))+x.sources.map(s=>`<p>${source(s)}</p>`).join('')).join('')}</details>`:''}
 <div class="row">${button('edit:'+v.index,'补充描述与评估',true)}${button('merge:'+v.index,'合并到已有需求')}</div>`;
}
export function centre(info,report,state,stats,query){
 const {items,ideas,job,available,dimensions}=info;
 for(const v of items)report.AI需求池[v.index].detail={...v,dimensions,html:card(v)};
 const panel=state.panel===2?2:1;
 const overview=panel===2?[['已分析活动',info.analyzed],['待评审',ideas.filter(v=>v.status==='待评审').length],['优先推荐',ideas.filter(v=>v.priority&&v.status==='待评审').length],['已采纳',ideas.filter(v=>v.status==='已采纳').length]]:null;
 const download=(n,label)=>`<a class="btn btn--ghost btn--sm" download href="/api/quick/insights?${e(query)}&format=xlsx&panel=${n}">${label}</a>`;
 const skillText=(info.skills||[]).map(s=>`${s.name} v${s.version}`).join('、');
 return `<div class="centre"><div class="op-nav">${['01　整体需求分析','02　应用机会挖掘'].map((v,i)=>button('panel:'+(i+1),v,panel===i+1)).join('')}</div>${stats(overview||[['有效需求',items.length],['高价值 · 高可行',items.filter(v=>v.high).length],['可直接试点',items.filter(v=>v.gate==='可直接试点').length],['预计净节省 · h/年',info.net??'—']])}
 <p data-progress>${job.running?'DeepSeek 正在分析…':''}</p>
 <div class="spread op-toolbar"><div class="op-actions">${download(panel,'导出本板块')+download('','全部分析 · 4 张表')}</div>
 <details class="op-rules" data-keep="rules"><summary>分析口径与运行记录${job.failed?' · 有任务失败':''}</summary>
 <p><b>已启用 Skill：</b>${e(skillText)}</p>
 <p>${e(info.model)} · ${info.version}　${!available?'未配置 DeepSeek，仅显示缓存':job.total?`最近任务 · ${job.mode==='mine'?'应用机会挖掘':'整体需求分析'} ${job.done}/${job.total} · ${job.tokens} tokens · ${job.running?'处理中':job.error||'失败 '+job.failed+' 项'}`:'暂无运行记录'} ${info.pending&&!job.running&&available?button('filter','重试未完成分析'):''}</p>
 <p>价值满分 100，痛点与紧迫性 25、工时 20、业务影响和质量 20、推广 15，来源按自主提报 20、场景改善 16、采纳挖掘 10、候选 5 计分。合并沿用目标需求的评分。可行性按数据 25、规则 20、技术 20、集成 15、验证 10、SOP 完整或填报“有” 10、部分 5、无或不确定 0。两轴已知基础权重各至少 60 分，未知项按有效权重折算。人工评估后 AI 占 40%，人工占 60%。风险独立判断。</p><p>建议按活动分组。预评两轴均达到 60 分按总分排序，每项活动优先推荐一条，最多十条。相似建议全部展示。仅采纳后进入需求池。</p><p>AI 结论供初筛，风险与权限需人工复核。资料 A 完整、B 基本、C 有限，仅排除空白和同一来源的重复记录。</p></details></div>
 ${panel===1?evaluation(items,report,job,state):mining(info,state)}</div>`;
}
