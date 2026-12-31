import {esc} from './ui.js';

const colors=['#148979','#477ce8','#b27820','#8373cb','#8292ab','#b85c78'];
const zones=['优先实施','重点攻关','快速提效','储备观察','待定位'];
const key=row=>JSON.stringify(row.slice(0,2));

export function distribution(report) {
  return report.AI需求池.slice(1).map((row,i)=>{
    const ai=Number.isFinite(row[12])&&Number.isFinite(row[13]);
    const x=Number.isFinite(row[13])?row[13]:null, y=Number.isFinite(row[12])?row[12]:null;
    const empty=!row.slice(3,8).some(v=>String(v??'').trim());
    const zone=Number.isFinite(x)&&Number.isFinite(y)? (y>=60?0:2)+(x>=60?0:1):4;
    return {i,row,score:null,x,y,zone,ai,empty};
  });
}

export function cardButton({id,zone=4,title,problem,category,riskLevel,value,feasibility}) {
  const risk=riskLevel?esc(riskLevel)+'风险':'风险待评估';
  return `<button class="pool-item contender" data-pool="${id}" data-zone="${zone}" style="--tone:${colors[zone]}" aria-haspopup="dialog">
    <span class="pool-top"><span class="pool-meta">${esc(category)}</span><span class="risk-tag" data-risk="${esc(riskLevel)}">${risk}</span></span>
    <strong>${esc(title||'未命名需求')}</strong>
    <span class="pool-excerpt">${esc(problem||'待补充问题描述')}</span>
    <span class="pool-metrics"><span>应用价值 <b>${value??'—'}</b></span><span>实施可行性 <b>${feasibility??'—'}</b></span></span></button>`;
}

function demandCard({row,i,zone,x,y}) {
  return cardButton({id:'item'+i,zone,title:row[3],problem:row[4],category:row.detail?.origin||row[9],riskLevel:row.detail?.riskLevel,value:y,feasibility:x});
}

export function assessment(score) {
  const axis=key=>{
    const points=score?.[key];
    if(points==null)return '尚未评分。';
    const reason=score[key+'Reason']?.trim().split(/[。！？\n]/)[0];
    const original=key==='value'?score.aiValue:score.aiFeasibility;
    const label=score.manual?`人工 ${points} 分（AI 初评 ${original??'待评分'}）`:`${points} 分`;
    return label+(reason?'，'+esc(reason):'')+'。';
  };
  const link=score?.caseId?` · <a href="/case.html?id=${Number(score.caseId)}" target="_blank" rel="noopener">${esc(score.caseTitle)} ↗</a>`:'';
  return `<h3>分析与评估</h3><dl class="axis-review"><dt>应用价值</dt><dd>${axis('value')}</dd><dt>实施可行性</dt><dd>${axis('feasibility')}</dd></dl>
  ${score?.match?`<p><small>${esc(score.match)}${link} · 置信度${esc(score.confidence)}${score.missing?.length?' · 依据不足：'+esc(score.missing.join('、')):''}</small></p>`:''}`;
}

export function demandDescription(...values) {
  return `<h3>需求描述</h3><dl class="demand-description">${['流程、痛点与目标','资料及来源','成果及使用人','验收与复核'].map((name,j)=>`<dt>${name}</dt><dd>${esc(values[j]||'待补充')}</dd>`).join('')}</dl>`;
}

function demandDialog({row,i,zone,x,y}) {
  const v=row.detail||{};
  return `<dialog class="pool-detail" data-detail="item${i}" data-id="${esc(v.id)}" aria-labelledby="demand-title-${i}" style="--tone:${colors[zone]}">
    <header><div><small>#${i+1}　${esc(v.origin||row[9])}　·　${esc(v.role)}</small><h2 id="demand-title-${i}">${esc(row[3]||'未命名需求')}</h2></div>
    <button class="btn btn--ghost" data-pool="close" autofocus aria-label="关闭需求详情">关闭</button></header>
    <div class="demand-body"><div class="pool-metrics"><span>价值 <b>${y??'—'}</b></span><span>可行性 <b>${x??'—'}</b></span><em>${zones[zone]}</em><span>${v.riskLevel?esc(v.riskLevel)+'风险':'风险待评估'}</span></div>
    ${demandDescription(...row.slice(4,8))}
    ${assessment(v.score)}
    ${v.html||''}</div></dialog>`;
}

