import {esc as e} from './ui.js';

const types={root:'推断根因',role:'岗位',activity:'业务活动',pain:'活动痛点',demand:'AI 需求',cap:'共性能力',tech:'技术方案',plan:'实施建议'};
const unique=xs=>[...new Set(xs)];
const left=['role','activity','pain','demand'],right=['cap','tech','plan'];
const W=182,H=72,DX=224,DY=88;

// Path-local keys prevent identically named activities from mixing across surveys.
// Multiple reported pains are kept together: the survey records them per activity.
export function makeGraph(list,report){
 const pains=new Map();
 for(const [sid,aid,,p] of report.业务痛点.slice(1)){
  const k=sid+'/'+aid;
  if(!pains.has(k))pains.set(k,new Set());
  if(p)pains.get(k).add(p);
 }
 const label=(v,k)=>{
  if(k==='pain')return [...(pains.get(v.sid+'/'+v.aid)||[])].join('、')||'未填报痛点';
  if(k==='demand')return '#'+v.index+' '+(v.title||'未命名需求');
  if(k==='plan')return '#'+v.index+' '+(v.score.plan||'待补充建议');
  return v.score[k]||v[k]||'未关联'+types[k];
 };
 function group(rows,k,parent){
  const buckets=new Map();
  for(const v of rows){
   const name=label(v,k);
   const id=k==='activity'?[v.sid,v.aid||v.id]:['plan','demand'].includes(k)?v.id:name;
   const key=JSON.stringify(id);
   if(!buckets.has(key))buckets.set(key,{k,name,key:(parent?.key||'')+'/'+k+key,parent,rows:[],children:[]});
   buckets.get(key).rows.push(v);
  }
  return [...buckets.values()].sort((a,b)=>b.rows.length-a.rows.length);
 }
 function branch(parent,path,side,level=0){
  if(level===path.length)return [];
  return group(parent.rows,path[level],parent).map(n=>{
   n.x=(level+1)*DX*side;
   n.children=branch(n,path,side,level+1);
   return n;
  });
 }
 return group(list,'root').map(root=>{
  root.x=0;
  root.children=[...branch(root,left,-1),...branch(root,right,1)];
  return root;
 });
}

function layout(roots,opened){
 const visible=[];
 const children=n=>opened.has(n.key)?n.children:[];
 function span(n){
  n.span=Math.max(1,children(n).reduce((sum,v)=>sum+span(v),0));
  return n.span;
 }
 function place(n,y){
  n.y=y;visible.push(n);
  let top=y-n.span*DY/2;
  for(const child of children(n)){
   place(child,top+child.span*DY/2);
   top+=child.span*DY;
  }
 }
 let top=0;
 for(const root of roots){
  const sides=[-1,1].map(s=>children(root).filter(n=>n.x*s>0));
  const size=sides.map(ns=>ns.reduce((total,n)=>total+span(n),0)*DY);
  const height=Math.max(DY,...size);
  root.y=top+height/2;visible.push(root);
  sides.forEach((ns,i)=>{
   let cursor=root.y-size[i]/2;
   for(const n of ns){place(n,cursor+n.span*DY/2);cursor+=n.span*DY}
  });
  top+=height+10;
 }
 return visible;
}
const field=(k,v)=>v?.length?`<p><b>${k}</b>　${e(Array.isArray(v)?v.join('、'):v)}</p>`:'';
function evidence(v,report){
 const match=r=>r[0]===v.sid&&r[1]===v.aid;
 const a=report.业务活动明细.find(match);
 const duty=a&&report.岗位职责.find(r=>r[0]===v.sid&&r[1]===a[2]);
 const pains=report.业务痛点.filter(match).map(r=>r[3]);
 const row=report.AI需求池[v.index];
 return `<div class="kg-evidence"><div><small>${v.adopted?'已采纳的应用建议':'调研记录'} · ${e(v.role)}</small>
 ${field('岗位职责',duty?.[2])}${field('业务活动',v.activity)}${field('工作描述',a?.[15])}
 ${field('工作步骤',a?.[18])}${field('填报痛点',pains)}${field('业务问题',row[4])}
 <details><summary>输入、输出与验收</summary>${field('输入',row[5])}${field('输出',row[6])}${field('验收',row[7])}</details>
 <a href="/#/survey/${encodeURIComponent(v.sid)}/s05" target="_blank" rel="noopener">查看调研原文 ↗</a></div>
 <div><small>DeepSeek 推断 · 置信度${e(v.score.confidence)}</small><h4>${e(v.score.root)}</h4>
 ${field('判断依据',v.score.cause)}${field('涉及动作',v.score.actions)}${field('待核实',v.score.gaps)}
 ${field('建议能力',v.score.cap)}${field('技术选择',v.score.tech)}${field('验证建议',v.score.plan)}</div></div>`;
}
export function causeMap(){
 const tool=(cmd,text,title=text)=>`<button class="btn btn--sm btn--ghost" data-tool="${cmd}" title="${title}" aria-label="${title}">${text}</button>`;
 return `<section class="card pad kg" id="causeMap">
 <div class="spread"><h3>根因知识图谱</h3><div class="op-tags">
 ${tool('minus','−','缩小')}<output>100%</output>${tool('plus','＋','放大')}${tool('fit','适应画布')}${tool('reset','重置')}${tool('full','全屏')}</div></div>
 <small>点击节点展开或收起，拖动节点或画布，滚轮缩放。数字为关联需求数，AI 推断的根因需核实。</small>
 <div class="kg-map"><div class="kg-legend"><span>← 岗位与需求</span><b>根因</b><span>解决方案 →</span></div>
 <div class="kg-stage" tabindex="0" aria-label="根因图谱画布"><div class="kg-world"></div></div></div>
 <div class="kg-focus" aria-live="polite"></div></section>`;
}

