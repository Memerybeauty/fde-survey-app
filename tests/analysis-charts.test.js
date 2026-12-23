import test from 'node:test';
import assert from 'node:assert/strict';
import {distribution,matrix,detailChart} from '../public/js/analysis-charts.js';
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
