import test from 'node:test';
import assert from 'node:assert/strict';
import {describeDemand} from '../server/services/describe-demand.js';
import {sceneError,verified} from '../public/js/model.js';

const store={requireEditable(){},aggregate:()=>({
  profile:{name:'隐私姓名',employeeNo:'EMPSECRET'},
  activities:[
    {id:'a',included:true,name:'核对归档',description:'核对归档记录并形成差异清单',deliverable:'差异清单',monthlyCount:10,minutes:30},
    {id:'b',included:false,name:'排除活动'}
  ],
  form:{activities:[{id:'a',focus:true,sopStatus:'没有',pains:['人工核对耗时'],inputs:['归档记录'],actions:['提取缺失项'],outputs:['差异清单']}]}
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
      assert.equal(sent.关联活动.是否有SOP,'没有');
      assert.equal(sent.关联活动.交付物,'差异清单');
      assert.deepEqual(sent.关联活动.痛点,['人工核对耗时']);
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
test('V3 重点场景只校验四段描述与状态',()=>{
  const a={name:'更新状态',pains:['重复录入'],inputs:['工单记录'],actions:['生成更新建议'],outputs:['人工复核清单'],response:'自动生成'};
  assert.ok(verified(a));
  assert.equal(sceneError(a),'');
  assert.match(sceneError({...a,pains:[]}),/痛点描述/);
});