export function matrix(report,loading=false) {
  const items=distribution(report);
  const counts=zones.map((_,i)=>items.filter(d=>d.zone===i).length);
  const missing=counts[4];
  const incomplete=items.filter(d=>d.zone===4 && d.row.detail?.score).length;
  const dots=items.filter(d=>d.zone!==4).map(({i,x,y,zone,row})=>{
    const v=row.detail||{},origin=v.origin||row[9];
    const tooltip=`${row[3]||'未命名需求'}\n应用价值 ${y}　实施可行性 ${x}`;
    return `<button type="button" class="pool-dot" data-x="${x}" data-y="${y}" data-origin="${esc(origin)}" data-tip="${esc(tooltip)}" style="left:${x}%;bottom:${y}%;--tone:${colors[zone]}" data-pool="item${i}" aria-label="${esc(tooltip)}" aria-haspopup="dialog">${i+1}</button>`;
  }).join('');
  const pending=items.filter(d=>d.zone===4).map(({i})=>`<button class="empty-dot" data-pool="item${i}" data-tip="${esc(items[i].row[3])}&#10;应用价值 ${items[i].y??'—'}　实施可行性 ${items[i].x??'—'}">${i+1}</button>`).join('');
  const ticks=[0,20,40,60,80,100].map(n=>`<i class="axis-x" style="left:${n}%">${n}</i><i class="axis-y" style="top:${100-n}%">${n}</i>`).join('');
  return `<div class="pool">
    <section class="card pad map-card"><div class="spread"><h3 class="card-title">AI 需求池 · 应用价值分析</h3><span>共 ${items.length} 项　已定位 ${items.length-missing} 项　资料待补 ${incomplete} 项　待评分 ${missing-incomplete} 项</span></div>
    <div class="map-key"><b>应用价值 ↑</b><span>● 自主提报　■ 场景改善　◆ AI 挖掘　⬡ 聚合需求</span></div>
    <div class="pool-plot">
      ${[1,0,3,2].map(i=>`<button type="button" class="pool-zone" style="--tone:${colors[i]}" data-pool="${i}"><span>${zones[i]} <strong>${counts[i]}</strong></span></button>`).join('')}
      ${ticks}${dots}
    </div>
    <div class="map-key"><span>双轴 60 分划界 · 悬浮预览，点击编号查看详情 · 密集点在象限内错开，分数以卡片为准</span><b>实施可行性 →</b></div>
    ${pending?`<div class="pending-lane">${loading?'评分中':'待定位'} ${pending} ${missing>incomplete?'<button class="btn btn--ghost btn--sm" data-do="filter">刷新评分</button>':''} ${incomplete?'部分需求依据不足，点击编号查看待补资料。':''}</div>`:''}
    </section>
    <div class="spread pool-heading"><h3>需求卡片</h3><div class="row">${['全部',...zones].map((z,i)=>`<button class="btn btn--sm ${i?'btn--ghost':'btn--primary-soft'}" data-pool="${i?i-1:'all'}" aria-pressed="${!i}">${z} ${i?counts[i-1]:items.length}</button>`).join('')}</div></div>
    <div class="pool-list" aria-live="polite">${items.map(demandCard).join('')}</div>
    ${items.map(demandDialog).join('')}</div>`;
}