export function mountMap(host,list,report,state){
 const roots=makeGraph(list,report);
 const stage=host.querySelector('.kg-stage'),world=stage.firstElementChild,detail=host.querySelector('.kg-focus');
 const fresh=()=>({opened:new Set([roots[0].key]),offset:new Map(),selected:roots[0].key});
 const g=state.graph??=fresh();
 let nodes=[],view={x:0,y:0,z:1};
 const offsetKey=n=>focus?'focus:'+n.key:n.key;
 const point=n=>({x:n.x+(g.offset.get(offsetKey(n))?.x||0),y:n.y+(g.offset.get(offsetKey(n))?.y||0)});
 const transform=()=>{
  world.style.transform=`translate(${view.x}px,${view.y}px) scale(${view.z})`;
  host.querySelector('output').value=Math.round(view.z*100)+'%';
 };
 function fit(all=true){
  // Keep the next step readable on phones even when the full tree is wide.
  const nearby=!all&&!focus&&stage.clientWidth<560&&selected.parent;
  const subset=all?nodes:nodes.filter(n=>nearby?n===selected||n.parent===selected:lit(n));
  const points=subset.map(point);
  const x=points.map(p=>p.x),y=points.map(p=>p.y);
  const l=Math.min(...x),r=Math.max(...x),t=Math.min(...y),b=Math.max(...y);
  const w=stage.clientWidth,h=stage.clientHeight;
  const z=Math.max(.12,Math.min(1.2,(w-26)/(r-l+W),(h-24)/(b-t+H)));
  view={x:w/2-(l+r)*z/2,y:h/2-(t+b)*z/2,z};
  transform();
 }
 function zoom(factor,x=stage.clientWidth/2,y=stage.clientHeight/2){
  const z=Math.max(.12,Math.min(3,view.z*factor));
  view={x:x-(x-view.x)*z/view.z,y:y-(y-view.y)*z/view.z,z};
  transform();
 }
 let selected=roots[0],focus;
 const lit=n=>focus?n.rows.includes(focus):n.rows.some(v=>selected.rows.includes(v));
 function drawEdges(){
  const svg=world.querySelector('svg');
  const pts=nodes.map(point),xs=pts.map(p=>p.x),ys=pts.map(p=>p.y);
  const x=Math.min(...xs)-10,y=Math.min(...ys)-10;
  Object.assign(svg.style,{left:x+'px',top:y+'px',width:(Math.max(...xs)-x+10)+'px',height:(Math.max(...ys)-y+10)+'px'});
  svg.setAttribute('viewBox',[x,y,Math.max(...xs)-x+10,Math.max(...ys)-y+10].join(' '));
  svg.innerHTML=nodes.filter(n=>n.parent).map(n=>{
   const a=point(n.parent),b=point(n),mid=(a.x+b.x)/2;
   return `<path class="${lit(n)?'lit':''}" d="M${a.x} ${a.y} C${mid} ${a.y},${mid} ${b.y},${b.x} ${b.y}"/>`;
  }).join('');
 }
 function showEvidence(){
  const rows=selected.rows,main=focus||rows[0];
  const known=rows.filter(v=>Number.isFinite(v.allocated));
  const total=known.reduce((s,v)=>s+v.allocated,0);
  detail.innerHTML=`<div class="spread"><h4>${types[selected.k]} · ${e(selected.name)}</h4>
   <small>${unique(rows.map(v=>v.role)).length} 岗位 · ${rows.length} 条需求 · 预计年节省 ${known.length?total.toFixed(2)+' h（'+known.length+' 条可估算）':'待核定'}</small></div>
   <div class="op-tags">${rows.map(v=>`<button class="btn btn--sm btn--${main===v?'primary-soft':'ghost'}" data-demand="${v.index}">#${v.index} ${e(v.title)}</button>`).join('')}</div>
   <p><b>核对需求 #${main.index}　${e(main.title)}</b></p>${evidence(main,report)}`;
 }
 function paint(){
  nodes=layout(roots,g.opened);
  selected=nodes.find(n=>n.key===g.selected)||roots[0];
  focus=selected.rows.find(v=>v.id===g.focus);
  if(focus){
   nodes=nodes.filter(lit);
   for(const n of nodes){
    const narrow=stage.clientWidth<560;
    n.y=n.x?(Math.abs(n.x)/DX-(narrow?0:1))*116:0;
    n.x=Math.sign(n.x)*(narrow?103:DX);
   }
  }
  const fitButton=host.querySelector('[data-tool=fit]');
  fitButton.textContent=fitButton.title=focus?'返回全图':'适应画布';
  fitButton.setAttribute('aria-label',fitButton.title);
  world.innerHTML='<svg width="1" height="1" aria-hidden="true"></svg>'+nodes.map((n,i)=>{
   const p=point(n),open=g.opened.has(n.key);
   return `<button type="button" data-node="${n.k}" data-idx="${i}" class="kg-node ${lit(n)?'':'dim'}" aria-pressed="${selected===n}" ${n.children.length?'aria-expanded="'+open+'"':''} title="${e(n.name)}" style="left:${p.x}px;top:${p.y}px">
    <span><em>${types[n.k]} · ${n.rows.length}</em>${e(n.name)}</span><b>${n.children.length?open?'−':'+':'↗'}</b></button>`;
  }).join('');
  drawEdges();showEvidence();
 }
 function reveal(v){
  g.focus=v.id;
  function open(n){
   if(!n.rows.includes(v)||!n.children.length)return;
   g.opened.add(n.key);n.children.forEach(open);
  }
  roots.forEach(open);
 }
 function choose(n){
  g.selected=n.key;g.focus=null;
  if(n.children.length){
   if(g.opened.has(n.key))g.opened.delete(n.key);
   else g.opened.add(n.key);
  }else reveal(n.rows[0]);
  paint();fit(false);
 }
 paint();fit();
 const pointers=new Map();
 let drag,moved=false;
 stage.onpointerdown=ev=>{
  if(ev.button!==0)return;
  const el=ev.target.closest('.kg-node');
  (el||stage).setPointerCapture(ev.pointerId);
  pointers.set(ev.pointerId,ev);
  const node=el&&nodes[el.dataset.idx];
  moved=pointers.size>1;
  drag=moved?null:{el,node,start:ev,origin:node?point(node):view};
 };
 stage.onpointermove=ev=>{
  if(!pointers.has(ev.pointerId))return;
  const distance=()=>{const [a,b]=pointers.values();return Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)};
  const d=pointers.size===2?distance():0;
  pointers.set(ev.pointerId,ev);
  if(d){
   const [a,b]=pointers.values(),r=stage.getBoundingClientRect();
   zoom(distance()/d,(a.clientX+b.clientX)/2-r.left,(a.clientY+b.clientY)/2-r.top);
  }
  if(!drag)return;
  const {el,node,start,origin}=drag,dx=ev.clientX-start.clientX,dy=ev.clientY-start.clientY;
  if(!moved&&Math.hypot(dx,dy)<4)return;
  moved=true;
  if(!node){view={...origin,x:origin.x+dx,y:origin.y+dy};transform();return}
  g.offset.set(offsetKey(node),{x:origin.x-node.x+dx/view.z,y:origin.y-node.y+dy/view.z});
  const p=point(node);
  el.style.left=p.x+'px';el.style.top=p.y+'px';drawEdges();
 };
 stage.onpointerup=stage.onpointercancel=ev=>{pointers.delete(ev.pointerId);drag=null};
 stage.addEventListener('wheel',ev=>{
  ev.preventDefault();
  const r=stage.getBoundingClientRect();
  zoom(Math.exp(-ev.deltaY*.0015),ev.clientX-r.left,ev.clientY-r.top);
 },{passive:false});
 const full=()=>document.fullscreenElement===host||host.classList.contains('kg-expanded');
 function sync(){
  const btn=host.querySelector('[data-tool=full]');
  btn.textContent=btn.title=full()?'退出全屏':'全屏';
  btn.setAttribute('aria-label',btn.title);fit();
 }
 function escape(ev){
  if(ev.key==='Escape'&&host.classList.contains('kg-expanded')){host.classList.remove('kg-expanded');sync()}
 }
 host.onclick=async ev=>{
  const btn=ev.target.closest('button');
  if(!btn)return;
  if(btn.dataset.idx!=null){
   if(!moved||!ev.detail)choose(nodes[btn.dataset.idx]);
   return;
  }
  if(btn.dataset.demand){
   reveal(selected.rows.find(v=>v.index===Number(btn.dataset.demand)));paint();fit(false);return;
  }
  switch(btn.dataset.tool){
   case 'plus':zoom(1.25);break;
   case 'minus':zoom(.8);break;
   case 'fit':g.focus=null;paint();fit();break;
   case 'reset':Object.assign(g,fresh(),{focus:null});paint();fit();break;
   case 'full':
    if(document.fullscreenElement===host)await document.exitFullscreen();
    else if(full())host.classList.remove('kg-expanded');
    else try{await host.requestFullscreen()}catch{host.classList.add('kg-expanded')}
    sync();break;
  }
 };
 const observer=new ResizeObserver(()=>{if(focus)paint();fit()});
 observer.observe(stage);
 document.addEventListener('fullscreenchange',sync);
 document.addEventListener('keydown',escape);
 return ()=>{
  observer.disconnect();
  document.removeEventListener('fullscreenchange',sync);
  document.removeEventListener('keydown',escape);
 };
}
