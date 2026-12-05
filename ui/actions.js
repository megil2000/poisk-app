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
function monitoring(s){
 const pending=s.matches.filter(m=>m.status==='предложено').length
 const blocked=s.rows.filter(r=>r.status==='приостановлено').length
 const missing=s.rows.filter(r=>r.receipt==='недоступен').length
 const table=grid(['Мой товар / аналог','Канал','Цена упаковки','Цена / единица','К моей цене','Состояние','Проверка'],s.rows.map(r=>{
 const m=get(s.matches,r.match),last=r.last
 return ['<b>'+safe(r.own)+'</b><br>'+safe(r.rival),safe(r.channel),last?number(last.price)+' '+safe(last.currency)+'<small>'+packageText(last)+'</small>':'—',r.price==null?'—':number(r.price)+' ₽/'+r.unit,r.diff==null?'—':number(r.diff)+' %','<strong>'+safe(r.status)+'</strong><small>'+safe(r.receipt)+'</small>'+(r.status==='приостановлено'?btn('inspect','Проверить пару',m.id):''),dt(r.time)+(r.receipt==='недоступен'&&last?'<small>Последняя цена от '+dt(last.time)+'</small>':'')+btn('history','История',m.rival)]
 }))
 return '<div class="line"><h1>Мониторинг конкурентов</h1><div>'+btn('collect','Обновить сейчас','',true)+' '+btn('report','В Excel')+'</div></div><div class="metrics">'+[['Требуют подтверждения',pending],['На паузе',blocked],['Источник недоступен',missing]].map(([label,n])=>'<div><small>'+label+'</small><b>'+n+'</b></div>').join('')+'</div>'+group('Наблюдаемые пары',table)+'<div class="line"><p>Порог '+number(s.attention_rules[0].threshold)+' %. '+(s.settings.minutes?'Автосбор каждые '+s.settings.minutes+' мин при открытом приложении.':'Сбор вручную.')+'</p>'+btn('settings','Правило и настройки')+'</div>'
}
function review(s){
 const owns=ownOptions()
 const discovery=owns.length?'<form id="discovery" class="wrap">'+field('Свой товар',select('own',owns))+field('Где искать',select('coverage',[['regional','FarPost, магазины Владивостока, Ozon и Wildberries'],['farpost','Только FarPost'],['shops','Только региональные магазины'],['marketplaces','Только Ozon и Wildberries'],['catalog','Каталог приложения']]))+field('Запрос',input('query','','search','placeholder="По описанию товара"'))+(s.settings.hasWebSearch?'<label class="inline"><input type="checkbox" name="web"> Дополнить каталог приложения веб-поиском</label>':'')+'<button class="primary">Найти аналоги и источники</button></form>':empty('Добавьте свой товар в ассортимент.')
 const offers=grid(['Возможный конкурент','Источник','Основание','Действие'],s.offers.slice().reverse().map(o=>[safe(o.name)+'<small>'+safe(o.market||o.channel)+'</small>',o.demo?btn('sampleOffer','Учебная карточка',o.id):sourceButton(o),safe(o.discoveredBy||o.origin||'Добавлен пользователем'),o.approved?btn('proposal','Подобрать пару',o.id):btn('approve','Подтвердить источник',o.id)]))
 const pairs=grid(['Мой товар','Аналог','Статус','Уверенность','Проверка'],s.matches.slice().reverse().map(m=>[safe(get(s.own_products,m.own).name),safe(get(s.competitor_products,m.rival).name),safe(m.status),number(m.confidence)+' %'+(m.confidence<75?' · спорная':''),btn('inspect','Открыть пару',m.id)]))
 return '<div class="line"><h1>Источники и пары</h1>'+btn('manual','Добавить ссылку')+'</div>'+discovery+(s.regionalReports?.length?grid(['Площадка','Последний поиск',''],s.regionalReports.map(r=>[safe(r.name),safe(r.status),btn('sourceLink','Открыть на сайте ↗',r.url)])):'')+'<p>'+ (s.settings.hasAI?'ИИ отбирает предложения и обосновывает пары.':'Работает локальный подбор. Для поиска и сопоставления через ИИ добавьте ключ в настройках.')+'</p>'+group('Предложенные источники',offers)+group('Сопоставление товаров',pairs)
}
function assortment(s){return '<div class="line"><h1>Мой ассортимент</h1>'+btn('product','Добавить товар','',true)+'</div>'+grid(['Название','Описание','Цена упаковки','Фасовка',''],s.own_products.filter(p=>!p.archived).map(p=>[safe(p.name),safe(p.description)||'—',p.min?number(p.min)+'–'+number(p.max)+' ₽':'—',packageText(p)+(p.assumption?'<small>Допущение</small>':''),btn('product','Изменить',p.id)]))}
function eventInfo(s,e){
 const rival=get(s.competitor_products,e.rival),src=get(s.sources,rival.source),current=get(s.price_snapshots,e.snapshot),prior=get(s.price_snapshots,e.previous)||s.price_snapshots.filter(a=>a.rival===e.rival&&a.status==='получено'&&a.time<e.time).at(-1)
 const describe=x=>x?.status==='получено'?number(x.price)+' '+safe(x.currency)+' · '+packageText(x):'нет цены'
 return {rival,src,text:describe(prior)+' → '+describe(current)}
}
function changes(s){
 const latest=s.ai_summaries.at(-1)
 const digest=latest?'<small>'+safe(latest.provider)+' · '+dt(latest.time)+'</small><p class="lines">'+safe(latest.body)+'</p>'+[...new Set(latest.events.map(id=>get(s.change_events,id)?.rival).filter(Boolean))].map(id=>{const r=get(s.competitor_products,id),src=get(s.sources,r.source);return btn(src.demo?'demoSource':'sourceLink',r.name+' ↗',src.demo?src.id:src.url)}).join(' '):empty('Сформируйте сводку по зарегистрированным изменениям.')
 const events=grid(['Событие','Товар','Основание','Источник','Решение'],s.change_events.slice().reverse().map(e=>{
 const {rival,src,text}=eventInfo(s,e),decision=s.decisions.filter(d=>d.event===e.id).at(-1)
 return [safe(e.type)+(e.pct==null?'':' '+number(e.pct)+' %')+'<small>'+dt(e.time)+'</small>',safe(rival.name),text,sourceButton(src),(decision?safe(decision.choice)+'<small>'+safe(decision.comment)+'</small>':'')+btn('decide','Записать решение',e.id)]
 }))
 return '<div class="line"><h1>Сводка изменений</h1>'+btn('summary','Сформировать сводку','',true)+'</div>'+group('Последняя сводка',digest)+group('Изменения и основания',events)+group('Журнал решений',grid(['Время','Товар','Решение','Комментарий'],s.decisions.slice().reverse().map(d=>[dt(d.time),safe(eventInfo(s,get(s.change_events,d.event)).rival.name),safe(d.choice),safe(d.comment)])))
}
function renderWorkspace(){
 if(!workspaceState||!workspacePage)return
 const s=workspaceState
 $('#workspace').innerHTML='<div class="profile"><b>Аква-Порт</b><span>'+ (s.settings.demo?'Демонстрационный профиль':'Рабочий профиль')+'</span>'+btn('switch',s.settings.demo?'Открыть рабочий профиль':'Открыть демо')+'</div>'+({monitor:monitoring,review,assortment,changes})[workspacePage](s)
}
function historyTable(id){return grid(['Время получения','Цена','Фасовка','Состояние'],workspaceState.price_snapshots.filter(s=>s.rival===id).slice().reverse().map(s=>[dt(s.time),s.price==null?'—':number(s.price)+' '+safe(s.currency),packageText(s),safe(s.status)]))}
function inspect(id){
 const s=workspaceState,m=get(s.matches,id),r=get(s.competitor_products,m.rival),own=get(s.own_products,m.own),src=get(s.sources,r.source),last=s.price_snapshots.filter(x=>x.rival===r.id&&x.status==='получено').at(-1)
 popup('Проверка сопоставимости','<p><b>'+safe(own.name)+' ⇄ '+safe(r.name)+'</b></p>'+grid(['Признак','Свой товар','Аналог'],[['Описание',safe(own.description)||'—',safe(get(s.offers,r.offer)?.type)||'Неизвестно'],['Фасовка',packageText(own)+(own.assumption?' (допущение)':''),packageText(last)],['Цена за упаковку',own.min?number(own.min)+'–'+number(own.max)+' ₽':'—',last?number(last.price)+' '+safe(last.currency):'—'],['Условия продажи','—',safe(get(s.offers,r.offer)?.note)||'Неизвестно']])+'<p>'+safe(m.method||(src.demo?'Учебная оценка':'Оценка пары'))+' · близость '+m.closeness+' %, уверенность '+m.confidence+' %</p><p>'+safe(m.reason)+' '+safe(m.difference)+'</p>'+(m.pauseReason?'<p class="alert">'+safe(m.pauseReason)+'. Ранее: '+packageText(m.approvedPack)+'</p>':'')+sourceButton(src)+'<p>'+btn('accept',m.status==='приостановлено'?'Подтвердить повторно':'Подтвердить пару',id,true)+' '+btn('reject','Отклонить',id)+' '+btn('pause','Приостановить',id)+'</p>')
}
async function mutate(name,p,msg){
 workspaceState=await wcall(name,p)
 if($('#detail').open)$('#detail').close()
 renderWorkspace();notice(workspaceState.message||msg||'Сохранено')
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
 case 'inspect':inspect(id);break
 case 'product':showProduct(id);break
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
 case 'proposal':if(!ownOptions().length)throw Error('Добавьте свой товар');popup('Подобрать аналог','<form id="suggestPair">'+input('id',id,'hidden')+field('Собственный товар',select('own',ownOptions()))+saveButton('Предложить соответствие')+'</form>');break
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
 case 'discovery':notice('Идёт поиск источников…');await mutate('discover',p,'Поиск завершён');break
 case 'manualSource':await mutate('offer',{offer:{...p,manual:true}});break
 case 'suggestPair':await mutate('propose',p,'Пара предложена. Откройте её для проверки.');break
 case 'decision':await mutate('decision',p);break
 case 'ownForm':for(const key of ['min','max','net','count'])p[key]=p[key]===''?null:Number(p[key]);await mutate('product',p);break
 case 'watchSettings':for(const key of ['minutes','threshold','usd','cny'])p[key]=Number(p[key]);await mutate('settings',p);break
 }
 })
})
async function refreshWorkspace(){workspaceState=await wcall('view');if(!$('#detail').open&&!document.activeElement?.closest('form'))renderWorkspace()}
window.monitor.onRefresh(()=>refreshWorkspace().catch(e=>notice(e.message)))
refreshWorkspace().catch(e=>notice(e.message))