// Use the measured plot size so displacement stays small and inside the original quadrant.
export function placeDots(plot) {
  const w=plot.clientWidth,used=[];
  if(!w)return;
  const dots=[...plot.querySelectorAll('.pool-dot')];
  // In narrow quadrants reserve discrete slots when scores cluster at the threshold.
  const groups=new Map();
  for(const dot of dots){
    const key=(+dot.dataset.x>=60?1:0)+(+dot.dataset.y>=60?2:0);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(dot);
  }
  let minHeight=0;
  const dense=new Set();
  for(const [key,group] of groups){
    const right=key&1,upper=key&2;
    const cols=Math.max(1,Math.floor(w*(right ? .4 : .6)/34));
    if(w>=500||group.length<=cols)continue;
    const rows=Math.ceil(group.length/cols);
    minHeight=Math.max(minHeight,Math.ceil((rows*34+36)/(upper ? .4 : .6)));
    dense.add(key);
  }
  plot.style.minHeight=minHeight+'px';
  const h=plot.clientHeight;
  if(!h)return;
  for(const key of dense){
    const right=key&1,upper=key&2;
    const width=w*(right ? .4 : .6),height=h*(upper ? .4 : .6)-36;
    const cols=Math.max(1,Math.floor(width/34)),rows=Math.max(1,Math.floor(height/34));
    const slots=Array.from({length:cols*rows},(_,i)=>[
      (right?w*.6:0)+(i%cols+.5)*width/cols,
      (upper?h*.6:36)+(Math.floor(i/cols)+.5)*height/rows
    ]);
    for(const dot of groups.get(key)){
      const distance=([x,y])=>Math.hypot(x-dot.dataset.x*w/100,y-dot.dataset.y*h/100);
      slots.sort((a,b)=>distance(a)-distance(b));
      const [x,y]=slots.shift();
      dot.style.left=x+'px';
      dot.style.bottom=y+'px';
    }
  }
  for(const [key,group] of groups){
    if(dense.has(key))continue;
    for(const dot of group){
      const x=+dot.dataset.x,y=+dot.dataset.y;
      const cx=x*w/100,cy=y*h/100;
      let best=-1,px=cx,py=cy;
      for(let n=0;n<1200;n++){
        const a=cx+Math.cos(n*2.4)*Math.sqrt(n)*7;
        const b=cy+Math.sin(n*2.4)*Math.sqrt(n)*7;
        if(a<16||a>w-16||b<16||b>h-16)continue;
        if((x>=60?a-w*.6:w*.6-a)<16||(y>=60?b-h*.6:h*.6-b)<16)continue;
        if((a<100||a>w-100)&&(b<43||b>h-43))continue;
        const gap=Math.min(...used.map(([u,v])=>Math.max(Math.abs(a-u),Math.abs(b-v))));
        if(gap>best){best=gap;px=a;py=b}
        if(gap>=34)break;
      }
      dot.style.left=px+'px';dot.style.bottom=py+'px';
      used.push([px,py]);
    }
  }
}

export function selectPool(button) {
  const root=button.closest('.pool'),id=button.dataset.pool;
  if(id==='close')return button.closest('dialog').close();
  if(id.startsWith('item')){
    const dialog=root.querySelector('[data-detail="'+id+'"]');
    dialog.showModal();
    dialog.scrollTop=0;
    return;
  }
  root.querySelectorAll('.pool-zone,.pool-heading button').forEach(b=>{
    const active=b.dataset.pool===id;
    b.setAttribute('aria-pressed',String(active));
    if(b.classList.contains('btn')) {
      b.classList.toggle('btn--primary-soft',active);
      b.classList.toggle('btn--ghost',!active);
    }
  });
  const list=root.querySelector('.pool-list');
  const cards=list.cards??=Array.from(list.querySelectorAll('.pool-item'));
  list.replaceChildren(...cards.filter(card=>id==='all'||id===card.dataset.zone));
  if(button.classList.contains('pool-zone'))root.querySelector('.pool-heading').scrollIntoView({block:'start'});
}

export function bars(title,values,unit='项',weighted=false) {
  const counts=new Map();
  for(const value of values) {
    const [label,n]=weighted?value:[value,1];
    if(Number.isFinite(n)) counts.set(label||'未填',(counts.get(label||'未填')||0)+n);
  }
  const rows=[...counts].sort((a,b)=>b[1]-a[1]).slice(0,6);
  return `<div class="report-visual"><h3 class="card-title">${esc(title)}${counts.size>6?' · 前 6 名':''}</h3>${rows.map(([label,n],i)=>
    `<div class="report-bar"><span title="${esc(label)}">${esc(label)}</span><div><i style="width:${100*n/(rows[0][1]||1)}%;background:${colors[[1,0,3,2,4,1][i]]}"></i></div><b>${+n.toFixed(1)} ${unit}</b></div>`
  ).join('')||'<small>当前筛选范围暂无数据</small>'}</div>`;
}

