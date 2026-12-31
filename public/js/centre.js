import {esc as e} from './ui.js';
import {matrix} from './analysis-charts.js';

const line=(k,v)=>v?`<p><b>${k}</b>　${e(v)}</p>`:'';
const button=(cmd,label,on=false)=>`<button class="btn btn--${on?'primary-soft':'ghost'}" data-do="${cmd}">${e(label)}</button>`;
const source=v=>`<a href="/#/survey/${encodeURIComponent(v.sid)}/s06" target="_blank" rel="noopener">${e([v.department,v.role,v.activity].filter(Boolean).join(' · '))||'查看来源'} ↗</a>`;
const rank=(a,b)=>Number(b.high)-Number(a.high)||(b.score?.value??-1)-(a.score?.value??-1)||(b.score?.feasibility??-1)-(a.score?.feasibility??-1);
export function evidence(v,dims){
 const s=v.score;
 return `<p>核定个人工时 ${v.hours??'—'} h / 年 · 可替代 ${v.gross??'—'} h · 单项净节省 ${v.net??'—'} h · 分摊 ${v.allocated??'—'} h</p><b>${e(v.gate)} · 资料 ${v.quality}</b>`+line('风险判断',v.gateReason)+
 (s?line('实施建议',s.plan)+line('待验证',s.gaps)+line('标准动作',s.actions)+
 `<details><summary>分项依据 · 有效权重 ${s.coverage.join('% / ')}%</summary>${dims.map(([k,w],i)=>line(k+' '+w+' 分 · '+(s.scores[i]??'未知'),s.evidence[i])).join('')}</details>`:'');
}
const gates=['可直接试点','建议验证','信息待补充','专项风险评估','暂不建议实施'];
const status=(label,good=false,level=gates.indexOf(label))=>`<span class="signal" data-level="${good?0:level}">${e(label)}</span>`;
const meters=(s,net,preview=false)=>`<span class="measures">${['value','feasibility'].map((k,i)=>`<span>${preview?(i?'可行预评':'价值预评'):(i?'可行性':'业务价值')} <b>${s?.[k]??'—'}</b><i style="--part:${s?.[k]??0}%"></i></span>`).join('')}${net===undefined?'':`<span>预计年节省<b>${net==null?'待核定':net+' h'}</b></span>`}</span>`;
const recommendations=['优先推荐','进一步评估','暂不推荐','相似建议','等待筛选'];
function grade(v){
 if(v.mergedInto)return 3;
 if(!v.screen)return 4;
 const min=Math.min(v.screen.value,v.screen.feasibility);
 return v.priority?0:min>=40?1:2;
}
function mining({ideas,analyzed,total,items,job,available,missing},state){
 const choices=['全部','待评审','已采纳','已关联','暂缓','不采纳','已聚合'];
 const kinds=['全部类型','全新机会','已有需求增强','传统自动化','流程改善'];
 const filtered=ideas.map((v,i)=>({...v,i})).filter(v=>(!state.status||v.status===choices[state.status])&&(!state.kind||v.kind===kinds[state.kind])&&(!state.recommend||grade(v)===state.recommend-1&&(state.recommend!==1||v.status==='待评审')));
 const grouped=new Map();
 for(const v of filtered.sort((a,b)=>Number(b.status==='待评审')-Number(a.status==='待评审')||grade(a)-grade(b)||(b.screen?.value||0)-(a.screen?.value||0))){
  const k=v.sid+'/'+v.aid;
  if(!grouped.has(k))grouped.set(k,[]);
  grouped.get(k).push(v);
 }
 const visible=[...grouped.values()].slice(0,state.moreIdeas?grouped.size:4);
 const card=v=>{
  const i=v.i;
  return `<article class="idea op-tile" data-entry="${v.id}">${v.status==='待评审'?`<input type="checkbox" data-batch="${i}" aria-label="选择建议 ${i+1}">`:''}
  <details data-keep="idea${v.id}" ${filtered.length===1?'open':''}><summary>
  <span class="op-line">${status(v.status==='待评审'?recommendations[grade(v)]:v.status,v.priority&&v.status==='待评审'||v.status==='已采纳')}<small>${e(v.kind)}</small></span>
  <strong class="op-title">${e(v.title)}</strong>
  <span class="op-desc"><b>交付物</b>　${e(v.output)}</span>
  <span class="op-desc"><b>${v.screen?'筛选依据':'机会依据'}</b>　${e(v.screen?.reason||v.reason)}</span>
  ${meters(v.score||v.screen,undefined,true)}
  <span class="op-line"><small>${e(v.theme || v.kind)}</small><span class="op-more"></span></span></summary>

  <b>${e(v.status)} · ${e(v.kind)} · 难度 ${e(v.difficulty)}</b>
  ${line('筛选理由',v.screen?.reason)}${line('相似项参考',v.mergedInto)}${line('问题与目标',v.problem)}${line('SOP',v.sop)}${line('风险等级',v.riskLevel||'待评估')}${line('风险说明',v.riskNote)}${line('所需资料',v.input)}${line('交付物',v.output)}${line('实施路径',v.plan)}${line('试点验收',v.acceptance)}${line('风险',v.riskText)}${line('可推广至',v.reuse)}${line('已有需求',v.related)}${line('已关联',v.status==='已聚合'?items.find(t=>t.id===v.linked)?.title:v.linked)}
  <div class="row">${v.cases.map(c=>`<a href="/case.html?id=${Number(c.sid)}" target="_blank" rel="noopener">参考 · ${e(c.t)} ↗</a>`).join('')}</div>
  ${v.status==='已聚合'?'<p>已合并，来源已归档。</p><small data-local></small>':`<div class="row">${v.status==='已采纳'?'已独立入池，请在需求池中编辑。':button('adopt:'+i,'独立入池',true)+button('ideaEdit:'+i,'补充需求')+button('ideaMerge:'+i,'合并到已有需求')}</div>
  <div class="row"><select aria-label="评审状态"  id="status${i}" data-idea="${v.id}">${choices.slice(1,6).map(n=>`<option ${n===v.status?'selected':''}>${n}</option>`).join('')}</select>
  <select aria-label="关联需求" id="target${i}"><option value="">关联已有需求时选择</option>${items.map(t=>`<option value="${t.id}" ${v.target===t.id?'selected':''}>#${t.index} ${e(t.title)}</option>`).join('')}</select>
  <input id="note${i}" maxlength="500" placeholder="评审意见（选填）" value="${e(v.note||'')}">${button('decide:'+i,'保存评审',true)}</div>`}
  <small data-local></small>${v.history.length?`<details><summary>评审历史 · ${v.history.length}</summary>${v.history.map(d=>line(new Date(d.time).toLocaleString(),[d.status,d.linked,d.note].filter(Boolean).join(' · '))).join('')}</details>`:''}
  </details></article>`;
 };
 return `<section class="card pad idea-tools"><div class="spread"><h3>应用建议 · ${filtered.length} 条</h3><button class="btn btn--primary" data-do="mine" ${total===analyzed?'hidden':''} ${job.running||!available||total===analyzed?'disabled':''}>挖掘剩余 ${total-analyzed} 项活动</button></div>
 <div class="row">${choices.map((v,i)=>button('decision:'+i,v,i===state.status)).join('')}${button(state.recommend===1?'recommend:0':'recommend:1','优先推荐 '+ideas.filter(v=>v.priority&&v.status==='待评审').length,state.recommend===1)}${state.recommend?button('recommend:0','取消评级筛选'): ''}</div><details data-keep="moreFilters"><summary>更多筛选 · ${kinds[state.kind]} / ${['全部评级',...recommendations][state.recommend]}</summary><div class="row">${kinds.map((v,i)=>button('kind:'+i,v,i===state.kind)).join('')}</div>
 <div class="row">${['全部评级',...recommendations].map((v,i)=>button('recommend:'+i,v,i===state.recommend)).join('')}</div></details>
 <div class="row batch-menu"><b>已勾选</b>${button('batch:0','批量暂缓')+button('batch:1','批量不采纳')}</div></section>`+
 (visible.map(list=>`<section class="card pad op-groups"><div class="spread"><div><small>${e(list[0].department)} · ${e(list[0].role)}</small><h3><a href="/#/survey/${encodeURIComponent(list[0].sid)}/s06" target="_blank" rel="noopener">${e(list[0].activity)} ↗</a></h3></div><small>${list.length} 条建议 · 本人年工时 ${list[0].hours??'待核定'}</small></div><div class="op-grid">${list.filter(v=>!v.mergedInto||state.recommend||state.status).map(card).join('')}</div>${!state.recommend&&!state.status&&list.some(v=>v.mergedInto)?'<details data-keep="merged'+list[0].id+'"><summary>待人工判断的相似建议 · '+list.filter(v=>v.mergedInto).length+'</summary><div class="op-grid">'+list.filter(v=>v.mergedInto).map(card).join('')+'</div></details>':''}</section>`).join('')||'<p>当前范围暂无建议。</p>')+(grouped.size>visible.length?button('moreIdeas','展开其余 '+(grouped.size-visible.length)+' 项业务活动的建议',true):'');
}
function pilot(v){
 const i=v.index,p=v.pilot||{};
 return `<details data-keep="pilot${v.id}" data-entry="pilot${v.id}"><summary>试点跟踪 · ${e(p.stage||'待启动')}${p.actual!=null?' · 实际 '+p.actual+' h/年':''}</summary>
 <p>单项预计净节省 ${v.net??'—'} h/年 · 实际与预计差额 ${p.actual!=null&&v.net!=null?(p.actual-v.net).toFixed(2):'—'} h/年</p>
 <div class="row"><select id="stage${i}" aria-label="试点阶段">${['待启动','验证中','已完成','已暂停'].map(s=>`<option ${s===p.stage?'selected':''}>${s}</option>`).join('')}</select>
 <input id="actual${i}" type="number" min="0" step="0.01" value="${p.actual??''}" placeholder="实际净节省 h/年">
 <input id="memo${i}" value="${e(p.note)}" maxlength="500" placeholder="验证方法与记录">${button('pilot:'+i,'保存试点',true)}</div><small data-local></small></details>`;
}
function evaluation(items,dimensions,report,job,state){
 const selected=items.filter(v=>(!state.origin||v.origin===state.origin)&&(!state.risk|| (v.riskLevel||'待评估')===state.risk));
 if(state.sort===1)selected.sort((a,b)=>(b.allocated??-1)-(a.allocated??-1));
 if(state.sort===2)selected.sort(rank);
 const picker=(key,label,values)=>`<select data-pick="${key}" aria-label="${label}"><option value="">全部${label}</option>${values.map(x=>`<option ${state[key]===x?'selected':''}>${x}</option>`).join('')}</select>`;
 const view={AI需求池:[report.AI需求池[0],...selected.map(v=>report.AI需求池[v.index])]};
 return `<div class="row pool-tools">${picker('origin','来源',['自主提报','场景改善','AI 挖掘','聚合需求'])}${picker('risk','风险',['高','中','低','待评估'])}
 ${['默认顺序','年节省','双高优先'].map((x,i)=>button('sort:'+i,x,state.sort===i)).join('')}</div>`+matrix(view,job.running);
}
function card(v,dimensions){
 const review=v.review;
 const details=x=>['title','problem','input','output','acceptance','sop','riskLevel','riskNote'].map(k=>e(x[k])).filter(Boolean).join(' · ');
 return `${review?line('人工评估',review.role+' '+review.name+' · 价值 '+review.value+' · 可行性 '+review.feasibility)+line('评估意见',review.opinion)+line('推进建议',review.plan):''}
 ${v.attached.length?`<details><summary>已合并的需求 · ${v.attached.length}</summary>${v.attached.map(x=>line('来源',details(x))+x.sources.map(s=>`<p>${source(s)}</p>`).join('')).join('')}</details>`:''}
 <div class="row">${button('edit:'+v.index,'补充描述与评估',true)}${button('merge:'+v.index,'合并到已有需求')}</div>
 <details class="pool-more" data-keep="more${v.id}"><summary>来源、评分依据与跟踪记录</summary>
 ${line('SOP',v.sop)}${line('风险说明',v.riskNote||v.score?.boundaryReason)}
 ${line('工作事项',v.workItems?.join('、'))}
 ${v.sources.map(x=>`<p>${source(x)} · ${e(x.name)}</p>`).join('')}
 ${line('AI 初评','价值 '+(v.score?.aiValue??'—')+' · 可行性 '+(v.score?.aiFeasibility??'—')+' · 来源 +'+v.sourcePoints+' · SOP +'+(v.score?.sopPoints??'—'))}
 ${v.parents?.map(x=>line('聚合来源',details(x))).join('')||''}
 ${evidence(v,dimensions)}${pilot(v)}
 ${v.changes.length?`<details><summary>修改记录 · ${v.changes.length}</summary>${v.changes.map(x=>`<p>${new Date(x.time).toLocaleString()}</p>${x.before?line('修改前',details(x.before)):''}${x.attached?line('合并来源',x.attached.title):line('保存内容',details(x.data))}${x.review?line('人工评估',[x.review.role,x.review.name,x.review.value,x.review.feasibility,x.review.opinion,x.review.plan].join(' · ')):''}`).join('')}</details>`:''}</details>`;
}
export function reportText(info){
 return ['# AI 应用机会决策报告',`${info.samples} 份调研 · ${info.items.length} 条需求 · ${info.known} 条可估算 · 合计预计净节省 ${info.net??'未知'} h/年`,
 ...info.sections.map((s,i)=>'## '+s+'\n\n'+info.summary[i]),
 '## 优先评审的潜在应用',...(info.ideas.some(v=>v.priority)?info.ideas.filter(v=>v.priority).map(v=>`- ${v.activity} · ${v.title}（价值 ${v.screen.value}，可行性 ${v.screen.feasibility}）　${v.screen.reason}`):['暂无符合条件的待评审建议']),
 '## 需求依据',...info.items.map(v=>`#${v.index} ${v.title} · 价值 ${v.score?.value??'—'} · 可行性 ${v.score?.feasibility??'—'} · ${v.gate} · 分摊 ${v.allocated??'—'} h/年`),
 '同一活动按最大单项净节省比例分摊。模型估计需试点核验。',info.model+' · '+info.version].join('\n\n');
}
function executive(info){
 return `<section class="card pad" id="executive"><div class="spread"><h3>AI 综合决策报告</h3>${info.summary?button('exportSummary','导出报告 · Markdown'):button('strategy',info.missing?'二次筛选并生成报告':'生成决策报告',true)}</div>
 <p>当前 ${info.samples} 份调研 · ${info.items.filter(v=>v.gate==='可直接试点').length} 项可直接试点 · ${info.known} 项可估算。净节省扣除复核、异常和维护，重叠活动按最大单项净值分摊。</p>
 ${info.summary?`<p>${e(info.summary[0])}</p><details data-keep="summary"><summary>查看整体判断、优先推进与实施建议</summary>${info.sections.slice(1).map((s,i)=>line(s,info.summary[i+1])).join('')}</details>`:'<small>由「整体需求分析」Skill 按当前筛选范围生成。已缓存结果自动复用，未评分需求需先完成评分。</small>'}</section>`;
}
export function centre(info,report,state,stats,query){
 const {items,ideas,job,available,dimensions}=info;
 for(const v of items)report.AI需求池[v.index].detail={...v,html:card(v,dimensions)};
 const panel=state.panel===2?2:1;
 const overview=panel===2?[['已分析活动',info.analyzed],['待评审',ideas.filter(v=>v.status==='待评审').length],['优先推荐',ideas.filter(v=>v.priority&&v.status==='待评审').length],['已采纳',ideas.filter(v=>v.status==='已采纳').length]]:null;
 const download=(n,label)=>`<a class="btn btn--ghost btn--sm" download href="/api/quick/insights?${e(query)}&format=xlsx&panel=${n}">${label}</a>`;
 const skillText=(info.skills||[]).map(s=>`${s.name} v${s.version}`).join('、');
 return `<div class="centre"><div class="op-nav">${['01　整体需求分析','02　应用机会挖掘'].map((v,i)=>button('panel:'+(i+1),v,panel===i+1)).join('')}</div>${stats(overview||[['有效需求',items.length],['高价值 · 高可行',items.filter(v=>v.high).length],['可直接试点',items.filter(v=>v.gate==='可直接试点').length],['预计净节省 · h/年',info.net??'—']])}
 <p data-progress>${job.running?'DeepSeek 正在分析…':''}</p>
 <div class="spread op-toolbar"><div class="op-actions"><button class="btn btn--ghost btn--sm" data-do="jumpReport">综合报告 ↓</button>${download(panel,'导出本板块')+download('','全部分析 · 4 张表')}</div>
 <details class="op-rules" data-keep="rules"><summary>分析口径与运行记录${job.failed?' · 有任务失败':''}</summary>
 <p><b>已启用 Skill：</b>${e(skillText)}</p>
 <p>${e(info.model)} · ${info.version}　${!available?'未配置 DeepSeek，仅显示缓存':job.total?`最近任务 · ${job.mode==='mine'?'应用机会挖掘':'整体需求分析'} ${job.done}/${job.total} · ${job.tokens} tokens · ${job.running?'处理中':job.error||'失败 '+job.failed+' 项'}`:'暂无运行记录'} ${info.pending&&!job.running&&available?button('filter','重试未完成分析'):''}</p>
 <p>价值满分 100，痛点与紧迫性 25、工时 20、业务影响和质量 20、推广 15，来源按自主提报 20、场景改善 16、采纳挖掘 10、候选 5 计分。合并沿用目标需求的评分。可行性按数据 25、规则 20、技术 20、集成 15、验证 10、SOP 完整或填报“有” 10、部分 5、无或不确定 0。两轴已知基础权重各至少 60 分，未知项按有效权重折算。人工评估后 AI 占 40%，人工占 60%。风险独立判断。</p><p>建议按活动分组。预评两轴均达到 60 分按总分排序，每项活动优先推荐一条，最多十条。相似建议折叠保留。仅采纳后进入需求池。</p><p>AI 结论供初筛，风险与权限需人工复核。资料 A 完整、B 基本、C 有限，仅排除空白和同一来源的重复记录。</p></details></div>
 ${panel===1?evaluation(items,dimensions,report,job,state):mining(info,state)}${executive(info)}</div>`;
}
