import test from 'node:test';
import assert from 'node:assert/strict';
import {makeGraph} from '../public/js/cause-map.js';

test('同名活动按调研隔离，需求与方案可双向追踪',()=>{
 const list=['a','b','b'].map((sid,i)=>({sid,id:String(i),index:i+1,aid:'1',role:'顾问',activity:'核对',score:{root:'重复',cap:'检查',tech:'脚本',plan:'对账'}}));
 const [root]=makeGraph(list,{业务痛点:[[],['a','1','','重复录入'],['a','1','','重复录入'],['a','1','','易错']]});
 const [role,cap]=root.children;
 assert.deepEqual(role.children.map(a=>a.children[0].name),['未填报痛点','重复录入、易错']);
 assert.equal(cap.children[0].children.length,3);
 for(const a of role.children)for(const demand of a.children[0].children){
  assert.equal(cap.children[0].children.filter(plan=>plan.rows[0]===demand.rows[0]).length,1);
 }
});