export function detailChart(tab,rows,report) {
  const data=rows.slice(1);
  const columns={
    调研概览:['调研状态',(report.人员画像 || []).slice(1),7,'份'],
    人员画像:['部门分布',data,2,'份'],
    工作事项:['工作事项分布',data,2,'项'],
    业务痛点:['高频痛点',data,3,'条'],
    AI需求池:['需求状态分布',data,2],
    在用AI场景:['在用 AI 场景 · 使用状态',data,4,'项'],
    待补充事项:['待补充事项 · 按岗位',data,1]
  };
  if(columns[tab]) {
    const [title,source,index,unit]=columns[tab];
    return bars(title,source.map(r=>r[index]),unit);
  }
  if(tab==='业务活动明细') return bars('已纳入活动 · 预计年工时',data.filter(r=>r[5]==='是').map(r=>[r[2],Number(r[9])||0]),'小时',true);
  if(tab==='工作量分析') return bars('预计年工时 · 按岗位',data.map(r=>[r[1],Number(r[6])||0]),'小时',true);
  if(tab==='共性需求') return bars('共性需求 · 需求数',data.map(r=>[r[0],r[1]]),'项',true);
  if(tab==='指标口径') return bars('各阶段平均填写时长',data.filter(r=>r[0].endsWith('平均秒数')).map(r=>[r[0].replace('平均秒数',''),r[1]]),'秒',true);
  return '';
}

function counts(values) {
  const map=new Map();
  for(const v of values) map.set(v||'未填',(map.get(v||'未填')||0)+1);
  return [...map].sort((a,b)=>b[1]-a[1]);
}
function panel(title,body) {
  return `<div class="report-visual"><h3 class="card-title">${esc(title)}</h3>${body||'<small>当前范围暂无数据</small>'}</div>`;
}
function ring(title,values) {
  if(!values.length) return panel(title,'');
  const entries=counts(values);
  if(entries.length>5) entries.splice(4,entries.length-4,['其余',entries.slice(4).reduce((s,v)=>s+v[1],0)]);
  let end=0;
  const gradient=entries.map(([,n],i)=>{
    const from=end;
    end+=100*n/values.length;
    return colors[i]+' '+from+'% '+end+'%';
  });
  return panel(title,`<div class="ring-flex"><div class="report-ring" style="background:conic-gradient(${gradient.join(',')})"><b>${values.length}</b></div>
    <div>${entries.map(([label,n],i)=>`<div class="ring-legend"><i style="background:${colors[i]}"></i>${esc(label)}<b>${n}</b></div>`).join('')}</div></div>`);
}
function painMap(rows) {
  const levels=['轻微','一般','明显','严重','非常严重'];
  const groups=counts(rows.map(r=>r[3]));
  const cells=groups.map(([name])=>[name,levels.map(level=>rows.filter(r=>r[3]===name&&r[4]===level).length)]);
  const max=Math.max(1,...cells.flatMap(r=>r[1]));
  return panel('痛点 × 影响程度',cells.length?`<div class="pain-map"><span></span>${levels.map(l=>'<small>'+l+'</small>').join('')}
    ${cells.map(([name,values])=>`<span>${esc(name)}</span>${values.map(n=>`<b style="--strength:${n?12+60*n/max:3}%">${n||'–'}</b>`).join('')}`).join('')}</div>`:'');
}
function stages(report) {
  const rows=report.指标口径.slice(1).filter(r=>r[0].endsWith('平均秒数'));
  const total=rows.reduce((s,r)=>s+r[1],0);
  if(!total) return panel('六阶段平均用时','');
  return panel('六阶段平均用时',`<div class="stage-track">${rows.map((r,i)=>`<i style="width:${100*r[1]/total}%;background:${colors[i%colors.length]}"></i>`).join('')}</div>
    ${rows.map(([label,n],i)=>`<div class="ring-legend"><i style="background:${colors[i]}"></i>${esc(label.replace('平均秒数',''))}<b>${Math.floor(n/60)} 分 ${n%60} 秒</b></div>`).join('')}`);
}
function flow(rows, demands) {
  const steps=['已纳入业务活动','希望改善','已形成需求'];
  const totals=[rows.filter(r=>r[5]==='是').length,rows.filter(r=>r[6]==='是').length,demands.length];
  return {steps,totals};
}

