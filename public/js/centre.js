import {esc as e} from './ui.js';
import {causeMap} from './cause-map.js';
import {matrix} from './analysis-charts.js';
const uniq=a=>[...new Set(a)];
const line=(k,v)=>v?`<p><b>${k}</b>　${e(v)}</p>`:'';
const button=(cmd,label,on=false)=>`<button class="btn btn--${on?'primary-soft':'ghost'}" data-do="${cmd}">${e(label)}</button>`;
const source=v=>`<a href="/#/survey/${encodeURIComponent(v.sid)}/s06" target="_blank" rel="noopener">${e([v.department,v.role,v.activity].filter(Boolean).join(' · '))||'查看来源'} ↗</a>`;
const rank=(a,b)=>Number(b.high)-Number(a.high)||(b.score?.value??-1)-(a.score?.value??-1)||(b.score?.feasibility??-1)-(a.score?.feasibility??-1);
export function evidence(v,dims){
 const s=v.score;
 return `<p>${source(v)}</p><p>核定个人工时 ${v.hours??'—'} h / 年 · 可替代 ${v.gross??'—'} h · 单项净节省 ${v.net??'—'} h · 分摊 ${v.allocated??'—'} h</p><b>${e(v.gate)} · 资料 ${v.quality}</b>`+line('风险判断',v.gateReason)+
 (s?line('实施建议',s.plan)+line('待验证',s.gaps)+line('标准动作',s.actions)+
 `<details><summary>分项依据 · 有效权重 ${s.coverage.join('% / ')}%</summary>${dims.map(([k,w],i)=>line(k+' '+w+'% · '+(s.scores[i]??'未知'),s.evidence[i])).join('')}</details>`:'');
}
const hours=list=>[...new Map(list.map(v=>[v.sid+'/'+v.aid,v.hours])).values()].reduce((n,h)=>n+(h||0),0);
const axes=['root','cap','tech','department'];
const metrics=['需求数','预计年节省','覆盖人数','个人年工时'];
const units=['项','h','人','h'];
const labelOf=(v,axis)=>v.score[axes[axis]]||v[axes[axis]]||'未填写';
function amount(vs,m){
 if(m===0)return vs.length;
 if(m===1)return saved(vs);
 if(m===2)return uniq(vs.map(v=>v.person)).length;
 const known=vs.filter(v=>Number.isFinite(v.hours));
 return known.length?+hours(known).toFixed(2):null;
}
function comparison(list,{axis,metric:m}){
 const dimensions=['业务根因','共性能力','技术方案','部门'];
 const questions=['哪些问题最常出现？','哪些能力可以复用？','哪些技术能支持更多需求？','各部门的需求集中在哪里？'];
 const rows=uniq(list.map(v=>labelOf(v,axis))).map(name=>{
  const vs=list.filter(v=>labelOf(v,axis)===name);
  const parts=uniq(vs.map(v=>v.role||'未填岗位')).map(role=>{
   const subset=vs.filter(v=>(v.role||'未填岗位')===role);
   return {role,subset,value:amount(subset,m)};
  });
  return {name,vs,parts,value:amount(vs,m)};
 }).sort((a,b)=>(b.value??-1)-(a.value??-1)||b.parts.length-a.parts.length);
 const peak=Math.max(0,...rows.map(r=>r.value??0));
 const fmt=n=>n==null?'待核定':n.toLocaleString('zh-CN')+' '+units[m];
 const best=rows.filter(r=>r.value===peak);
 const note=['每条需求只计入一个类别。','仅统计有估计值的需求，同一活动按分摊值计算。','各类别内按人去重，同一人可能涉及多个类别。','仅计核定工时，同一活动在组内计一次，跨组不可相加。'][m];
 return `<section class="card pad comparison">
  <div class="spread"><h3>${m===0?questions[axis]:dimensions[axis]+'对比'}</h3><small>已分类 ${list.length} 项</small></div>
  <div class="op-tags">${dimensions.map((d,i)=>button('axis:'+i,d,i===axis)).join('')}</div>
  <div class="op-tags compare-switch">${metrics.map((d,i)=>button('metric:'+i,d,i===m)).join('')}</div>
  <p class="compare-lead">${peak?`<b>${e(best[0].name)}</b>${best.length>1?'等 '+best.length+' 类并列最高':'居首'}，${metrics[m]} ${fmt(peak)}${m===0?'，占已分类需求的 '+Math.round(peak/list.length*100)+'%':''}。`:rows.some(r=>r.value!=null)?'已核定的数值均为零。':'该指标暂无可用数据。'} <small>${note} 展开查看各岗位的贡献和原始需求。</small></p>
  <div class="compare-rows">${rows.map(({name,value,vs,parts})=>`<details class="compare-row">
   <summary><span class="compare-name">${e(name)}<small>${parts.length>1?'跨 '+parts.length+' 个岗位':e(parts[0].role)}</small></span>
   <span class="compare-track" aria-hidden="true"><i style="width:${peak?100*value/peak:0}%"></i></span>
   <b>${fmt(value)}</b></summary>
   <div class="op-grid">${parts.map(({role,subset,value:n})=>`<div class="op-tile">
    <div class="spread"><h4>${e(role)}</h4><b>${fmt(n)}</b></div>
    <small>${subset.length} 条需求 · 预计节省 ${moneyTime(subset)}</small>
    ${subset.map(trace).join('')}</div>`).join('')}</div>
  </details>`).join('')}</div></section>`;
}
const trace=v=>`<details><summary>#${v.index}　${e(v.title)} · ${e(v.gate)}</summary>${source(v)}${line('根因',v.score.root)}${line('动作',v.score.actions)}${line('技术',v.score.tech)}${line('判断依据',v.score.cause)}${line('补充建议',v.score.extra)}</details>`;
const rolesOf=vs=>uniq(vs.map(v=>v.role).filter(Boolean));
const saved=vs=>vs.some(v=>Number.isFinite(v.allocated))?+vs.reduce((n,v)=>n+(v.allocated||0),0).toFixed(2):null;
const moneyTime=vs=>saved(vs)==null?'待核定':saved(vs)+' h/年';
const gates=['可直接试点','建议验证','信息待补充','专项风险评估','暂不建议实施'];
const status=(label,good=false,level=gates.indexOf(label))=>`<span class="signal" data-level="${good?0:level}">${e(label)}</span>`;
const meters=(s,net,preview=false)=>`<span class="measures">${['value','feasibility'].map((k,i)=>`<span>${preview?(i?'可行预评':'价值预评'):(i?'可行性':'业务价值')} <b>${s?.[k]??'—'}</b><i style="--part:${s?.[k]??0}%"></i></span>`).join('')}${net===undefined?'':`<span>预计年节省<b>${net==null?'待核定':net+' h'}</b></span>`}</span>`;
function roleOverview(items){
 const roles=rolesOf(items);
 if(roles.length<2)return '';
 return `<section class="card pad"><h3>岗位对比</h3><div class="op-grid">${roles.map(role=>{
 const list=items.filter(v=>v.role===role);
 const known=list.filter(v=>v.allocated!=null).length;
 return `<div class="op-tile"><h4>${e(role)}</h4><strong>${moneyTime(list)}</strong><small>预计节省 · ${known} / ${list.length} 项可估算</small>
 <div class="op-bar">${gates.map((g,i)=>`<i data-level="${i}" style="width:${100*list.filter(v=>v.gate===g).length/list.length}%"></i>`).join('')}</div>
 <div class="op-tags">${gates.map(g=>{const n=list.filter(v=>v.gate===g).length;return n?status(g+' '+n,false,gates.indexOf(g)):''}).join('')}</div></div>`;
 }).join('')}</div><small>按当前调研汇总，未核定项不计入。不同岗位样本量和工作范围可能不同。</small></section>`;
}
function causes({items,groups},state,report){
 const list=items.filter(v=>v.score);
 if(!list.length)return '<section class="card pad">评分完成后展示根因、共性能力和技术路线。</section>';
 const caps=uniq(list.map(v=>v.score.cap)).map(cap=>({cap,vs:list.filter(v=>v.score.cap===cap)}))
  .sort((a,b)=>rolesOf(b.vs).length-rolesOf(a.vs).length||b.vs.length-a.vs.length);
 const shared=caps.filter(c=>rolesOf(c.vs).length>1);
 const cluster=g=>list.filter(v=>g.members.includes(v.index));
 const combined=groups.filter(g=>g.members.length>1);
 const selected=list.filter(v=>!state.ids||state.ids.includes(v.index));
 const heading=state.ids?'所选需求':'全部需求';
 const showCap=({cap,vs})=>`<article class="op-tile"><div class="spread"><h4>${e(cap)}</h4>${status(rolesOf(vs).length+' 岗位 · '+vs.length+' 条需求',true)}</div>
 ${rolesOf(vs).map(role=>{
 const matches=vs.filter(v=>v.role===role);
 return `<div class="op-role"><b>${e(role)}</b><small>${matches.length} 项 · ${moneyTime(matches)}</small><ul>${matches.map(v=>`<li>#${v.index}　${e(v.title)}</li>`).join('')}</ul></div>`;
 }).join('')}
 ${line('业务根因',uniq(vs.map(v=>v.score.root)).join('、'))}
 ${line('技术选择',uniq(vs.map(v=>v.score.tech)).join('、'))}
 <p>${combined.some(g=>g.cap===cap&&rolesOf(cluster(g)).length>1)?'存在跨岗位共建候选，可核对下方共用步骤。':'可评估复用工具或组件，当前尚无跨岗流程合并依据。'}</p>
 ${button('cap:'+vs[0].index,'查看这 '+vs.length+' 条需求')}</article>`;
 return causeMap(list,report,state)+comparison(list,state)+`<section class="card pad"><h3>哪些岗位需要相同的能力？</h3>
 ${shared.length?shared.map(showCap).join(''):'<p>当前范围尚未发现跨岗位的相同能力。可在下方查看岗位内的共性工作。</p>'}</section>
 <section class="card pad"><h3>哪些工作可以一起建设？</h3>
 ${combined.map(g=>`<article class="op-tile"><div class="spread"><h4>${e(g.title)}</h4>${status(rolesOf(cluster(g)).length>1?'跨岗共建':'岗位内复用',true)}</div>
 <p>${e(rolesOf(cluster(g)).join('、'))} · ${g.members.length} 项需求 · 预计节省 ${moneyTime(cluster(g))}</p><ul>${cluster(g).map(v=>`<li>#${v.index}　${e(v.title)}</li>`).join('')}</ul><details><summary>共用步骤、差异与建设建议</summary>
 ${line('可复用步骤',g.shared)}${line('需分别处理',g.difference)}${line('实施建议',g.plan)}
 ${cluster(g).map(trace).join('')}</details></article>`).join('')||'<p>暂无可共建的需求组合。</p>'}</section>
 <section class="card pad" id="related"><div class="spread"><h3>${heading} · ${selected.length}</h3>${state.ids?button('resetScope','显示全部'):''}</div>${selected.map(trace).join('')}</section>`;
}
const recommendations=['优先推荐','进一步评估','暂不推荐','重复建议','等待筛选'];
function grade(v){
 if(v.mergedInto)return 3;
 if(!v.screen)return 4;
 const min=Math.min(v.screen.value,v.screen.feasibility);
 return v.priority?0:min>=40?1:2;
}
function mining({ideas,analyzed,total,items,job,available,missing},state){
 const choices=['全部','待评审','已采纳','已关联','暂缓','不采纳'];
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
  ${meters(v.screen,undefined,true)}
  <span class="op-line"><small>${e(v.cap)}</small><span class="op-more"></span></span></summary>

  <b>${e(v.status)} · ${e(v.kind)} · 难度 ${e(v.difficulty)}</b>
  ${line('筛选理由',v.screen?.reason)}${line('建议合并至',v.mergedInto)}${line('机会依据',v.reason)}${line('所需资料',v.input)}${line('交付物',v.output)}${line('实施路径',v.plan)}${line('试点验收',v.checks)}${line('风险',v.riskText)}${line('可推广至',v.reuse)}${line('已有需求',v.related)}${line('已关联',v.linked)}
  <div class="row">${v.cases.map(c=>`<a href="/case.html?id=${Number(c.sid)}" target="_blank" rel="noopener">参考 · ${e(c.t)} ↗</a>`).join('')}</div>
  <div class="row"><select aria-label="评审状态" id="status${i}" data-idea="${v.id}">${choices.slice(1).map(n=>`<option ${n===v.status?'selected':''}>${n}</option>`).join('')}</select>
  <select aria-label="关联需求" id="target${i}"><option value="">关联已有需求时选择</option>${items.map(t=>`<option value="${t.id}" ${v.target===t.id?'selected':''}>#${t.index} ${e(t.title)}</option>`).join('')}</select>
  <input id="note${i}" maxlength="500" placeholder="评审意见（选填）" value="${e(v.note||'')}">${button('decide:'+i,'保存评审',true)}</div>
  <small data-local></small>${v.history.length?`<details><summary>评审历史 · ${v.history.length}</summary>${v.history.map(d=>line(new Date(d.time).toLocaleString(),[d.status,d.linked,d.note].filter(Boolean).join(' · '))).join('')}</details>`:''}
  </details></article>`;
 };
 return `<section class="card pad idea-tools"><div class="spread"><h3>应用建议 · ${filtered.length} 条</h3><button class="btn btn--primary" data-do="mine" ${total===analyzed?'hidden':''} ${job.running||!available||total===analyzed?'disabled':''}>挖掘剩余 ${total-analyzed} 项活动</button></div>
 <div class="row">${choices.map((v,i)=>button('decision:'+i,v,i===state.status)).join('')}${button(state.recommend===1?'recommend:0':'recommend:1','优先推荐 '+ideas.filter(v=>v.priority&&v.status==='待评审').length,state.recommend===1)}${state.recommend?button('recommend:0','取消评级筛选'): ''}</div><details data-keep="moreFilters"><summary>更多筛选 · ${kinds[state.kind]} / ${['全部评级',...recommendations][state.recommend]}</summary><div class="row">${kinds.map((v,i)=>button('kind:'+i,v,i===state.kind)).join('')}</div>
 <div class="row">${['全部评级',...recommendations].map((v,i)=>button('recommend:'+i,v,i===state.recommend)).join('')}</div></details>
 <div class="row batch-menu"><b>已勾选</b>${button('batch:0','批量暂缓')+button('batch:1','批量不采纳')}</div></section>`+
 (visible.map(list=>`<section class="card pad op-groups"><div class="spread"><div><small>${e(list[0].department)} · ${e(list[0].role)}</small><h3><a href="/#/survey/${encodeURIComponent(list[0].sid)}/s06" target="_blank" rel="noopener">${e(list[0].activity)} ↗</a></h3></div><small>${list.length} 条建议 · 本人年工时 ${list[0].hours??'待核定'}</small></div><div class="op-grid">${list.filter(v=>!v.mergedInto||state.recommend||state.status).map(card).join('')}</div>${!state.recommend&&!state.status&&list.some(v=>v.mergedInto)?'<details data-keep="merged'+list[0].id+'"><summary>已归并的相似建议 · '+list.filter(v=>v.mergedInto).length+'</summary><div class="op-grid">'+list.filter(v=>v.mergedInto).map(card).join('')+'</div></details>':''}</section>`).join('')||'<p>当前范围暂无建议。</p>')+(grouped.size>visible.length?button('moreIdeas','展开其余 '+(grouped.size-visible.length)+' 项业务活动的建议',true):'');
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
 const phase=v=>!v.score?'等待评分':v.gate;
 const options=['全部',...gates,'等待评分'];
 const sorted=items.filter(v=>!state.phase||phase(v)===options[state.phase]).sort((a,b)=>{
  if(state.sort===1)return (b.allocated??-1)-(a.allocated??-1)||rank(a,b);
  if(state.sort===2)return rank(a,b);
  return options.indexOf(phase(a))-options.indexOf(phase(b))||rank(a,b);
 });
 const row=v=>`<details class="op-tile contender" data-keep="demand${v.id}"><summary>
 <span class="op-line">${status(phase(v))}<small>#${v.index} · ${e(v.role)}</small></span>
 <strong class="op-title">${e(v.title||'未命名需求')}</strong>
 ${meters(v.score,v.allocated??null)}
 <span class="op-desc">${e(v.gate==='可直接试点'?v.score?.plan:v.gateReason||'等待评分')}</span>
 <span class="op-more"></span></summary>
 ${line('判断依据',v.score?.reason)}${evidence(v,dimensions)}${pilot(v)}</details>`;
 return `<section class="card pad" id="decisions"><div class="spread"><h3>先推进哪些需求？</h3>
 <div class="row">${['实施条件','年节省','双高优先'].map((x,i)=>button('sort:'+i,x,state.sort===i)).join('')}</div></div>
 <div class="op-tags">${options.map((x,i)=>{const n=i?items.filter(v=>phase(v)===x).length:items.length;return n||!i?button('phase:'+i,x+' '+n,state.phase===i):''}).join('')}</div>
 <div class="op-grid">${sorted.slice(0,4).map(row).join('')||'<p>当前范围没有匹配需求。</p>'}</div>
 ${sorted.length>4?`<details data-keep="nextCandidates"><summary>再看 ${Math.min(10,sorted.length)-4} 条 · 前十候选</summary><div class="op-grid">${sorted.slice(4,10).map(row).join('')}</div></details>`:''}
 ${sorted.length>10?`<details data-keep="others"><summary>其余 ${sorted.length-10} 条需求</summary><div class="op-grid">${sorted.slice(10).map(row).join('')}</div></details>`:''}
 </section>`+roleOverview(items)+matrix(report,job.running);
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
 ${info.summary?`<p>${e(info.summary[0])}</p><details data-keep="summary"><summary>查看试点、共建与实施建议</summary>${info.sections.slice(1).map((s,i)=>line(s,info.summary[i+1])).join('')}</details>`:'<small>按当前筛选范围生成。已缓存结果自动复用，未评分需求需先完成评分。</small>'}</section>`;
}
export function centre(info,report,state,stats,query){
 const {items,ideas,groups,job,available,dimensions}=info;
 for(const v of items)report.AI需求池[v.index].detail={...v,html:evidence(v,dimensions)};
 const panel=state.panel;
 const capabilities=uniq(items.map(v=>v.score?.cap).filter(Boolean));
 const overview=panel===2?[['覆盖岗位',rolesOf(items).length],['能力类别',capabilities.length],['跨岗能力',capabilities.filter(c=>rolesOf(items.filter(v=>v.score?.cap===c)).length>1).length],['可共建组合',groups.filter(g=>g.members.length>1).length]]:
 panel===3?[['已分析活动',info.analyzed],['待评审',ideas.filter(v=>v.status==='待评审').length],['优先推荐',ideas.filter(v=>v.priority&&v.status==='待评审').length],['已采纳',ideas.filter(v=>v.status==='已采纳').length]]:null;
 const download=(n,label)=>`<a class="btn btn--ghost btn--sm" download href="/api/quick/insights?${e(query)}&format=xlsx&panel=${n}">${label}</a>`;
 return `<div class="centre"><div class="op-nav">${['01　需求与试点','02　跨岗共性与根因','03　应用机会评审'].map((v,i)=>button('panel:'+(i+1),v,panel===i+1)).join('')}</div>${stats(overview||[['有效需求',items.length],['高价值 · 高可行',items.filter(v=>v.high).length],['可直接试点',items.filter(v=>v.gate==='可直接试点').length],['预计净节省 · h/年',info.net??'—']])}
 <p data-progress>${job.running?'DeepSeek 正在分析…':''}</p>
 <div class="spread op-toolbar"><div class="op-actions"><button class="btn btn--ghost btn--sm" data-do="jumpReport">综合报告 ↓</button>${download(panel,'导出本板块')+download('','全部分析 · 8 张表')}</div>
 <details class="op-rules" data-keep="rules"><summary>分析口径与运行记录${job.failed?' · 有任务失败':''}</summary>
 <p>${e(info.model)} · ${info.version}　${!available?'未配置 DeepSeek，仅显示缓存':job.total?`最近任务 · ${job.mode==='mine'?'机会挖掘':'评分与聚类'} ${job.done}/${job.total} · ${job.tokens} tokens · ${job.running?'处理中':job.error||'失败 '+job.failed+' 项'}`:'暂无运行记录'} ${info.pending&&!job.running&&available?button('filter','重试未完成分析'):''}</p>
 <p>建议按活动分组。预评两轴均达到 60 分按总分排序，每项活动优先推荐一条，最多十条。相似建议折叠保留。仅采纳后进入需求池。</p><p>${info.samples<2?'样本不足两份，不能推断跨岗位共性。':''}AI 结论供初筛，风险与权限需人工复核。资料 A 完整、B 基本、C 有限，空白及重复项不纳入。</p></details></div>
 ${panel===1?evaluation(items,dimensions,report,job,state):panel===2?causes(info,state,report):mining(info,state)}${executive(info)}</div>`;
}
