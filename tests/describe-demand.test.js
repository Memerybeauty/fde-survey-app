import test from 'node:test';
import assert from 'node:assert/strict';
import {describeDemand} from '../server/services/describe-demand.js';
import {sceneError,verified} from '../public/js/model.js';

const store={requireEditable(){},aggregate:()=>({
  profile:{name:'隐私姓名',employeeNo:'EMPSECRET'},
  activities:[{id:'a',included:true,name:'核对归档',dataUsed:'归档记录',participant:'隐私姓名'},
    {id:'b',included:false,name:'排除活动'}],
  form:{activities:[{id:'a',focus:true,goal:'减少错误'}]}
})};
const draft={name:'归档助手',problem:'人工耗时',input:'归档记录',output:'异常列表',acceptance:'抽查十条'};
const response=data=>({ok:true,json:async()=>({choices:[{message:{content:JSON.stringify(data)}}]})});
test('只发送描述与指定活动，五项内容完全取自模型',async()=>{
  for (const activityId of ['a',null]) {
    const params={text:'请帮我整理归档',activityId};
    let sent;
    const result=await describeDemand(store,'id',params,{key:'mock',request:async(url,opts)=>{
      sent=JSON.parse(JSON.parse(opts.body).messages[1].content);
      return response({...draft,activityId:'b'});
    }});
    assert.equal(sent.描述,params.text);
    assert.doesNotMatch(JSON.stringify(sent),/隐私姓名|EMPSECRET|排除活动/);
    if (activityId) {
      assert.equal(sent.关联活动.目标,'减少错误');
      assert.equal(sent.关联活动.资料,'归档记录');
    } else assert.equal(sent.关联活动,null);
    assert.deepEqual(result,draft);
  }
});
test('空描述、无权关联、缺密钥、接口失败及缺字段均不生成本地替代内容',async()=>{
  const ask=(body,options)=>describeDemand(store,'id',body,options);
  const body={text:'整理数据'};
  await assert.rejects(ask({text:'  '}),{status:400});
  await assert.rejects(ask({...body,activityId:'b'}),{status:400});
  await assert.rejects(ask(body,{key:''}),{status:503});
  for(const result of [{ok:false},response({...draft,acceptance:' '}),response(null)])
    await assert.rejects(ask(body,{key:'mock',request:async()=>result}),{status:502});
});
test('自动生成的场景仍须补齐生产写入信息',()=>{
  const a={name:'更新状态',production:'是',response:'自动生成'};
  assert.ok(verified(a));
  assert.match(sceneError(a),/生产系统名称/);
});