export function adoptedSummary(report = {}) {
  const rows = (report.在用AI场景 || []).slice(1);
  const answers = new Map();
  for (const row of rows) {
    if (row[0] && !answers.has(row[0])) answers.set(row[0], row[1] || '');
  }
  const values = [...answers.values()];
  const withUseCount = values.filter((value) => value === '有').length;
  const noUseCount = values.filter((value) => value === '无').length;
  const unknownCount = values.filter((value) => !['有', '无'].includes(value)).length;
  const confirmedCount = withUseCount + noUseCount;
  const scenarios = rows.filter((row) => row[1] === '有' && Number(row[2]) > 0);
  const scenarioSurveys = new Set(scenarios.map((row) => row[0]).filter(Boolean)).size;
  return {
    rows,
    scenarios,
    withUseCount,
    noUseCount,
    unknownCount,
    confirmedCount,
    scenarioSurveys,
    adoptionRate: confirmedCount ? Math.round(withUseCount * 100 / confirmedCount) : null,
    agentCount: scenarios.filter((row) => row[7] === '是').length,
    skillCount: scenarios.filter((row) => row[8] === '是').length,
    hardwareCount: scenarios.filter((row) => row[9] === '是').length,
    embeddedCount: scenarios.filter((row) => row[10] === '是').length
  };
}

const percent = (part, total) => total ? Math.round(part * 100 / total) + '%' : '—';

