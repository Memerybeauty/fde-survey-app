import test from 'node:test';
import assert from 'node:assert/strict';
import {distribution,matrix,detailChart,adoptedSummary,adoptedAnalysis} from '../public/js/analysis-charts.js';
const report={AI需求池:[[]],AI机会评估:[[]]};
for (const [id,x,y] of [[1,60,60],[2,59,60],[3,60,59],[4,0,0],[5,80,null],[6,60,60]]) {
  report.AI需求池.push(['s',id,'本人确认','样例'+id]);
  report.AI机会评估.push(['s',id,'','','','','',y,x,80,'待评估']);
}
report.AI需求池.push(['s',1,'完整需求','<img>'],['other',1,'修改确认','另一调研']);
test('四象限包含60分边界，空值及独立需求不继承活动评分',()=>{
  assert.deepEqual(distribution(report).map(v=>v.zone),[0,1,2,3,4,0,4,4]);
  const html=matrix(report);
  assert.equal((html.match(/class="pool-dot/g)||[]).length,5);
  assert.equal((html.match(/class="empty-dot/g)||[]).length,3);
  assert.ok(html.includes('data-pool="item5"'));
  assert.match(html,/待评分 3/);
  assert.ok(!html.includes('<img>'));
});
test('空池不虚构数据，明细图按已纳入活动统计',()=>{
  assert.match(matrix({AI需求池:[[]],AI机会评估:[[]]}),/共 0 项/);
  const html=detailChart('业务活动明细',[[],{4:'是',19:'分类一'},{4:'否',19:'分类二'}],{});
  assert.match(html,/分类一/);
  assert.doesNotMatch(html,/分类二/);
});

test('在用 AI 场景汇总分析区分调研、场景与历史未采集数据',()=>{
  const rows=[
    ['调研编号','是否有在用场景','场景序号','场景名称','使用状态','场景内容','关联业务活动','使用范围','使用频率','是否有 SOP','SOP 名称','SOP 关键步骤','产品形态','其他产品形态','是否智能体','是否 Skill','智能体工作方式','是否软硬件结合','软硬件组成','是否嵌入业务系统','嵌入的业务系统','系统集成方式','工具 / 模型 / 平台','实际效果','问题与限制','暂无场景说明'],
    ['s1','有',1,'合同审查','稳定使用','合同审查','','跨部门','每天','有完整 SOP','','','办公助手 / Copilot','','是','是','调用工具执行','是','扫描仪','是','OA、合同系统','API 接口','DeepSeek','','',''],
    ['s1','有',2,'周报整理','试点使用','周报整理','','团队','每周','没有 SOP','','','工作流 / 自动化','','否','否','','否','','否','','','','','',''],
    ['s2','无','','','','','','','','','','','','','','','','','','','','','','','','尚未引入'],
    ['s3','','','','','','','','','','','','','','','','','','','','','','','','','']
  ];
  const report={
    在用AI场景:rows,
    人员画像:[
      ['调研编号','批次','部门','科室','岗位','工号'],
      ['s1','','信息部','','法务顾问','001'],
      ['s2','','运营部','','运营专员','002']
    ]
  };
  const summary=adoptedSummary(report);
  assert.equal(summary.scenarios.length,2);
  assert.equal(summary.scenarioSurveys,1);
  assert.equal(summary.withUseCount,1);
  assert.equal(summary.noUseCount,1);
  assert.equal(summary.unknownCount,1);
  assert.equal(summary.adoptionRate,50);
  assert.equal(summary.agentCount,1);
  assert.equal(summary.skillCount,1);
  assert.equal(summary.hardwareCount,1);
  assert.equal(summary.embeddedCount,1);
  const html=adoptedAnalysis(report);
  assert.match(html,/已记录在用 AI 场景/);
  assert.match(html,/50%/);
  assert.match(html,/未采集 1/);
  assert.match(html,/合同审查/);
  assert.doesNotMatch(html,/API 接口|OA、合同系统/);
  assert.match(html,/是否为 Skill/);
  assert.doesNotMatch(adoptedAnalysis({在用AI场景:[rows[0]]}),/合同审查/);
});
