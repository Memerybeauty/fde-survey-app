import test from 'node:test';
import assert from 'node:assert/strict';
import { placeDots, distribution, matrix, detailChart, adoptedSummary, adoptedAnalysis } from '../public/js/analysis-charts.js';

const demand = (id, value, feasibility, title = `样例${id}`) => [
  's', id, '完整需求', title, '问题', '输入', '输出', '验收', '不确定', '独立需求', [], '关联活动',
  value, feasibility, '中', '依据'
];

const report = { AI需求池: [['调研编号'], ...[[1, 60, 60], [2, 59, 60], [3, 60, 59], [4, 0, 0], [5, 80, null], [6, 60, 60]].map(([id, value, feasibility]) => demand(id, value, feasibility))] };

test('V3 四象限使用 DeepSeek 价值与可行性评分，60 分包含在双高区域', () => {
  assert.deepEqual(distribution(report).map((item) => item.zone), [0, 2, 1, 3, 4, 0]);
  const html = matrix(report);
  assert.equal((html.match(/class="pool-dot/g) || []).length, 5);
  assert.equal((html.match(/class="empty-dot/g) || []).length, 1);
  assert.ok(html.includes('data-pool="item5"'));
  assert.match(html, /待评分 1/);
});

test('空池不虚构数据，V3 活动图只统计已纳入活动', () => {
  assert.match(matrix({ AI需求池: [[]] }), /共 0 项/);
  const rows = [
    ['调研编号', '活动编号', '业务活动', '描述', '交付物', '纳入盘点', '希望改善', '月次数', '分钟', '预计年工时', '工时是否已填', 'AI生成', '来源工作事项', '是否关联需求'],
    ['s', 'a1', '归档核查', '', '', '是', '否', '', '', 80, '是', '是', ['核对归档'], '否'],
    ['s', 'a2', '未纳入活动', '', '', '否', '否', '', '', 40, '是', '是', ['整理资料'], '否']
  ];
  const html = detailChart('业务活动明细', rows, {});
  assert.match(html, /归档核查/);
  assert.doesNotMatch(html, /未纳入活动/);
});

test('V3 在用 AI 场景汇总使用精简字段并区分有、无、未采集', () => {
  const rows = [
    ['调研编号', '是否有在用场景', '场景序号', '场景名称', '使用状态', '场景内容', '是否有 SOP', '是否智能体', '是否 Skill', '是否软硬件结合', '是否嵌入业务系统'],
    ['s1', '有', 1, '合同审查', '稳定使用', '合同审查', '有完整 SOP', '是', '是', '是', '是'],
    ['s1', '有', 2, '周报整理', '试点使用', '周报整理', '没有 SOP', '否', '否', '否', '否'],
    ['s2', '无', '', '', '', '', '', '', '', '', ''],
    ['s3', '', '', '', '', '', '', '', '', '', '']
  ];
  const report = {
    在用AI场景: rows,
    人员画像: [
      ['调研编号', '批次', '部门', '科室', '岗位', '工号', '姓名'],
      ['s1', '', '信息部', '', '法务顾问', '001', '甲'],
      ['s2', '', '运营部', '', '运营专员', '002', '乙']
    ]
  };
  const summary = adoptedSummary(report);
  assert.equal(summary.scenarios.length, 2);
  assert.equal(summary.scenarioSurveys, 1);
  assert.equal(summary.withUseCount, 1);
  assert.equal(summary.noUseCount, 1);
  assert.equal(summary.unknownCount, 1);
  assert.equal(summary.adoptionRate, 50);
  assert.equal(summary.agentCount, 1);
  assert.equal(summary.skillCount, 1);
  assert.equal(summary.hardwareCount, 1);
  assert.equal(summary.embeddedCount, 1);
  const html = adoptedAnalysis(report);
  assert.match(html, /已记录在用 AI 场景/);
  assert.match(html, /50%/);
  assert.match(html, /未采集 1/);
  assert.match(html, /合同审查/);
  assert.match(html, /是否为 Skill/);
  assert.doesNotMatch(adoptedAnalysis({ 在用AI场景: [rows[0]] }), /合同审查/);
});

test('需求池保留单轴评分，未定位的卡片也能打开完整详情',()=>{
  const row=demand(1,70,null);
  row.detail={score:{value:70,feasibility:null},html:'待补资料'};
  const data={AI需求池:[[],row]};
  const [point]=distribution(data);
  assert.equal(point.zone,4);
  assert.equal(point.y,70);
  const html=matrix(data);
  assert.match(html,/资料待补 1 项/);
  assert.match(html,/class="pool-item contender" data-pool="item0"/);
  assert.match(html,/<dialog class="pool-detail" data-detail="item0"/);
  assert.doesNotMatch(html,/class="pool-dot"/);
});

test('卡片仅列分类、风险、名称、描述和双轴分，悬浮精简，详情逐轴解释',()=>{
  const row=demand(1,75,45,'核对进度');
  row.detail={role:'岗位示例',origin:'场景改善',riskLevel:'高',score:{
    value:75,feasibility:45,valueReason:'需要反复核对。其他说明',feasibilityReason:'数据尚未打通。待补充',
    evidence:['','需要反复核对。其他说明','','','','','数据尚未打通。待补充']
  }};
  const html=matrix({AI需求池:[[],row]});
  assert.match(html,/data-tip="核对进度\n应用价值 75　实施可行性 45"/);
  const card=html.split('class="pool-list"')[1].split('<\/button>')[0];
  assert.match(card,/场景改善.*高风险/);
  assert.doesNotMatch(card,/岗位示例|重点攻关|#01/);
  assert.match(html,/75 分，需要反复核对。/);
  assert.match(html,/45 分，数据尚未打通。/);
  assert.doesNotMatch(html,/其他说明|AI 置信度/);
});

test('窄屏上靠近分界线的需求可独立点选，位置仍在原象限内',()=>{
  const dots=Array.from({length:14},(_,i)=>({dataset:{x:i<9?61:59,y:61},style:{}}));
  const plot={clientWidth:280,style:{},querySelectorAll:()=>dots,
    get clientHeight(){return Math.max(320,parseFloat(this.style.minHeight))}};
  placeDots(plot);
  const points=dots.map(d=>[parseFloat(d.style.left),parseFloat(d.style.bottom)]);
  for(const [i,[x,y]] of points.entries()){
    assert.equal(x>=plot.clientWidth*.6,i<9);
    assert.ok(y>=plot.clientHeight*.6&&y<plot.clientHeight);
    for(const [u,v] of points.slice(i+1))assert.ok(Math.max(Math.abs(x-u),Math.abs(y-v))>=30);
  }
});
