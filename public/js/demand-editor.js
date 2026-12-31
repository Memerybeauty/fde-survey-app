import {esc} from './ui.js';
import {api} from './api.js';

const fields={title:'需求名称',problem:'现有流程、痛点和目标',input:'输入资料及来源',output:'输出成果及使用人',acceptance:'验收标准、预期收益与人工复核',sop:'是否有 SOP',riskLevel:'风险等级',riskNote:'风险说明'};
const reviews={value:'应用价值（0–100）',feasibility:'实施可行性（0–100）',opinion:'评估意见'};
const lists={sop:['有','有完整 SOP','有部分 SOP','没有','不确定'],riskLevel:['','高','中','低']};
function controls(labels,data,required){
  return Object.entries(labels).map(([k,label])=>{
    const attrs='class="input" name="'+k+'" '+(required.includes(k)?'required':'');
    const value=data[k]??'';
    const input=lists[k]?`<select ${attrs}>${lists[k].map(x=>`<option value="${x}" ${x===value?'selected':''}>${x||'待评估'}</option>`).join('')}</select>`:
      ['value','feasibility'].includes(k)?`<input ${attrs} type="number" min="0" max="100" value="${esc(value)}">`:
      `<textarea ${attrs} maxlength="4000" rows="${k==='title'?1:3}">${esc(value)}</textarea>`;
    return `<label class="field"><span>${label}</span>${input}</label>`;
  }).join('');
}

export function editDemand(v,info,scope,merge,onSave){
  const endpoint='/api/quick/demands?'+scope;
  const options=info.items.filter(x=>x.id!==v.id);
  const dialog=document.createElement('dialog');
  dialog.className='demand-editor';
  if(merge)dialog.classList.add('merge-editor');
  dialog.innerHTML=`<form><header class="spread"><h2>${merge?'合并到已有需求':'补充需求与评估'}</h2>
    <button type="button" class="btn btn--ghost" data-close>取消</button></header>
    ${merge?`<p>将「${esc(v.title)}」合并到</p>
    <label class="field"><select class="input" required name="target" aria-label="选择已有需求">
      <option value="">${options.length?'请选择已有需求':'当前范围没有其他需求'}</option>
      ${options.map((x,i)=>`<option value="${i}">#${x.index} · ${esc(x.title)} · ${esc(x.role)}</option>`).join('')}
    </select></label>
    <p data-problem hidden></p>
    <small>保留目标需求的描述和评分，当前内容归入其来源，不再单独统计。</small>`:
    `<div class="editor-grid">${controls(fields,v,['title'])}</div>
    <div class="spread"><small>AI 初评　应用价值 ${v.score?.aiValue??'—'}　实施可行性 ${v.score?.aiFeasibility??'—'}</small>
    ${v.review?'<button type="button" class="btn btn--ghost" data-restore>恢复 AI 评分</button>':''}</div>
    <div class="editor-grid review-fields">${controls(reviews,v.review||v.score||{},[])}</div>`}
    <footer><span role="alert"></span><button class="btn btn--primary" ${merge?'disabled':''}>${merge?'确认合并':'保存需求'}</button></footer></form>`;
  document.body.append(dialog);
  const form=dialog.querySelector('form'),error=form.querySelector('[role=alert]');
  const review=form.querySelector('.review-fields');
  let reviewEdited=false;
  if(review)review.oninput=()=>{reviewEdited=true};
  form.querySelector('[data-close]').onclick=()=>dialog.close();
  dialog.onclose=()=>dialog.remove();
  const target=form.elements.namedItem('target');
  if(target)target.onchange=()=>{
    const choice=options[target.value],problem=form.querySelector('[data-problem]');
    problem.textContent=choice?.problem||'';
    problem.hidden=!problem.textContent;
    form.querySelector('footer button').disabled=!choice;
  };
  const refs=(...items)=>items.map(x=>({id:x.poolId||x.id,revision:x.revision}));
  async function save(body){
    form.inert=true;
    error.textContent='正在保存…';
    try{
      await api.post(endpoint,body);
      dialog.close();
      await onSave();
    }catch(err){error.textContent=err.message}
    finally{form.inert=false}
  }
  const restore=form.querySelector('[data-restore]');
  if(restore)restore.onclick=()=>{
    if(confirm('恢复 AI 评分？人工评估保留在历史中，未保存的编辑将放弃。'))save({refs:refs(v),restore:true});
  };
  form.onsubmit=event=>{
    event.preventDefault();
    if(merge)return save({refs:refs(v,options[target.value]),attach:true});
    const values=labels=>Object.fromEntries(Object.keys(labels).map(k=>[k,form.elements.namedItem(k).value.trim()]));
    const body={refs:refs(v),data:values(fields)};
    if(reviewEdited){
      const input=values(reviews);
      if(Object.values(input).some(Boolean)){
        if(!Object.values(input).every(Boolean)){
          error.textContent='请填写两项评分和评估意见';
          return;
        }
        body.review={...input,value:Number(input.value),feasibility:Number(input.feasibility)};
      }else if(v.review){
        error.textContent='请填写两项评分和评估意见';
        return;
      }
    }
    if(v.review&&!body.review&&['title','problem','input','output','acceptance','sop'].some(k=>body.data[k]!==v[k])
      &&!confirm('需求描述或 SOP 已修改，原评估将保留在历史中。确认保存并稍后重新评估？'))return;
    save(body);
  };
  dialog.showModal();
}
