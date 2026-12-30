import {esc} from './ui.js';

const colors=['#148979','#477ce8','#b27820','#8373cb','#8292ab','#b85c78'];
const zones=['优先实施','重点攻关','快速提效','储备观察','待评分'];
const key=row=>JSON.stringify(row.slice(0,2));

export function distribution(report) {
  return report.AI需求池.slice(1).map((row,i)=>{
    const ai=Number.isFinite(row[12])&&Number.isFinite(row[13]);
    const x=ai?row[13]:null, y=ai?row[12]:null;
    const empty=!row.slice(3,8).some(v=>String(v??'').trim());
    const zone=Number.isFinite(x)&&Number.isFinite(y)? (y>=60?0:2)+(x>=60?0:1):4;
    return {i,row,score:null,x,y,zone,ai,empty};
  });
}

function requirementList(items) {
  return items.map(({row,score,x,y,zone,ai,i,empty})=>{
    const info=zone===4 ? (empty?'缺少内容':row.detail?.score?'依据不足':'等待评分') :
      `价值 ${y} · 可行性 ${x} · ${ai?'AI 置信度 '+esc(row[14]):'规则初评'}`;
    return `<details class="pool-item contender" data-zone="${zone}" data-number="${i}" data-keep="demand${row.detail?.id}" style="--tone:${colors[zone]}">
      <summary><small class="pool-meta">#${i+1} · ${esc(row.detail?.origin||row[9])} · ${esc(row.detail?.role)} · ${zones[zone]} · ${row.detail?.riskLevel?esc(row.detail.riskLevel)+'风险':'风险待评估'}</small>${esc(row[3]||'未命名需求')}<small>${info} · ${esc(score?.[10]||row[2])}</small></summary>
      ${ai?'<p><b>AI 依据</b>　'+esc(row[15])+'</p>':''}
      ${score?'<p>专业评估　价值 '+esc(score[7]??'待补')+' · 可行性 '+esc(score[8])+' · '+esc(score[10])+'</p>':''}
      ${['问题','输入','输出','验收'].map((name,j)=>row[4+j]?`<p><b>${name}</b>　${esc(row[4+j])}</p>`:'').join('')}
      ${row.detail?.html||''}</details>`;
  }).join('') || '<p>当前范围暂无需求。</p>';
}

export function matrix(report,loading=false) {
  const items=distribution(report);
  const missing=items.filter(d=>d.zone===4).length;
  const counts=zones.map((_,i)=>items.filter(d=>d.zone===i).length);
  const used=[];
  const dots=items.filter(d=>d.zone!==4).map(({i,x,y,zone,row,ai})=>{
    // Offset coincident points inside their original quadrant. Labels keep the exact scores.
    let px=x,py=y;
    for(let n=0;n<500;n++) {
      const u=x+Math.cos(n*2.4)*Math.sqrt(n)*2.6;
      const v=y+Math.sin(n*2.4)*Math.sqrt(n)*3.1;
      if(u<0||u>100||v<0||v>100||(u>=60)!==(x>=60)||(v>=60)!==(y>=60)) continue;
      if(used.every(([a,b])=>Math.hypot((u-a)*3,(v-b)*3.3)>32)){px=u;py=v;break}
    }
    used.push([px,py]);
    const label='#'+(i+1)+' '+(row[3]||'未命名需求')+' · 价值 '+y+' · 可行性 '+x;
    const tone=colors[zone];
    const origin=row.detail?.origin||row[9];
    const tooltip=[label,[row.detail?.role,origin,row.detail?.riskLevel?row.detail.riskLevel+'风险':'风险待评估'].filter(Boolean).join(' · '),row[4],row[6]].filter(Boolean).join('\n');
    const size=21+Math.min(18,Math.sqrt(row.detail?.allocated||0));
    return `<button type="button" class="pool-dot" data-origin="${esc(origin)}" data-tip="${esc(tooltip)}" style="min-width:${size}px;height:${size}px;left:${px}%;bottom:${py}%;--tone:${tone}" data-pool="item${i}" aria-label="${esc(tooltip)}">${i+1}</button>`;
  }).join('');
  const pending=items.filter(d=>d.zone===4).map(({i,empty,row})=>
    `<button class="empty-dot" data-pool="item${i}" title="${empty?'缺少内容':row.detail?.score?'依据不足':'等待评分'}">${i+1}</button>`).join('');
  const needs=items.filter(d=>!d.ai&&!d.empty&&!d.row.detail?.score).length;
  return `<section class="card pad pool">
    <div class="spread"><h3 class="card-title">AI 需求池 · 应用价值分析</h3><span>共 ${items.length} 项　AI 已评 ${items.filter(d=>d.ai).length} 项　已定位 ${items.length-missing} 项　待评分 ${missing} 项</span></div>
    ${needs?`<p role="status">${loading?'DeepSeek 正在自动评分…':'有 '+needs+' 项未取得 AI 评分。'} ${loading?'':'<button class="btn btn--ghost btn--sm" data-do="filter">重试评分</button>'}</p>`:''}
    <div class="pool-layout">
      <div><small>应用价值 ↑</small>
      <div class="pool-plot">
        ${[1,0,3,2].map(i=>`<button type="button" class="pool-zone" style="--tone:${colors[i]}" data-pool="${i}">${zones[i]}<strong>${counts[i]}</strong></button>`).join('')}
        <i class="axis-y" style="top:0">100</i><i class="axis-y" style="top:40%">60</i><i class="axis-y" style="top:100%">0</i>
        <i class="axis-x" style="left:0">0</i><i class="axis-x" style="left:60%">60</i><i class="axis-x" style="left:100%">100</i>
        ${dots}
      </div><small class="pool-caption">实施可行性 →</small>
      <small>● 自主提报　■ 场景改善　◆ AI 挖掘　⬡ 聚合需求。双轴以 60 分划界，重叠点错开。悬浮预览，点击查看详情。</small>
      ${pending?`<div class="pending-lane">未定位 · 缺少内容或评分 ${pending}</div>`:''}
      </div>
      <div class="pool-side"><div class="row"><button class="btn btn--sm btn--primary-soft" data-pool="all" aria-pressed="true">全部需求 ${items.length}</button>
      <button class="btn btn--sm btn--ghost" data-pool="4">待评分 ${missing}</button></div>
      <div class="pool-list" aria-live="polite">${requirementList(items)}</div></div>
    </div></section>`;
}

export function selectPool(button,report) {
  const root=button.closest('.pool'), id=button.dataset.pool;
  root.querySelectorAll('[data-pool]').forEach(b=>{
    const active=b===button;
    b.setAttribute('aria-pressed',String(active));
    if(b.classList.contains('btn')) {
      b.classList.toggle('btn--primary-soft',active);
      b.classList.toggle('btn--ghost',!active);
    }
  });
  const list=root.querySelector('.pool-list');
  const cards=list.cards??=Array.from(list.querySelectorAll('.pool-item'));
  const visible=cards.filter(card=>{
    card.hidden=!(id==='all'||id===card.dataset.zone||id==='item'+card.dataset.number);
    card.open=false;
    return !card.hidden;
  });
  list.replaceChildren(...visible);
  list.scrollTop=0;
  if(visible.length===1){
    visible[0].open=true;
    if(id.startsWith('item')&&matchMedia('(max-width:950px)').matches)list.scrollIntoView({block:'center'});
  }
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