export function adoptedAnalysis(report = {}) {
  const summary = adoptedSummary(report);
  const { scenarios, confirmedCount, withUseCount, noUseCount, unknownCount, adoptionRate } = summary;
  if (!summary.rows.length || (!confirmedCount && !scenarios.length)) {
    return '<p class="adopted-empty">当前筛选范围内尚无已确认的在用 AI 场景数据。历史调研可能未包含第五阶段，或尚未提交。</p>';
  }
  const profiles = new Map((report.人员画像 || []).slice(1).map((row) => [
    row[0], { department: row[2] || '', role: row[4] || '', name: row[6] || '' }
  ]));
  const roles = scenarios.map((row) => profiles.get(row[0])?.role).filter(Boolean);
  const kpis = `<div class="stats adopted-kpis">
    <div><small>已记录在用 AI 场景</small><strong>${scenarios.length}<small> 项</small></strong><p>覆盖 ${summary.scenarioSurveys} 份调研 · ${new Set(roles).size} 个岗位</p></div>
    <div><small>已有在用场景占比</small><strong>${adoptionRate == null ? '—' : adoptionRate + '%'}</strong><p>已确认 ${confirmedCount} 份：有 ${withUseCount} · 暂无 ${noUseCount}${unknownCount ? ' · 未采集 ' + unknownCount : ''}</p></div>
    <div><small>智能体场景</small><strong>${summary.agentCount}<small> 项</small></strong><p>占场景 ${percent(summary.agentCount, scenarios.length)} · Skill ${summary.skillCount} 项</p></div>
    <div><small>嵌入业务系统</small><strong>${summary.embeddedCount}<small> 项</small></strong><p>软硬件结合 ${summary.hardwareCount} 项 · 占场景 ${percent(summary.embeddedCount, scenarios.length)}</p></div>
  </div>`;
  if (!scenarios.length) {
    const message = withUseCount
      ? '已选择有在用 AI 场景，尚未填写场景明细。'
      : '已确认的调研均选择无在用 AI 场景。';
    return kpis + `<p class="adopted-empty">${message}</p>`;
  }
  const details = scenarios.map((row) => {
    const profile = profiles.get(row[0]) || {};
    return `<tr>
      <td>${esc([profile.department, profile.role].filter(Boolean).join(' · ') || row[0])}</td>
      <td><b>${esc(row[3] || '未命名场景')}</b></td>
      <td>${esc(row[4] || '—')}</td>
      <td>${esc(row[6] || '—')}</td>
      <td>${esc(row[8] || '—')}</td>
      <td>${esc(row[7] || '—')}</td>
      <td>${esc(row[9] || '—')}</td>
      <td>${esc(row[10] || '—')}</td>
    </tr>`;
  }).join('');
  return kpis + `
    <div class="charts">
      ${ring('使用状态', scenarios.map((row) => row[4]))}
      ${ring('SOP 覆盖情况', scenarios.map((row) => row[6]))}
      ${ring('是否为 Skill', scenarios.map((row) => row[8]))}
    </div>
    <div class="charts">
      ${ring('是否智能体', scenarios.map((row) => row[7]))}
      ${ring('是否软硬件结合', scenarios.map((row) => row[9]))}
      ${ring('是否嵌入业务系统', scenarios.map((row) => row[10]))}
    </div>
    <div class="charts">
      ${bars('场景分布 · 按岗位', roles)}
    </div>
    <details class="card pad adopted-scenarios" data-keep="adopted-scenarios">
      <summary>查看在用 AI 场景明细 · ${scenarios.length} 项</summary>
      <div class="scroll"><table>
        <thead><tr><th>部门 / 岗位</th><th>场景</th><th>使用状态</th><th>SOP</th><th>Skill</th><th>智能体</th><th>软硬件结合</th><th>系统嵌入</th></tr></thead>
        <tbody>${details}</tbody>
      </table></div>
      <small>以上按当前已应用筛选条件统计；同一调研可记录多个场景。</small>
    </details>`;
}

export function dashboard(report) {
  const rows=name=>(report[name]||[[]]).slice(1);
  const profiles=rows('人员画像'), demands=rows('AI需求池'), activities=rows('业务活动明细');
  const {steps,totals}=flow(activities,demands);
  const funnel=panel('业务活动转化',steps.map((name,i)=>`<div class="funnel-step" style="width:${Math.max(42,100*totals[i]/(totals[0]||1))}%;background:${colors[[1,3,0][i]]}">${name}　${totals[i]}</div>`).join('')+'<small>按活动统计，不含单独填写的需求。</small>');
  const gaps=rows('待补充事项').map(r=>String(r[2]).split(' · ').at(-1));
  return `<h3 class="board-title">需求结构与改善机会</h3><div class="charts">
    ${funnel}${ring('需求状态分布',demands.map(r=>r[2]))}
    ${ring('需求来源',demands.map(r=>r[9]))}
    </div><div class="board-pair">${bars('高频痛点',rows('业务痛点').map(r=>r[3]),'条')}
    ${ring('是否有 SOP',demands.map(r=>r[8]))}</div>
    <h3 class="board-title">已有 AI 场景分析</h3>
    <section id="adoptedAnalysis">${adoptedAnalysis(report)}</section>
    <h3 class="board-title">岗位投入与工作负荷</h3>
    <div class="board-pair">${detailChart('工作量分析',report.工作量分析,report)}
    ${bars('工作事项 · 关联活动数',rows('工作事项').map(r=>[r[2],Array.isArray(r[5])?r[5].length:0]),'项',true)}</div>
    <div class="charts">${detailChart('业务活动明细',report.业务活动明细,report)}
    ${ring('AI 使用频率',profiles.map(r=>r[8]))}
    ${bars('部门调研分布',profiles.map(r=>r[2]),'份')}</div>
    <h3 class="board-title">待补充事项与填写用时</h3>
    <div class="board-pair">${bars('待补充事项 · 按原因',gaps)}${stages(report)}</div>`;
}
