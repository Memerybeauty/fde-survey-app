import {esc} from './ui.js';
import {api} from './api.js';

const fields={title:'需求名称',problem:'现有流程、痛点和目标',input:'输入资料及来源',output:'输出成果及使用人',acceptance:'验收标准、预期收益与人工复核',sop:'是否有 SOP',riskLevel:'风险等级',riskNote:'风险说明'};
const reviews={role:'评估身份',name:'评估人',value:'应用价值（0–100）',feasibility:'实施可行性（0–100）',opinion:'评估意见',plan:'推进建议'};
const lists={role:['专家','领导'],sop:['有','有完整 SOP','有部分 SOP','没有','不确定'],riskLevel:['','高','中','低']};
function controls(labels,data,required){
  return Object.entries(labels).map(([k,label])=>{
    const attrs='class="input" name="'+k+'" '+(required.includes(k)?'required':'');
    const value=data[k]??'';
    const input=lists[k]?`<select ${attrs}>${lists[k].map(x=>`<option value="${x}" ${x===value?'selected':''}>${x||'待评估'}</option>`).join('')}</select>`:
      ['value','feasibility'].includes(k)?`<input ${attrs} type="number" min="0" max="100" value="${esc(value)}">`:
      `<textarea ${attrs} maxlength="4000" rows="${['title','name'].includes(k)?1:3}">${esc(value)}</textarea>`;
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
    <label><input type="checkbox" data-review> 录入领导或专家评估（修改描述或 SOP 后原评分留在历史中，需重新评估）</label>
    <fieldset disabled hidden class="editor-grid">${controls(reviews,{},Object.keys(reviews))}</fieldset>`}
    <footer><span role="alert"></span><button class="btn btn--primary" ${merge?'disabled':''}>${merge?'确认合并':'保存需求'}</button></footer></form>`;
  document.body.append(dialog);
  const form=dialog.querySelector('form'),error=form.querySelector('[role=alert]');
  const review=form.querySelector('[data-review]');
  if(review)review.onchange=()=>{
    const group=form.querySelector('fieldset');
    group.hidden=group.disabled=!review.checked;
  };
  form.querySelector('[data-close]').onclick=()=>dialog.close();
  dialog.onclose=()=>dialog.remove();
  const target=form.elements.namedItem('target');
  if(target)target.onchange=()=>{
    const choice=options[target.value],problem=form.querySelector('[data-problem]');
    problem.textContent=choice?.problem||'';
    problem.hidden=!problem.textContent;
    form.querySelector('footer button').disabled=!choice;
  };
  form.onsubmit=async event=>{
    event.preventDefault();
    const refs=(merge?[v,options[target.value]]:[v]).map(x=>({id:x.poolId||x.id,revision:x.revision}));
    const values=labels=>Object.fromEntries(Object.keys(labels).map(k=>[k,form.elements.namedItem(k).value.trim()]));
    const body=merge?{refs,attach:true}:{refs,data:values(fields)};
    if(review?.checked){
      body.review=values(reviews);
      for(const k of ['value','feasibility'])body.review[k]=Number(body.review[k]);
    }
    form.inert=true;
    error.textContent='正在保存…';
    try{
      await api.post(endpoint,body);
      dialog.close();
      await onSave();
    }catch(err){error.textContent=err.message}
    finally{form.inert=false}
  };
  dialog.showModal();
}
