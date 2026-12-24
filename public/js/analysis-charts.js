import {esc} from './ui.js';

const colors=['#148979','#477ce8','#b27820','#8373cb','#8292ab','#b85c78'];
const zones=['优先实施 · 双高','重点攻关 · 高价值','快速提效 · 高可行','暂缓实施 · 双低','待评分'];
const key=row=>JSON.stringify(row.slice(0,2));

export function distribution(report) {
  const scores=new Map(report.AI机会评估.slice(1).map(row=>[key(row),row]));
  return report.AI需求池.slice(1).map((row,i)=>{
    // A standalone requirement linked to the same activity has no independent score.
    const score=!row.detail&&['本人确认','修改确认','自动生成'].includes(row[2]) ? scores.get(key(row)) : null;
    const ai=Number.isFinite(row[12])&&Number.isFinite(row[13]);
    const x=ai?row[13]:score?.[8], y=ai?row[12]:score?.[7];
    const empty=!row.slice(3,8).some(v=>String(v??'').trim());
    const zone=Number.isFinite(x)&&Number.isFinite(y)? (y>=60?0:2)+(x>=60?0:1):4;
    return {i,row,score,x,y,zone,ai,empty};
  });
}

function requirementList(items) {
  return items.map(({row,score,x,y,zone,ai,i,empty})=>{
    const info=zone===4 ? (empty?'缺少内容':row.detail?.score?'依据不足':'等待评分') :
      `价值 ${y} · 可行性 ${x} · ${ai?'AI 置信度 '+esc(row[14]):'规则初评'}`;
    return `<details class="pool-item" style="--tone:${colors[zone]}">
      <summary>#${i+1}　${esc(row[3]||'未命名需求')}<small>${info} · ${esc(score?.[10]||row[2])}</small></summary>
      ${ai?'<p><b>AI 依据</b>　'+esc(row[15])+'</p>':''}
      ${row.detail?.html||''}
      ${score?'<p>专业评估　价值 '+esc(score[7]??'待补')+' · 可行性 '+esc(score[8])+' · '+esc(score[10])+'</p>':''}
      ${['问题','输入','输出','验收'].map((name,j)=>row[4+j]?`<p><b>${name}</b>　${esc(row[4+j])}</p>`:'').join('')}
      </details>`;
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
    const tone={'可直接试点':'#098270','建议验证':'#386bda','信息待补充':'#997600','专项风险评估':'#c35e1a','暂不建议实施':'#ba304c'}[row.detail?.gate]||colors[zone];
    const size=21+Math.min(18,Math.sqrt(row.detail?.allocated||0));
    return `<button type="button" class="pool-dot ${ai?'':'partial'}" style="min-width:${size}px;height:${size}px;left:${px}%;bottom:${py}%;--tone:${tone}" data-pool="item${i}" title="${esc(label)}" aria-label="${esc(label)}">${i+1}</button>`;
  }).join('');
  const pending=items.filter(d=>d.zone===4).map(({i,empty,row})=>
    `<button class="empty-dot" data-pool="item${i}" title="${empty?'缺少内容':row.detail?.score?'依据不足':'等待评分'}">${i+1}</button>`).join('');
  const needs=items.filter(d=>!d.ai&&!d.empty&&!d.row.detail?.score).length;
  return `<section class="card pad pool">
    <div class="spread"><h3 class="card-title">AI 需求池 · 价值与可行性</h3><span>共 ${items.length} 项　AI 已评 ${items.filter(d=>d.ai).length} 项　已定位 ${items.length-missing} 项　待评分 ${missing} 项</span></div>
    ${needs?`<p role="status">${loading?'DeepSeek 正在自动评分…':'有 '+needs+' 项未取得 AI 评分。'} ${loading?'':'<button class="btn btn--ghost btn--sm" data-do="filter">重试评分</button>'}</p>`:''}
    <div class="pool-layout">
      <div><small>业务价值 ↑</small>
      <div class="pool-plot">
        ${[1,0,3,2].map(i=>`<button type="button" class="pool-zone" style="--tone:${colors[i]}" data-pool="${i}">${zones[i]}<strong>${counts[i]}</strong></button>`).join('')}
        <i class="axis-y" style="top:0">100</i><i class="axis-y" style="top:40%">60</i><i class="axis-y" style="top:100%">0</i>
        <i class="axis-x" style="left:0">0</i><i class="axis-x" style="left:60%">60</i><i class="axis-x" style="left:100%">100</i>
        ${dots}
      </div><small class="pool-caption">可行性 →</small>
      <small>每点代表一条需求，编号对应右侧列表。大小表示分摊净节省。绿为直接试点，蓝为验证，黄为补资料，橙为专项评估，红为暂不实施。60 分划界，同分点错开放置。</small>
      ${pending?`<div class="pending-lane">未定位 · 缺少内容或评分 ${pending}</div>`:''}
      </div>
      <div class="pool-side"><div class="row"><button class="btn btn--sm btn--primary-soft" data-pool="all" aria-pressed="true">全部需求 ${items.length}</button>
      <button class="btn btn--sm btn--ghost" data-pool="4">待评分 ${missing}</button></div>
      <div class="pool-list" aria-live="polite">${requirementList(items)}</div></div>
    </div></section>`;
}

