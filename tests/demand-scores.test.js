import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {scorer} from '../server/services/demand-scores.js';
import {distribution,matrix} from '../public/js/analysis-charts.js';

const report=()=>({AI机会评估:[[]],AI需求池:[[],
  ['private-id','activity','完整需求','核对订单','异常订单处理'],
  ['private-id','activity','待补齐','整理日报'],
  ['private-id',null,'待补齐','','','','','','','','']]});
test('自动评分仅发送业务字段，按内容缓存，并发去重，同分独立，空白不打分',async t=>{
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  let calls=0,payload='';
  const score=scorer(db,async(url,options)=>{
    calls++;
    payload=options.body;
    const rows=JSON.parse(JSON.parse(payload).messages[1].content);
    const scores=rows.map(({id})=>({id,value:60,feasibility:80,reason:'提供了明确的工作目标',confidence:'中'}));
    return {ok:true,json:async()=>({choices:[{message:{content:JSON.stringify({scores})}}]})};
  });
  const [result]=await Promise.all([score.evaluate(report(),'mock'),score.evaluate(report(),'mock')]);
  assert.equal(calls,1);
  assert.doesNotMatch(payload,/private-id|activity/);
  assert.equal(result.AI需求池.length,3);
  assert.equal(JSON.parse(JSON.parse(payload).messages[1].content).length,2);
  assert.deepEqual(distribution(result).map(r=>r.zone),[0,0]);
  assert.equal((matrix(result).match(/class="pool-dot/g)||[]).length,2);
  await score.evaluate(report(),'mock');
  assert.equal(calls,1);
  const revised=report();
  revised.AI需求池[1][3]='审核采购合同';
  await score.evaluate(revised,'mock');
  assert.equal(calls,2);
  assert.doesNotMatch(payload,/整理日报/);
});
test('评分异常不写入缓存，不虚构分数',async t=>{
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  const score=scorer(db,async()=>({ok:false}));
  const data=await score.evaluate(report(),'mock');
  assert.ok(distribution(data).every(r=>r.zone===4));
  assert.equal(db.prepare('SELECT count(*) AS n FROM demand_scores').get().n,0);
});
