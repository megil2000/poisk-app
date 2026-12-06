'use strict'
let workspaceState,working=false
const wcall=(name,data)=>call('watch:'+name,data)
const safe=escapeHtml
const get=(rows,id)=>rows.find(r=>r.id===id)
const dt=value=>value?new Date(value).toLocaleString('ru-RU'):'—'
const btn=(action,text,id='',primary=false)=>'<button type="button" data-work="'+action+'" data-key="'+safe(id)+'" class="'+(primary?'primary':'')+'">'+safe(text)+'</button>'
const field=(label,content)=>'<label>'+label+content+'</label>'
const input=(name,value='',type='text',extra='')=>'<input type="'+type+'" name="'+name+'" value="'+safe(value)+'" '+extra+'>'
const select=(name,rows,current)=>'<select name="'+name+'">'+rows.map(([id,text])=>'<option value="'+safe(id)+'" '+(id===current?'selected':'')+'>'+safe(text)+'</option>').join('')+'</select>'
const group=(title,body)=>'<section class="block"><h2>'+title+'</h2>'+body+'</section>'
const empty=text=>'<p class="empty">'+safe(text)+'</p>'
const packageText=o=>o&&o.net!=null?number(o.count||1)+' × '+number(o.net)+' '+safe(o.unit)+(o.configuration?' · '+safe(o.configuration):''):'неизвестна'
const sourceButton=(src)=>btn(src.demo?'demoSource':'sourceLink',src.demo?'Учебная карточка':'Открыть источник ↗',src.demo?src.id:src.url)
function grid(heads,rows){
 return rows.length?'<div class="scroll"><table><thead><tr>'+heads.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>':empty('Записей пока нет.')
}
function popup(title,body){const d=$('#detail');d.innerHTML='<div class="line"><h2>'+safe(title)+'</h2>'+btn('close','Закрыть')+'</div>'+body+'<p class="error" role="alert"></p>';if(!d.open)d.showModal()}
function ownOptions(){return workspaceState.own_products.filter(x=>!x.archived).map(x=>[x.id,x.name])}
function monitoringCard(s,row){
 const match=get(s.matches,row.match)
 const paused=row.status==='приостановлено'
 const last=row.last
 const price=last?number(last.price)+' '+safe(last.currency):'—'
 const relative=row.diff==null?(paused?'На проверке':'Нет сравнения'):row.diff===0?'Такая же':(row.diff>0?'Дороже на ':'Дешевле на ')+number(Math.abs(row.diff))+' %'
 const receipt=row.outOfStock?'Товара нет в наличии':safe(row.receipt)
 const check=paused?btn('inspect','Проверить пару',match.id,true):''
 return `<article class="watch-card ${paused?'needs-review':''}">
   <div class="watch-top"><small>${safe(row.channel)}</small><span class="pair-status ${paused?'paused':'confirmed'}">${safe(row.status)}</span></div>
   <h3>${safe(row.rival)}</h3><small>Сравнение с «${safe(row.own)}»</small>
   <div class="watch-price"><div><small>Цена упаковки</small><b>${price}</b></div><div><small>К моей цене за ${safe(row.unit||'единицу')}</small><strong>${relative}</strong></div></div>
   <p>${packageText(last)} · ${row.price==null?'Удельная цена неизвестна':number(row.price)+' ₽/'+safe(row.unit)}</p>
   <small>Проверка · ${dt(row.time)} · ${receipt}</small>
   ${last?.manual?'<small>Цена введена вручную · '+dt(last.time)+'</small>':row.receipt==='недоступен'&&last?'<small>Последняя цена от '+dt(last.time)+'</small>':''}
   <div class="watch-actions">${check}${btn('history','История',match.rival)}${btn('observation','Ввести цену',match.id)}${btn('removeMatch','Удалить пару',match.id)}</div>
 </article>`
}