export function selectPool(button,report) {
  const root=button.closest('.pool'), id=button.dataset.pool;
  const items=distribution(report).filter(d=>id==='all'||String(d.zone)===id||'item'+d.i===id);
  root.querySelectorAll('[data-pool]').forEach(b=>{
    const active=b===button;
    b.setAttribute('aria-pressed',String(active));
    if(b.classList.contains('btn')) {
      b.classList.toggle('btn--primary-soft',active);
      b.classList.toggle('btn--ghost',!active);
    }
  });
  const list=root.querySelector('.pool-list');
  list.innerHTML=requirementList(items);
  list.scrollTop=0;
  if(items.length===1) list.querySelector('details').open=true;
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
    岗位职责:['职责分布',data,2],
    业务活动明细:['已纳入活动 · 业务类别',data.filter(r=>r[4]==='是'),19],
    业务痛点:['痛点影响程度',data,4],
    AI需求池:['需求状态分布',data,2],
    在用AI场景:['在用 AI 场景 · 使用状态',data,4],
    AI机会评估:['专业评估建议',data,10],
    数据准备清单:['资料获取方式',data,4],
    待补充事项:['待补充事项 · 按岗位',data,1]
  };
  if(columns[tab]) {
    const [title,source,index,unit]=columns[tab];
    return bars(title,source.map(r=>r[index]),unit);
  }
  if(tab==='工作量分析') return bars('已确认个人年工时 · 按岗位',data.map(r=>[r[1],r[4]]),'小时',true);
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
function flow(rows) {
  const steps=['已纳入业务活动','希望改善','已形成需求'];
  const totals=[rows.filter(r=>r[4]==='是').length,rows.filter(r=>r[20]==='是').length];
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
    agentCount: scenarios.filter((row) => row[14] === '是').length,
    hardwareCount: scenarios.filter((row) => row[16] === '是').length,
    embeddedCount: scenarios.filter((row) => row[18] === '是').length
  };
}

const percent = (part, total) => total ? Math.round(part * 100 / total) + '%' : '—';
const splitList = (value) => String(value || '').split(/[、,，;；/\n]+/).map((v) => v.trim()).filter(Boolean);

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
  const departments = scenarios.map((row) => profiles.get(row[0])?.department).filter(Boolean);
  const productForms = scenarios.flatMap((row) => Array.isArray(row[12]) ? row[12] : splitList(row[12]));
  const integrationModes = scenarios.filter((row) => row[18] === '是').map((row) => row[20]);
  const embeddedSystems = scenarios.filter((row) => row[18] === '是').flatMap((row) => splitList(row[19]));
  const kpis = `<div class="stats adopted-kpis">
    <div><small>已记录在用 AI 场景</small><strong>${scenarios.length}<small> 项</small></strong><p>覆盖 ${summary.scenarioSurveys} 份调研 · ${new Set(roles).size} 个岗位</p></div>
    <div><small>已有在用场景占比</small><strong>${adoptionRate == null ? '—' : adoptionRate + '%'}</strong><p>已确认 ${confirmedCount} 份：有 ${withUseCount} · 暂无 ${noUseCount}${unknownCount ? ' · 未采集 ' + unknownCount : ''}</p></div>
    <div><small>智能体场景</small><strong>${summary.agentCount}<small> 项</small></strong><p>占已记录场景 ${percent(summary.agentCount, scenarios.length)}</p></div>
    <div><small>嵌入业务系统</small><strong>${summary.embeddedCount}<small> 项</small></strong><p>软硬件结合 ${summary.hardwareCount} 项 · 占场景 ${percent(summary.embeddedCount, scenarios.length)}</p></div>
  </div>`;
  if (!scenarios.length) {
    return kpis + '<p class="adopted-empty">当前筛选范围已确认暂无在用 AI 场景，因此没有场景结构分布。</p>';
  }
  const details = scenarios.map((row) => {
    const profile = profiles.get(row[0]) || {};
    const products = Array.isArray(row[12]) ? row[12].join('、') : String(row[12] || '—');
    return `<tr>
      <td>${esc([profile.department, profile.role].filter(Boolean).join(' · ') || row[0])}</td>
      <td><b>${esc(row[3] || '未命名场景')}</b></td>
      <td>${esc(row[4] || '—')}</td>
      <td>${esc(row[9] || '—')}</td>
      <td>${esc(products || '—')}</td>
      <td>${esc(row[14] || '—')}${row[15] ? ' · ' + esc(row[15]) : ''}</td>
      <td>${esc(row[16] || '—')}</td>
      <td>${esc(row[18] || '—')}${row[19] ? ' · ' + esc(row[19]) : ''}</td>
      <td>${esc(row[21] || '—')}</td>
    </tr>`;
  }).join('');
  return kpis + `
    <div class="charts">
      ${ring('使用状态', scenarios.map((row) => row[4]))}
      ${ring('SOP 覆盖情况', scenarios.map((row) => row[9]))}
      ${bars('产品形态 · 可多选', productForms)}
    </div>
    <div class="charts">
      ${ring('是否智能体', scenarios.map((row) => row[14]))}
      ${ring('是否软硬件结合', scenarios.map((row) => row[16]))}
      ${ring('是否嵌入业务系统', scenarios.map((row) => row[18]))}
    </div>
    <div class="charts">
      ${bars('场景分布 · 按岗位', roles)}
      ${bars('系统集成方式', integrationModes)}
      ${bars('嵌入的业务系统', embeddedSystems)}
    </div>
    <details class="card pad adopted-scenarios" data-keep="adopted-scenarios">
      <summary>查看在用 AI 场景明细 · ${scenarios.length} 项</summary>
      <div class="scroll"><table>
        <thead><tr><th>部门 / 岗位</th><th>场景</th><th>使用状态</th><th>SOP</th><th>产品形态</th><th>智能体</th><th>软硬件结合</th><th>系统嵌入</th><th>工具 / 模型</th></tr></thead>
        <tbody>${details}</tbody>
      </table></div>
      <small>以上按当前已应用筛选条件统计。产品形态可多选，占比按选择次数计算；同一调研可记录多个场景。</small>
    </details>`;
}

