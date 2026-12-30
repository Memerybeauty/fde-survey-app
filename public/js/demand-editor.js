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
  const description=x=>Object.keys(fields).slice(1,5).map(k=>esc(x[k])).filter(Boolean).join(' · ');
  dialog.innerHTML=`<form><header class="spread"><h2>${merge?'聚合为新需求':'补充需求与评估'}</h2>
    <button type="button" class="btn btn--ghost" data-close>取消</button></header>
    ${merge?`<p>原需求保留历史。确认后仅新卡计入需求池，需重新评分。</p>
    <strong>${esc(v.title)}</strong><p>${description(v)}</p>
    <section class="merge-list">${options.map((x,i)=>`<label><input type="checkbox" data-source="${i}"> #${x.index}　${esc(x.title)} · ${esc(x.role)}<small>${description(x)}</small></label>`).join('')||'暂无可聚合的正式需求'}</section>
    <button type="button" class="btn btn--primary-soft" data-preview ${info.available?'':'disabled'}>AI 重写聚合草稿</button>
    <small>可手工编写。AI 会将所选描述发送到 DeepSeek，可能产生费用。</small>`:''}
    <div class="editor-grid">${controls(fields,merge?{sop:'不确定'}:v,merge?Object.keys(fields).slice(0,5):['title'])}</div>
    ${merge?'':`<label><input type="checkbox" data-review> 录入领导或专家评估（修改描述或 SOP 后原评分留在历史中，需重新评估）</label>
    <fieldset disabled hidden class="editor-grid">${controls(reviews,{},Object.keys(reviews))}</fieldset>`}
    <footer><span role="alert"></span><button class="btn btn--primary">${merge?'确认聚合并入池':'保存需求'}</button></footer></form>`;
  document.body.append(dialog);
  const form=dialog.querySelector('form'),error=form.querySelector('[role=alert]');
  const review=form.querySelector('[data-review]');
  if(review)review.onchange=()=>{
    const group=form.querySelector('fieldset');
    group.hidden=group.disabled=!review.checked;
  };
  form.querySelector('[data-close]').onclick=()=>dialog.close();
  dialog.onclose=()=>dialog.remove();
  const refs=()=>[v,...Array.from(form.querySelectorAll('[data-source]:checked'),el=>options[el.dataset.source])].map(x=>({id:x.poolId||x.id,revision:x.revision}));
  async function send(preview){
    const sources=refs();
    if(merge&&sources.length<2){error.textContent='请勾选要一起聚合的需求';return}
    const values=labels=>Object.fromEntries(Object.keys(labels).map(k=>[k,form.elements.namedItem(k).value.trim()]));
    const body={refs:sources,preview,data:values(fields)};
    if(review?.checked){
      body.review=values(reviews);
      for(const k of ['value','feasibility'])body.review[k]=Number(body.review[k]);
    }
    if(preview&&!confirm('发送所选需求描述至 DeepSeek 并覆盖当前草稿？'))return;
    if(merge&&!preview&&!confirm('已核对所有来源并确认创建这条聚合需求？'))return;
    form.inert=true;
    error.textContent=preview?'正在生成聚合描述…':'正在保存…';
    try{
      const result=await api.post(endpoint,body);
      if(preview){
        for(const [k,text] of Object.entries(result))form.elements.namedItem(k).value=text;
        error.textContent='草稿已生成，请核对后确认。';
      }else{
        dialog.close();
        await onSave();
      }
    }catch(err){error.textContent=err.message}
    finally{form.inert=false}
  }
  if(merge)form.querySelector('[data-preview]').onclick=()=>send(true);
  form.onsubmit=event=>{event.preventDefault();send(false)};
  dialog.showModal();
}
