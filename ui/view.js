'use strict'
const $=selector=>document.querySelector(selector)
const call=(type,p)=>window.monitor.call(type,p)
const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const number=v=>v==null?'—':Number(v).toLocaleString('ru-RU',{maximumFractionDigits:2})
let selected=[],results=[],comparison=false,sequence=0,workspacePage='monitor'
let noticeTimer,searchStatus='idle'
let selectionRequest=0,selectionChanges=0
function notice(text,timeout=0){
 clearTimeout(noticeTimer)
 $('#status').textContent=text
 if(timeout)noticeTimer=setTimeout(()=>{$('#status').textContent=''},timeout)
}
function renderTable(rows,compare){
  if(!rows.length)return '<p class="empty">'+(compare?'Отметьте товары в поиске, чтобы сравнить цены.':'Товары не найдены. Попробуйте другое название или бренд.')+'</p>'
  const labels=compare?['Выбран','Товар','Площадка','Фасовка','За упаковку','За 100 мл/г','К «Мидикаму»','Рейтинг']:['Выбрать','Товар','Площадка','Фасовка','За упаковку','Рейтинг']
  labels.push('Наблюдение')
  const chosen=new Set(selected.map(p=>p.id))
  const body=rows.map(p=>{
    const id=escapeHtml(p.id),name=escapeHtml(p.name)
    const cell=p.url?'<button class="link" data-open="'+id+'">'+name+'</button>':name
    const details=[p.brand,p.type].filter(Boolean).map(escapeHtml).join(' · ')
    const parts=['<input type="checkbox" aria-label="Выбрать '+name+'" data-id="'+id+'" '+(chosen.has(p.id)?'checked':'')+'>',cell+'<small>'+details+'</small>',escapeHtml(p.market),p.size?number(p.size)+' '+escapeHtml(p.unit):'—',p.price==null?'—':number(p.price)+' ₽']
    if(compare)parts.push(p.per100==null?'—':number(p.per100)+' ₽ / 100 '+escapeHtml(p.unit),escapeHtml(p.position)||'—')
    parts.push(number(p.rating))
    parts.push('<button data-transfer="'+id+'">В источники</button>')
    return '<tr>'+parts.map((v,i)=>'<td'+(i===4?' class="numeric"':'')+'>'+v+'</td>').join('')+'</tr>'
  }).join('')
  return '<div class="scroll"><table><thead><tr>'+labels.map(s=>'<th>'+s+'</th>').join('')+'</tr></thead><tbody>'+body+'</tbody></table></div>'
}
function draw(){
  $('#count').textContent=selected.length
  $('#workspace').hidden=!workspacePage
  $('#searchPage').hidden=!!workspacePage||comparison;$('#comparePage').hidden=!!workspacePage||!comparison
  $('#findTab').classList.toggle('active',!workspacePage&&!comparison);$('#compareTab').classList.toggle('active',!workspacePage&&comparison)
  document.querySelectorAll('nav [data-page]').forEach(b=>b.classList.toggle('active',b.dataset.page===workspacePage))
  $('#export').disabled=!selected.length
  $('#results').innerHTML=searchStatus==='complete'?renderTable(results,false):''
  $('#comparison').innerHTML=renderTable(selected,true)
}
async function search(){
  const ticket=++sequence,query=$('#query').value.trim()
  searchStatus='loading';results=[];draw();$('#found').textContent='Поиск…';$('#origin').textContent='';notice('')
  try{
    const rows=await call('search',{query})
    if(ticket!==sequence)return
    searchStatus='complete';results=rows;$('#found').textContent='Найдено: '+rows.length
    $('#origin').textContent='Данные из Excel и сохранённые карточки'
  }catch(e){if(ticket!==sequence)return;$('#found').textContent='Поиск не выполнен';notice(e.message)}
  draw()
}
async function refreshComparison(){
  if(selectionChanges)return
  const ticket=++selectionRequest
  const rows=await call('state')
  if(ticket!==selectionRequest)return
  selected=rows
  if(!workspacePage&&comparison)draw()
}
$('#searchForm').onsubmit=e=>{e.preventDefault();search()}
$('#findTab').onclick=()=>{workspacePage='';comparison=false;notice('');draw();$('#query').focus()}
$('#compareTab').onclick=async()=>{
  workspacePage='';comparison=true;notice('');draw()
  try{await refreshComparison()}catch(err){notice(err.message)}
}
document.addEventListener('change',async e=>{
  if(!e.target.matches('[data-id]'))return
  const box=e.target;box.disabled=true
  selectionChanges++;selectionRequest++
  try{selected=await call('choose',{id:box.dataset.id,add:box.checked});notice('')}
  catch(err){notice(err.message)}
  finally{selectionChanges--}
  draw()
})
document.addEventListener('click',async e=>{
  const link=e.target.closest('[data-open]');if(link)try{await call('open',{id:link.dataset.open})}catch(err){notice(err.message)}
})
$('#export').onclick=async()=>{
  $('#export').disabled=true
  try{const file=await call('export');if(file)notice('Сохранено: '+file)}catch(err){notice(err.message)}
  finally{$('#export').disabled=!selected.length}
}
refreshComparison().then(search).catch(e=>notice(e.message))