export function dashboard(report) {
  const rows=name=>report[name].slice(1);
  const profiles=rows('人员画像'), opportunities=rows('AI机会评估'), readiness=rows('数据准备清单');
  const {steps,totals}=flow(rows('业务活动明细'));
  totals.push(opportunities.length);
  const funnel=panel('业务活动转化',steps.map((name,i)=>`<div class="funnel-step" style="width:${Math.max(42,100*totals[i]/(totals[0]||1))}%;background:${colors[[1,3,0][i]]}">${name}　${totals[i]}</div>`).join('')+'<small>按活动统计，不含单独填写的需求。</small>');
  const gaps=rows('待补充事项').map(r=>String(r[2]).split(' · ').at(-1));
  const review=opportunities.map((r,i)=>`<div class="review-card"><b>${esc(r[2])}</b>
    <small>${esc(r[10])} · 评估覆盖 ${r[9]}%</small>
    <div class="stage-track"><i style="width:${r[9]}%;background:${colors[0]}"></i></div>
    <button class="btn btn--sm btn--ghost" data-do="review:${i+1}">专业评估</button></div>`).join('');
  return `<h3 class="board-title">需求结构与改善机会</h3><div class="charts">
    ${funnel}${ring('需求状态分布',rows('AI需求池').map(r=>r[2]))}
    ${bars('改善方向',rows('AI需求池').flatMap(r=>r[8]||[]).filter(Boolean))}
    </div><div class="board-pair">${painMap(rows('业务痛点'))}
    ${bars('共性需求 · 覆盖人数',rows('共性需求').map(r=>[r[0],r[3]]),'人',true)}</div>
    <h3 class="board-title">已有 AI 场景分析</h3>
    <section id="adoptedAnalysis">${adoptedAnalysis(report)}</section>
    <h3 class="board-title">岗位投入与工作负荷</h3>
    <div class="board-pair">${detailChart('工作量分析',report.工作量分析,report)}
    ${bars('职责 · 已确认个人年工时',rows('岗位职责').map(r=>[r[2],r[6]]),'小时',true)}</div>
    <div class="charts">${detailChart('业务活动明细',report.业务活动明细,report)}
    ${ring('AI 使用频率',profiles.map(r=>r[10]))}
    ${bars('部门调研分布',profiles.map(r=>r[2]),'份')}</div>
    <h3 class="board-title">实施条件与数据风险</h3>
    <div class="charts">${ring('数据可得性',readiness.map(r=>r[4]))}
    ${ring('敏感数据',readiness.map(r=>r[6]))}${ring('生产系统写入',readiness.map(r=>r[8]))}</div>
    <div class="board-pair">${bars('待补充事项 · 按原因',gaps)}${stages(report)}</div>
    <h3 class="board-title">专业评估 · ${opportunities.length} 项</h3>
    <div class="review-grid">${review||'<small>暂无已形成需求的改善场景</small>'}</div><div id="review"></div>`;
}