function monitoring(s){
 const totals=[
   ['Пар в мониторинге',s.rows.length],
   ['Ждут подтверждения',s.matches.filter(m=>m.status==='предложено').length],
   ['На паузе',s.rows.filter(r=>r.status==='приостановлено').length],
   ['Пар без связи с сайтом',s.rows.filter(r=>r.receipt==='недоступен'&&!r.outOfStock).length]
 ]
 const schedule=s.settings.minutes?'Автосбор каждые '+s.settings.minutes+' мин':'Сбор вручную'
 return `<section class="monitor-overview"><div class="overview-heading"><h1>Мониторинг конкурентов</h1>
   <div>${btn('collect','Обновить сейчас','',true)} ${btn('report','В Excel')}</div></div>
   <dl class="overview-totals">${totals.map(([label,n])=>'<div><dt>'+label+'</dt><dd>'+n+'</dd></div>').join('')}</dl></section>
   <div class="line"><h2>Наблюдаемые пары</h2>${btn('settings','Правило и настройки')}</div>
   <p class="watch-rule">${schedule} · Порог изменения цены ${number(s.attention_rules[0].threshold)} %</p>
   ${s.rows.length?'<div class="watch-grid">'+s.rows.map(r=>monitoringCard(s,r)).join('')+'</div>':empty('Откройте «Источники и пары» и подтвердите пару для мониторинга.')}`
}
const discoveryDrafts=new Map()
function rememberDiscovery(form){
 discoveryDrafts.set(form.dataset.profile,Object.fromEntries(new FormData(form)))
}
document.addEventListener('input',event=>{
 const form=event.target.form
 if(form?.id==='discovery')rememberDiscovery(form)
})

function discoveryForm(s){
 const owns=ownOptions()
 if(!owns.length)return empty('Добавьте свой товар в ассортимент.')
 const profile=s.settings.demo?'demo':'work'
 const last=s.lastDiscovery
 const draft=discoveryDrafts.get(profile)||(last?{own:last.own,coverage:last.coverage,query:last.inputQuery??last.query,web:last.web}:{})
 const coverage=[
   ['regional','FarPost, магазины Владивостока, Ozon и Wildberries'],
   ['farpost','Только FarPost'],['shops','Только региональные магазины'],
   ['marketplaces','Только Ozon и Wildberries'],['catalog','Каталог приложения']
 ]
 const web=s.settings.hasWebSearch
   ? '<label class="inline"><input type="checkbox" name="web" '+(draft.web?'checked':'')+'> Дополнить каталог приложения веб-поиском</label>'
   : ''
 return '<form id="discovery" class="wrap discovery-form" data-profile="'+profile+'">'+
   field('Свой товар',select('own',owns,draft.own))+
   field('Где искать',select('coverage',coverage,draft.coverage))+
   field('Запрос',input('query',draft.query,'search','placeholder="По описанию товара"'))+
   web+'<button class="primary">Найти аналоги</button></form>'
}

function availableOwnProducts(s,offerId){
 const rivals=new Set(s.competitor_products.filter(r=>r.offer===offerId).map(r=>r.id))
 const linked=new Set(s.matches.filter(m=>rivals.has(m.rival)).map(m=>m.own))
 return ownOptions().filter(([own])=>!linked.has(own))
}

function sourceCards(s,offers){
 if(!offers.length)return empty('Запустите поиск выше или добавьте ссылку на карточку конкурента.')
 return '<div class="source-cards">'+offers.map(offer=>{
   const available=availableOwnProducts(s,offer.id).length>0
   const open=offer.demo?btn('sampleOffer','Учебная карточка',offer.id):sourceButton(offer)
   const action=offer.approved
     ? (available?btn('proposal','Подобрать пару',offer.id):'')
     : btn('approve','Подтвердить источник',offer.id)
   const status=offer.approved?'Источник подтверждён':'Требует проверки'
   return '<article class="source-card"><small>'+safe(offer.market||offer.channel)+'</small>'+
     '<h3>'+safe(offer.name)+'</h3><span class="pair-status '+(offer.approved?'confirmed':'paused')+'">'+status+'</span>'+
     '<small>'+safe(offer.discoveredBy||offer.origin||'Добавлен пользователем')+'</small>'+
     '<div class="card-actions">'+open+action+'</div></article>'
 }).join('')+'</div>'
}

