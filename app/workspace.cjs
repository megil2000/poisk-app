const fs=require('node:fs'),path=require('node:path')
const D=require('./domain.cjs'),S=require('./service.cjs')
const {catalog,catalogProductsAt,searchCatalog}=require('./comparison.cjs')
const giga=require('./gigachat.cjs')
const {regionalSearch}=require('./regional-search.cjs')
const {webOffers}=require('./web-offers.cjs')
const {readSource}=require('./feed.cjs')

function damagedFarPostName(offer){
  return offer.fromWeb && offer.market?.startsWith('FarPost ·') && offer.name?.includes('�')
}

function openWorkspace(dir,credentials){
  const profileFile=demo=>demo?'demo.json':'work.json'
  const read=(name,init)=>fs.existsSync(path.join(dir,name))?JSON.parse(fs.readFileSync(path.join(dir,name),'utf8')):init()
  function write(name,data){
    const file=path.join(dir,name)
    fs.writeFileSync(file+'.tmp',JSON.stringify(data),{mode:0o600})
    fs.renameSync(file+'.tmp',file)
  }
  function load(demo){
    const db=read(profileFile(demo),()=>D.seed(demo))
    db.offers||=[]
    const stock=new Map()
    for(const shot of db.price_snapshots){
      if(D.isStockObservation(shot))stock.set(shot.rival,!!shot.outOfStock)
      if(shot.status==='получено'){
        shot.rate??=db.settings.rates[shot.currency]
        if(shot.manual&&stock.get(shot.rival))shot.outOfStock=true
      }
    }
    if(!db.settings.providers.includes('GigaChat'))db.settings.providers.push('GigaChat')
    db.settings.gigaScope||=process.env.GIGACHAT_SCOPE||giga.scopes[0]
    if(!db.settings.passport){
      db.settings.minutes??=15
      db.settings.passport=true
      for(const m of db.matches){
        const shots=db.price_snapshots.filter(s=>s.rival===m.rival&&s.status==='получено')
        if(m.status==='подтверждено'&&shots.length>=2&&db.change_events.some(e=>e.snapshot===shots.at(-1).id&&e.type==='Фасовка изменилась')){
          m.status='приостановлено';m.pauseReason='Требуется проверка новой фасовки'
        }
      }
    }
    const mid=db.own_products.find(p=>p.name==='Мидикам')
    if(mid&&!mid.description)mid.description='Соус из дальневосточных мидий, Аква-Порт'
    if(!demo&&!db.own_products.length)D.product(db,{name:'Мидикам',description:'Соус из дальневосточных мидий, Аква-Порт',min:250,max:300,net:null,count:1,unit:'мл',assumption:false})
    return db
  }
  let db=load(read('profile.json',()=>({demo:true})).demo),queue=Promise.resolve()
  write(profileFile(db.settings.demo),db)
  const timers=new Map()
  let onAutoCollect
  function enqueue(task){
    const job=queue.then(task)
    queue=job.catch(()=>{})
    return job
  }
  function schedule(demo,minutes){
    if(!onAutoCollect)return
    clearTimeout(timers.get(demo))
    timers.delete(demo)
    if(!minutes)return
    const timer=setTimeout(()=>enqueue(async()=>{
      if(timers.get(demo)!==timer)return
      let interval=minutes
      try{
        const active=db.settings.demo===demo
        const next=active?structuredClone(db):load(demo)
        interval=next.settings.minutes
        if(!interval)return
        await S.collect(next)
        write(profileFile(demo),next)
        if(active)db=next
        onAutoCollect()
      }catch(error){console.error(error.message)}
      finally{schedule(demo,interval)}
    }),minutes*60000)
    timers.set(demo,timer)
  }
  function startAutoCollect(notify){
    onAutoCollect=notify
    for(const demo of [true,false]){
      if(demo===db.settings.demo)schedule(demo,db.settings.minutes)
      else if(fs.existsSync(path.join(dir,profileFile(demo))))schedule(demo,load(demo).settings.minutes)
    }
  }
  const key=name=>credentials.get(db.settings.secrets?.[name])
  const hasAI=()=>db.settings.providers.some(n=>db.settings.secrets?.[n]||process.env[S.providers[n][2]])
  function view(){
    const {secrets,...settings}=db.settings
    const offers=db.offers.map(o=>damagedFarPostName(o)
      ? {...o,name:'Объявление FarPost '+(o.url.match(/-g?(\d+)\.html(?:[?#]|$)/)?.[1]||'')}
      : o)
    const price_snapshots=db.price_snapshots.map(s=>{
      if(s.status!=='получено')return s
      const {unit,amount}=D.pack(s)
      const packRub=D.observedRub(s,settings.rates)
      return {...s,packRub,unitPrice:packRub===null?null:packRub/amount,baseUnit:unit}
    })
    const activeOwn=new Set(db.own_products.filter(p=>!p.archived).map(p=>p.id))
    return {...db,matches:db.matches.filter(m=>activeOwn.has(m.own)),offers,price_snapshots,settings:{...settings,hasAI:!!hasAI(),hasWebSearch:!!process.env.BRAVE_SEARCH_API_KEY,configured:Object.fromEntries(db.settings.providers.map(n=>[n,!!(secrets?.[n]||process.env[S.providers[n][2]])]))},rows:D.rows(db)}
  }
  function saveOffer(next,offer){
    if(offer.fromWeb && offer.market?.startsWith('FarPost ·') && !damagedFarPostName(offer)){
      const damaged=next.offers.find(o=>o.url===offer.url && damagedFarPostName(o))
      if(damaged){damaged.name=offer.name;return damaged}
    }
    const found=next.offers.find(o=>o.url===offer.url&&(o.name===offer.name||(o.fromWeb&&offer.fromWeb)))
    if(found){
      if(found.fromWeb&&offer.fromWeb&&!damagedFarPostName(offer))found.name=offer.name
      if(offer.sourceObservation&&(!found.sourceObservation||found.sourceObservation.time<=offer.sourceObservation.time)){
        found.sourceObservation=offer.sourceObservation
      }
      return found
    }
    const row={...offer,id:D.id(),approved:false}
    next.offers.push(row);return row
  }
  function activeProduct(next,id){
    const own=D.find(next.own_products,id)
    D.requireValue(!own.archived,'Товар удалён из ассортимента')
    return own
  }
  async function discover(next,p){
    const own=activeProduct(next,p.own)
    let query=String(p.query||'').trim(),origin='Поиск по каталогу'
    let useAI=hasAI(),aiUnavailable=false
    const regional=['regional','farpost','shops','marketplaces'].includes(p.coverage)
    if(!query&&regional&&own.name==='Мидикам')query='соус'
    if(!query&&useAI){
      try{
        const response=await S.ai(db,key,'Предложи короткий поисковый запрос для конкурирующих товаров на русском языке. JSON {query:строка}. Товар: '+JSON.stringify([own.name,own.description]),'query')
        D.requireValue(typeof response.data.query==='string'&&response.data.query.trim(),'ИИ не вернул поисковый запрос')
        query=response.data.query.trim().slice(0,100)
        if(regional)query=query.replace(/(?:конкурирующ[а-яё]*|конкурентн[а-яё]*|товары|аналоги)(?=\s|$)/gi,'').replace(/майонезы/gi,'майонез').replace(/\s+/g,' ').trim()
      }catch{
        useAI=false
        aiUnavailable=true
      }
    }
    query||=own.name==='Мидикам'?'соус':own.name
    let list=searchCatalog(catalog,query)
    next.regionalReports=[]
    next.lastDiscovery={query,coverage:p.coverage||'catalog',own:own.id,inputQuery:String(p.query||''),web:!!p.web,offerIds:[]}
    if(regional){
      const region=await regionalSearch(query,p.coverage)
      list=region.offers
      next.regionalReports=region.reports
      origin='Региональный поиск'
    }
    if(p.web&&!regional){
      const live=await webOffers(query,process.env.BRAVE_SEARCH_API_KEY)
      list=[...live,...list.filter(o=>!live.some(item=>item.url===o.url))]
    }
    if(useAI){
      // Include semantic alternatives without expanding the local fallback.
      const candidates=regional?list:[...new Set([...list,...catalog.filter(o=>!list.some(item=>item.fromWeb&&item.url===o.url))])]
      const selected=[]
      let provider=origin
      try{
        for(let offset=0;offset<candidates.length;offset+=40){
          const batch=candidates.slice(offset,offset+40)
          const result=await S.ai(db,key,'Выбери все подходящие конкурирующие товары для '+JSON.stringify([own.name,own.description])+'. Запрос пользователя: '+JSON.stringify(query)+'. Учитывай запрос, назначение и различия. Если релевантных товаров нет, верни пустой список. Верни JSON {ids:[индексы]} из списка '+JSON.stringify(batch.map((o,i)=>[i,o.name,o.type,o.market])),'selection')
          D.requireValue(Array.isArray(result.data.ids),'ИИ не вернул список товаров')
          selected.push(...[...new Set(result.data.ids)].filter(i=>Number.isInteger(i)&&i>=0&&i<batch.length).map(i=>batch[i]))
          provider=result.provider
        }
        list=selected
        origin=provider
      }catch{
        useAI=false
        aiUnavailable=true
      }
    }
    if(!regional&&next.settings.demo&&!useAI&&/соус|миди/i.test(query)){
      const sample=D.demoCandidate(5,own.id)
      list.unshift({...sample,market:'FarPost · учебный источник',origin:'Учебный сценарий',size:330,unit:'мл',price:350})
    }
    const notice=aiUnavailable?'ИИ недоступен. Поиск выполнен без ИИ. ':''
    if(regional&&!list.length)return notice+'Региональный поиск завершён. Проверьте результаты по площадкам.'
    if(!list.length)return notice+'Ничего не найдено. Измените запрос или добавьте ссылку на товар.'
    let added=0
    for(const o of list){
      const before=next.offers.length
      const saved=saveOffer(next,{...o,origin:o.origin,discoveredBy:origin,channel:o.channel||D.channels[0]})
      if(!next.lastDiscovery.offerIds.includes(saved.id))next.lastDiscovery.offerIds.push(saved.id)
      added+=next.offers.length-before
    }
    return notice+(added?'Новых предложений: '+added:'Новых источников для этого запроса нет')
  }
  async function perform(type,p){
    if(type==='view')return view()
    if(type==='checkGiga'){
      const model=await giga.client.model(p.key?.trim()||key('GigaChat')||process.env.GIGACHAT_CREDENTIALS,p.scope||db.settings.gigaScope,true)
      return 'Подключение работает. Доступна модель '+model+'.'
    }
    if(type==='switch'){
      const target=load(!db.settings.demo)
      write(profileFile(target.settings.demo),target);write('profile.json',{demo:target.settings.demo});db=target
      if(!timers.has(db.settings.demo))schedule(db.settings.demo,db.settings.minutes)
      return view()
    }
    const next=structuredClone(db)
    let message=''
    switch(type){
      case 'discover':message=await discover(next,p);break
      case 'offer':{
        const o=p.offer
        saveOffer(next,{...o,url:D.sourceURL(o.url),name:String(o.name||'').trim()||new URL(o.url).hostname})
        break
      }
      case 'approve':D.find(next.offers,p.id).approved=true;break
      case 'propose':{
        const o=D.find(next.offers,p.id),own=activeProduct(next,p.own)
        D.requireValue(o.approved,'Сначала подтвердите источник')
        const catalogRows=catalogProductsAt(o.url)
        const catalogId=catalogRows.find(row=>row.name===o.name)?.id
        let initial=o.sourceObservation
        if(o.manual||o.fromWeb){
          try{
            const card=await readSource(o.url)
            if(catalogRows.length>1&&String(card?.name||'').trim().toLowerCase()!==o.name.trim().toLowerCase()){
              throw Error('Карточка не соответствует товару')
            }
            if(card?.status==='недоступен'&&card.outOfStock)initial={...card,time:new Date().toISOString()}
            if(card&&card.status!=='недоступен'){
              D.validateObservation(card,next.settings.rates)
              const time=new Date().toISOString()
              initial={...card,time,manual:false,rate:undefined}
              Object.assign(o,{name:card.name||o.name,size:card.net,unit:card.unit,count:card.count,price:card.price,currency:card.currency,configuration:card.configuration,observed:time})
            }
          }catch{/* Неполные карточки остаются спорными до проверки. */}
        }
        let assessment={reason:'Возможный аналог по назначению. Состав требует проверки.',difference:'Сверьте сырьё, нетто, число единиц и условия продавца.',confidence:55,closeness:60},method='Локальный подбор'
        if(hasAI()){
          try{
            const response=await S.ai(db,key,'Сопоставь собственный товар с кандидатом. Верни JSON ровно с четырьмя полями. reason — строка с основанием сравнения по назначению. difference — строка с известными различиями в составе, количестве или фасовке. confidence и closeness — целые числа от 0 до 100. Неизвестные данные укажи явно. '+JSON.stringify({own,offer:o}),'pair')
            const {reason,difference,confidence,closeness}=response.data
            D.requireValue(typeof reason==='string'&&reason.trim()&&[confidence,closeness].every(value=>Number.isFinite(value)&&value>=0&&value<=100),'ИИ вернул неполную оценку пары')
            assessment={reason,confidence,closeness,difference:typeof difference==='string'&&difference.trim()?difference:assessment.difference}
            method=response.provider
          }catch{
            message='ИИ недоступен. Пара предложена для ручной проверки.'
          }
        }
        const {reason,difference,confidence,closeness}=assessment
        const m=D.candidate(next,{...o,reason,difference,confidence,closeness,own:own.id,offer:o.id,demo:!!o.demo})
        const r=D.find(next.competitor_products,m.rival)
        Object.assign(r,{offer:o.id,checkName:o.id&&!o.manual})
        if(catalogId)r.catalogId??=catalogId
        m.method=method
        const latest=next.price_snapshots.findLast(s=>s.rival===r.id)
        if(initial?.status==='недоступен'&&initial.outOfStock){
          if(!latest||!latest.outOfStock&&latest.time<=initial.time)D.snapshot(next,r.id,initial,initial.time)
        }else if(!latest&&initial){
          D.snapshot(next,r.id,initial,initial.time,{manual:initial.manual,rate:initial.rate})
        }else if(!latest&&o.price>0&&o.size>0){
          D.snapshot(next,r.id,{price:o.price,currency:o.currency||'RUB',net:o.size,unit:o.unit,count:o.count||1,configuration:o.configuration},o.observed||(o.origin?.startsWith('Пример Excel')?'2026-12-05T00:00:00Z':new Date().toISOString()))
        }
        break
      }
      case 'match':{
        const m=D.find(next.matches,p.id);D.requireValue(D.statuses.includes(p.status),'Неизвестный статус')
        activeProduct(next,m.own)
        m.status=p.status;m.pauseReason=''
        if(m.status==='подтверждено')m.approvedPack=next.price_snapshots.findLast(s=>s.rival===m.rival&&s.status==='получено'&&!s.outOfStock)||null
        break
      }
      case 'deleteMatch':{
        const match=D.find(next.matches,p.id)
        D.requireValue(['подтверждено','приостановлено'].includes(match.status),'Пара должна быть в мониторинге')
        next.matches=next.matches.filter(m=>m.id!==match.id)
        break
      }
      case 'archiveProduct':{
        D.find(next.own_products,p.id).archived=true
        if(next.lastDiscovery?.own===p.id){
          delete next.lastDiscovery
          next.regionalReports=[]
        }
        break
      }
      case 'product':
        if(p.id)activeProduct(next,p.id)
        D.product(next,p);break
      case 'settings':{
        D.requireValue(Number.isInteger(p.minutes)&&p.minutes>=0&&p.minutes<=1440&&Number.isFinite(p.threshold)&&p.threshold>=0&&p.threshold<=1000&&D.positive(p.usd)&&D.positive(p.cny),'Проверьте интервал, порог и курсы')
        next.attention_rules[0].threshold=p.threshold;next.settings.minutes=p.minutes
        next.settings.rates={RUB:1,USD:p.usd,CNY:p.cny}
        D.requireValue(Object.hasOwn(S.providers,p.provider),'Неизвестный провайдер')
        if(p.scope){
          D.requireValue(giga.scopes.includes(p.scope),'Неизвестный scope')
          next.settings.gigaScope=p.scope
        }
        next.settings.providers=[p.provider,...db.settings.providers.filter(n=>n!==p.provider)]
        if(p.key?.trim()){
          next.settings.secrets||={};next.settings.secrets[p.provider]=credentials.set(p.key.trim())
        }
        break
      }
      case 'observation':{
        const match=D.find(next.matches,p.match)
        activeProduct(next,match.own)
        D.requireValue(['подтверждено','приостановлено'].includes(match.status),'Пара должна быть в мониторинге')
        const {price,currency,net,unit,count,configuration}=p
        D.snapshot(next,match.rival,{price,currency,net,unit,count,configuration},undefined,{manual:true})
        break
      }
      case 'collect':await S.collect(next);break
      case 'summary':message=await S.summary(next,key)||'';break
      case 'decision':{
        const e=D.find(next.change_events,p.event)
        D.requireValue(['оставить','уточнить','пересмотреть'].includes(p.choice)&&p.comment.trim(),'Выберите решение и укажите основание')
        next.decisions.push({id:D.id(),time:new Date().toISOString(),event:e.id,choice:p.choice,comment:p.comment.trim()})
        break
      }
      default:throw Error('Неизвестное действие')
    }
    write(profileFile(next.settings.demo),next);db=next
    if(type==='settings')schedule(db.settings.demo,db.settings.minutes)
    return {...view(),message}
  }
  return {run:(type,p={})=>enqueue(()=>perform(type,p)),view,startAutoCollect}
}
module.exports={openWorkspace}