function review(s){
 const saved=s.offers.slice().reverse()
 let sources
 if(s.lastDiscovery){
   const byId=new Map(saved.map(o=>[o.id,o]))
   const results=s.lastDiscovery.offerIds.map(id=>byId.get(id)).filter(Boolean)
   const ids=new Set(s.lastDiscovery.offerIds)
   const previous=saved.filter(o=>!ids.has(o.id))
   const coverageNames={farpost:'FarPost',shops:'региональные магазины',marketplaces:'маркетплейсы',regional:'все площадки',catalog:'каталог'}
   sources=group('Результаты · '+safe(coverageNames[s.lastDiscovery.coverage]||'поиск')+' · «'+safe(s.lastDiscovery.query)+'»',
     results.length?sourceCards(s,results):empty('По этому запросу карточек нет.'))
   if(previous.length)sources+='<details class="search-report"><summary>Другие сохранённые карточки ('+previous.length+')</summary>'+sourceCards(s,previous)+'</details>'
 }else sources=group('Сохранённые карточки',sourceCards(s,saved))
 const reports=s.regionalReports||[]
 const diagnostics=reports.length?'<details class="search-report"><summary>Как прошёл поиск по площадкам</summary>'+
   grid(['Площадка','Результат',''],reports.map(r=>[safe(r.name),safe(r.status),btn('sourceLink','Открыть на сайте ↗',r.url)]))+'</details>':''
 const pairs=grid(['Мой товар','Аналог','Статус','Уверенность','Проверка'],s.matches.slice().reverse().map(m=>[
   safe(get(s.own_products,m.own).name),safe(get(s.competitor_products,m.rival).name),safe(m.status),
   number(m.confidence)+' %'+(m.confidence<75?' · спорная':''),btn('inspect','Проверить пару',m.id)]))
 return '<div class="line"><h1>Источники и пары</h1>'+btn('manual','Добавить ссылку')+'</div>'+
   discoveryForm(s)+'<p class="search-mode">'+(s.settings.hasAI?'Подбор с ИИ':'Локальный подбор')+'</p>'+
   diagnostics+sources+group('Пары для сравнения',pairs)
}
function assortment(s){return '<div class="line"><h1>Мой ассортимент</h1>'+btn('product','Добавить товар','',true)+'</div>'+grid(['Название','Описание','Цена упаковки','Фасовка',''],s.own_products.filter(p=>!p.archived).map(p=>[safe(p.name),safe(p.description)||'—',p.min?number(p.min)+'–'+number(p.max)+' ₽':'—',packageText(p)+(p.assumption?'<small>Допущение</small>':''),btn('product','Изменить',p.id)+' '+btn('removeProduct','Удалить',p.id)]))}
function eventInfo(s,e){
 const rival=get(s.competitor_products,e.rival),src=get(s.sources,rival.source),current=get(s.price_snapshots,e.snapshot),prior=get(s.price_snapshots,e.previous)||s.price_snapshots.filter(a=>a.rival===e.rival&&a.status==='получено'&&a.time<e.time).at(-1)
 const describe=x=>{
   if(x?.status!=='получено')return 'нет цены'
   const currency=x.currency==='RUB'?'₽':safe(x.currency)
   const converted=x.currency!=='RUB'&&x.packRub!=null?' ('+number(x.packRub)+' ₽)':''
   return number(x.price)+' '+currency+converted+' · '+packageText(x)
 }
 return {rival,src,text:describe(prior)+' → '+describe(current)}
}
function currentComparisons(s,rival){
 const rows=s.rows.filter(row=>get(s.matches,row.match).rival===rival&&row.diff!=null)
 return rows.map(row=>{
   const unit=' ₽/'+safe(row.unit)
   return '<div><b>'+safe(row.own)+'</b> '+number(row.baseline)+unit+(row.assumption?' (допущение)':'')+
     '<br>Конкурент '+number(row.price)+unit+' ('+(row.diff>0?'+':'')+number(row.diff)+' %)</div>'
 }).join('')||'—'
}
function changes(s){
 const latest=s.ai_summaries.at(-1)
 const digest=latest?'<small>'+safe(latest.provider)+' · '+dt(latest.time)+'</small><p class="lines">'+safe(latest.body)+'</p>'+[...new Set(latest.events.map(id=>get(s.change_events,id)?.rival).filter(Boolean))].map(id=>{const r=get(s.competitor_products,id),src=get(s.sources,r.source);return btn(src.demo?'demoSource':'sourceLink',r.name+' ↗',src.demo?src.id:src.url)}).join(' '):empty('Сформируйте сводку по зарегистрированным изменениям.')
 const events=grid(['Событие','Товар','Основание','Сравнение сейчас','Источник','Решение'],s.change_events.slice().reverse().map(e=>{
 const {rival,src,text}=eventInfo(s,e),decision=s.decisions.filter(d=>d.event===e.id).at(-1)
 return [safe(e.type)+(e.pct==null?'':' '+number(e.pct)+' %')+'<small>'+dt(e.time)+'</small>',safe(rival.name),text,currentComparisons(s,rival.id),sourceButton(src),(decision?safe(decision.choice)+'<small>'+safe(decision.comment)+'</small>':'')+btn('decide','Записать решение',e.id)]
 }))
 return '<div class="line"><h1>Сводка изменений</h1>'+btn('summary','Сформировать сводку','',true)+'</div>'+group('Последняя сводка',digest)+group('Изменения и основания',events)+group('Журнал решений',grid(['Время','Товар','Решение','Комментарий'],s.decisions.slice().reverse().map(d=>[dt(d.time),safe(eventInfo(s,get(s.change_events,d.event)).rival.name),safe(d.choice),safe(d.comment)])))
}
function renderWorkspace(){
 if(!workspaceState||!workspacePage)return
 const s=workspaceState
 $('#workspace').innerHTML='<div class="profile"><b>Аква-Порт</b><span>'+ (s.settings.demo?'Демонстрационный профиль':'Рабочий профиль')+'</span>'+btn('switch',s.settings.demo?'Открыть рабочий профиль':'Открыть демо')+'</div>'+({monitor:monitoring,review,assortment,changes})[workspacePage](s)
}
function priceChart(shots,label,value,changed){
 const values=shots.map(value)
 const prices=values.filter(Number.isFinite)
 if(!prices.length)return ''
 const peak=prices.reduce((a,b)=>Math.max(a,b),0)||1
 const from=Date.parse(shots[0].time),to=Date.parse(shots.at(-1).time)
 let line='',dots='',connected=false
 shots.forEach((shot,i)=>{
   const price=values[i]
   if(!Number.isFinite(price)){connected=false;return}
   const x=to===from?330:64+570*(Date.parse(shot.time)-from)/(to-from)
   const y=95-78*price/peak
   line+=(connected?' L':' M')+x+' '+y
   connected=true
   const change=changed.has(shot.id)
   dots+='<circle cx="'+x+'" cy="'+y+'" r="'+(change?5:3)+'" fill="'+(change?'#a95312':'#205b43')+'"><title>'+
     dt(shot.time)+' · '+number(price)+' ₽'+(change?' · смена фасовки':'')+'</title></circle>'
 })
 return '<figure class="history-chart"><figcaption>'+safe(label)+'</figcaption><svg viewBox="0 0 650 108" role="img" aria-label="'+safe(label)+'">'+
   '<path d="M64 17 H634 M64 95 H634" stroke="#d4dfd5"/><text x="58" y="21" text-anchor="end">'+number(peak)+'</text><text x="58" y="99" text-anchor="end">0</text>'+
   '<path d="'+line+'" fill="none" stroke="#205b43" stroke-width="2"/>'+dots+'</svg><small>'+dt(shots[0].time)+' — '+dt(shots.at(-1).time)+'</small></figure>'
}
function historyTable(id){
 const s=workspaceState
 const shots=s.price_snapshots.filter(x=>x.rival===id).sort((a,b)=>Date.parse(a.time)-Date.parse(b.time))
 const changed=new Set(s.change_events.filter(e=>e.rival===id&&e.type==='Фасовка изменилась').map(e=>e.snapshot))
 const units=new Set(shots.filter(x=>x.baseUnit).map(x=>x.baseUnit))
 let charts=priceChart(shots,'Цена упаковки, ₽',x=>x.packRub,changed)
 for(const unit of units){
   const label={л:'100 мл',кг:'100 г',шт:'1 шт'}[unit]
   charts+=priceChart(shots,'Цена за '+label+', ₽',x=>x.baseUnit===unit?x.unitPrice/(unit==='шт'?1:10):null,changed)
 }
 const rival=get(s.competitor_products,id),src=get(s.sources,rival.source)
 return charts+(changed.size?'<p>Оранжевая точка — смена фасовки или комплектации.</p>':'')+
   (src.demo?'':sourceButton(src))+grid(['Время','Цена','Фасовка','Состояние'],shots.reverse().map(x=>[
     dt(x.time),x.price==null?'—':number(x.price)+' '+safe(x.currency),packageText(x),x.manual?'Введено вручную':safe(x.status)]))
}
function showObservation(id){
 const s=workspaceState,m=get(s.matches,id),r=get(s.competitor_products,m.rival),src=get(s.sources,r.source)
 const last=s.price_snapshots.findLast(x=>x.rival===r.id&&x.status==='получено')||{}
 const options=items=>items.map(x=>[x,x])
 const decimal='required min="0" step="any"'
 popup('Ввести цену · '+r.name,sourceButton(src)+'<form id="observation">'+input('match',id,'hidden')+
   field('Цена упаковки',input('price','','number',decimal))+
   field('Валюта',select('currency',options(Object.keys(s.settings.rates)),last.currency||'RUB'))+
   field('Нетто одной единицы',input('net',last.net,'number',decimal))+
   field('Единица',select('unit',options(['мл','л','г','кг','шт']),last.unit||'мл'))+
   field('Количество в упаковке',input('count',last.count||1,'number','min="1" step="1" required'))+
   field('Комплектация',input('configuration',last.configuration))+saveButton('Сохранить наблюдение')+'</form>')
}
function inspect(id){
 const s=workspaceState,m=get(s.matches,id),r=get(s.competitor_products,m.rival),own=get(s.own_products,m.own),src=get(s.sources,r.source),last=s.price_snapshots.filter(x=>x.rival===r.id&&x.status==='получено').at(-1)
 popup('Проверка сопоставимости','<p><b>'+safe(own.name)+' ⇄ '+safe(r.name)+'</b></p>'+grid(['Признак','Свой товар','Аналог'],[['Описание',safe(own.description)||'—',safe(get(s.offers,r.offer)?.type)||'Неизвестно'],['Фасовка',packageText(own)+(own.assumption?' (допущение)':''),packageText(last)],['Цена за упаковку',own.min?number(own.min)+'–'+number(own.max)+' ₽':'—',last?number(last.price)+' '+safe(last.currency):'—'],['Условия продажи','—',safe(get(s.offers,r.offer)?.note)||'Неизвестно']])+'<p>'+safe(m.method||(src.demo?'Учебная оценка':'Оценка пары'))+' · близость '+m.closeness+' %, уверенность '+m.confidence+' %</p><p>'+safe(m.reason)+' '+safe(m.difference)+'</p>'+(m.pauseReason?'<p class="alert">'+safe(m.pauseReason)+'. Ранее: '+packageText(m.approvedPack)+'</p>':'')+sourceButton(src)+'<p>'+btn('accept',m.status==='приостановлено'?'Подтвердить повторно':'Подтвердить для мониторинга',id,true)+' '+btn('reject','Отклонить',id)+' '+btn('pause','Приостановить',id)+'</p>')
}
async function mutate(name,p,msg){
 workspaceState=await wcall(name,p)
 if($('#detail').open)$('#detail').close()
 renderWorkspace();notice(workspaceState.message||msg||'Сохранено',4000)
}
async function perform(fn){
 if(working)return
 working=true
 try{await fn()}catch(err){const msg=err.message.replace(/^.*?Error: /,'');if($('#detail').open)$('#detail .error').textContent=msg;else notice(msg)}
 finally{working=false}
}
function saveButton(label){return '<button class="primary">'+label+'</button>'}
function showProduct(id){
 const p=get(workspaceState.own_products,id)||{unit:'мл',count:1}
 popup('Карточка ассортимента','<form id="ownForm">'+input('id',p.id,'hidden')+field('Название',input('name',p.name,'text','required'))+field('Описание и назначение',input('description',p.description))+field('Цена от, ₽',input('min',p.min,'number','min="0.01" step="any"'))+field('Цена до, ₽',input('max',p.max,'number','min="0.01" step="any"'))+field('Нетто одной единицы',input('net',p.net,'number','min="0.001" step="any"'))+field('Единица',select('unit',['мл','л','г','кг','шт'].map(u=>[u,u]),p.unit))+field('Количество',input('count',p.count,'number','min="1" required'))+'<label class="inline"><input type="checkbox" name="assumption" '+(p.assumption?'checked':'')+'> Фасовка — допущение</label>'+saveButton('Сохранить товар')+'</form>')
}
function showSettings(){
 const s=workspaceState
 popup('Правило внимания и настройки','<form id="watchSettings">'+field('Изменение удельной цены от, %',input('threshold',s.attention_rules[0].threshold,'number','min="0" max="1000" step="any" required'))+field('Интервал автосбора в минутах (0 — вручную)',input('minutes',s.settings.minutes,'number','min="0" max="1440" required'))+field('₽ за USD',input('usd',s.settings.rates.USD,'number','min="0.001" step="any" required'))+field('₽ за CNY',input('cny',s.settings.rates.CNY,'number','min="0.001" step="any" required'))+field('Провайдер ИИ',select('provider',s.settings.providers.map(n=>[n,n])))+'<label><span id="keyLabel"></span>'+input('key','','password','autocomplete="off"')+'</label><div id="gigaOptions">'+field('Scope проекта',select('scope',['GIGACHAT_API_PERS','GIGACHAT_API_B2B','GIGACHAT_API_CORP'].map(x=>[x,x]),s.settings.gigaScope))+btn('testGiga','Проверить подключение')+'<small role="status" id="gigaStatus"></small></div>'+saveButton('Сохранить настройки')+'</form>')
 const form=$('#watchSettings')
 const showProvider=()=>{
   const name=form.elements.provider.value
   $('#keyLabel').textContent=(name==='GigaChat'?'Authorization key':'Ключ API')+' · '+(s.settings.configured[name]?'ключ задан':'введите ключ')
   $('#gigaOptions').hidden=name!=='GigaChat'
   $('#gigaStatus').textContent=''
 }
 form.elements.provider.onchange=()=>{form.elements.key.value='';showProvider()}
 showProvider()
}
document.addEventListener('click',e=>{
 const page=e.target.closest('nav [data-page]')
 if(page){workspacePage=page.dataset.page;notice('');draw();renderWorkspace();return}
 const b=e.target.closest('[data-work],[data-transfer]');if(!b)return
 perform(async()=>{
 const id=b.dataset.key,s=workspaceState
 if(b.dataset.transfer){
 const o=[...results,...selected].find(x=>x.id===b.dataset.transfer)
 await mutate('offer',{offer:{...o,channel:s.channels.includes(o.market)?o.market:s.channels[0]}},'Источник добавлен для проверки')
 workspacePage='review';draw();renderWorkspace();return
 }
 switch(b.dataset.work){
 case 'close':$('#detail').close();break
 case 'sourceLink':await wcall('link',{url:id});break
 case 'demoSource':{const r=s.competitor_products.find(r=>r.source===id);popup('Учебный источник',r?historyTable(r.id):'Демонстрационная карточка');break}
 case 'sampleOffer':{const o=get(s.offers,id);popup(o.name,'<p>Учебная карточка · '+safe(o.market)+'</p><p>'+number(o.price)+' ₽ · '+number(o.size)+' '+safe(o.unit)+'</p>');break}
 case 'history':popup('История · '+get(s.competitor_products,id).name,historyTable(id));break
 case 'observation':showObservation(id);break
 case 'inspect':inspect(id);break
 case 'removeMatch':{
   const row=s.rows.find(item=>item.match===id)
   popup('Удалить пару из мониторинга?', '<p>«'+safe(row.own)+'» и «'+safe(row.rival)+'».</p><p>Мониторинг этой пары прекратится. История цен и решения сохранятся.</p>'+btn('close','Отмена')+' '+btn('deleteMatch','Удалить пару',id,true))
   break
 }
 case 'deleteMatch':await mutate('deleteMatch',{id},'Пара удалена из мониторинга');break
 case 'product':showProduct(id);break
 case 'removeProduct':
   popup('Удалить «'+get(s.own_products,id).name+'» из ассортимента?', '<p>Мониторинг пар этого товара прекратится. История цен и решения сохранятся.</p>'+btn('close','Отмена')+' '+btn('archiveProduct','Удалить товар',id,true))
   break
 case 'archiveProduct':{
   const profile=s.settings.demo?'demo':'work'
   await mutate('archiveProduct',{id},'Товар удалён из ассортимента')
   if(discoveryDrafts.get(profile)?.own===id)discoveryDrafts.delete(profile)
   break
 }
 case 'settings':showSettings();break
 case 'testGiga':{
   const form=$('#watchSettings')
   $('#detail .error').textContent=''
   $('#gigaStatus').textContent='Проверяем доступ…'
   try{$('#gigaStatus').textContent=await wcall('checkGiga',{scope:form.elements.scope.value,key:form.elements.key.value})}
   catch(err){$('#gigaStatus').textContent='';throw err}
   break
 }
 case 'switch':await mutate('switch',{},'Профиль открыт');break
 case 'collect':notice('Проверяем подтверждённые позиции…');await mutate('collect',{},'Проверка завершена');break
 case 'summary':notice('Готовим сводку…');await mutate('summary',{},'Сводка сохранена');break
 case 'report':{const file=await wcall('report');if(file)notice('Сохранено: '+file);break}
 case 'manual':popup('Новый источник','<form id="manualSource">'+field('Название товара или магазина',input('name','','text','required'))+field('Ссылка на карточку товара',input('url','','url','required placeholder="https://…"'))+field('Канал',select('channel',s.channels.map(c=>[c,c])))+saveButton('Добавить для проверки')+'</form>');break
 case 'approve':await mutate('approve',{id},'Источник подтверждён. Теперь можно подобрать пару.');break
 case 'proposal':{
   const options=availableOwnProducts(s,id)
   if(!options.length)throw Error('Все доступные товары уже сопоставлены')
   const own=s.lastDiscovery?.offerIds.includes(id)?s.lastDiscovery.own:undefined
   popup('Подобрать аналог','<form id="suggestPair">'+input('id',id,'hidden')+field('Собственный товар',select('own',options,own))+saveButton('Предложить соответствие')+'</form>');break
 }
 case 'accept':case 'reject':case 'pause':await mutate('match',{id,status:{accept:'подтверждено',reject:'отклонено',pause:'приостановлено'}[b.dataset.work]},'Статус пары сохранён');break
 case 'decide':popup('Решение по изменению','<form id="decision">'+input('event',id,'hidden')+field('Решение',select('choice',['оставить','уточнить','пересмотреть'].map(n=>[n,n])))+field('Основание решения','<textarea name="comment" required></textarea>')+saveButton('Записать решение')+'</form>');break
 }
 })
})
document.addEventListener('submit',e=>{
 const f=e.target
 if(f.id==='searchForm')return
 e.preventDefault()
 perform(async()=>{
 const p=Object.fromEntries(new FormData(f))
 switch(f.getAttribute('id')){
 case 'discovery':{
   rememberDiscovery(f)
   const submit=f.querySelector('button.primary')
   submit.disabled=true;submit.textContent='Идёт поиск…'
   try{await mutate('discover',p,'Поиск завершён')}
   finally{submit.disabled=false;submit.textContent='Найти аналоги'}
   break
 }
 case 'observation':
   for(const key of ['price','net','count'])p[key]=Number(p[key])
   await mutate('observation',p,'Цена сохранена в истории');break
 case 'manualSource':await mutate('offer',{offer:{...p,manual:true}});break
 case 'suggestPair':await mutate('propose',p,'Пара предложена. Откройте её для проверки.');break
 case 'decision':await mutate('decision',p);break
 case 'ownForm':for(const key of ['min','max','net','count'])p[key]=p[key]===''?null:Number(p[key]);await mutate('product',p);break
 case 'watchSettings':for(const key of ['minutes','threshold','usd','cny'])p[key]=Number(p[key]);await mutate('settings',p);break
 }
 })
})
async function refreshWorkspace(){
 workspaceState=await wcall('view')
 if(!$('#detail').open&&!document.activeElement?.closest('form')){
   if(!workspacePage&&comparison)await refreshComparison()
   else renderWorkspace()
 }
}
window.monitor.onRefresh(()=>refreshWorkspace().catch(e=>notice(e.message)))
refreshWorkspace().catch(e=>notice(e.message))
