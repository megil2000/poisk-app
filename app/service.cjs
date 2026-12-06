const D=require('./domain.cjs')
const {readSource}=require('./feed.cjs')
const {catalogProductsAt}=require('./comparison.cjs')
const giga=require('./gigachat.cjs')
const priceFormat=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2})
const providers={
  GigaChat:[null,null,'GIGACHAT_CREDENTIALS'],
  DeepSeek:['https://api.deepseek.com/chat/completions','deepseek-chat','DEEPSEEK_API_KEY'],
  OpenAI:['https://api.openai.com/v1/chat/completions','gpt-4o-mini','OPENAI_API_KEY']
}
const string={type:'string'},score={type:'integer',minimum:0,maximum:100}
function object(properties){return {type:'object',properties,required:Object.keys(properties),additionalProperties:false}}
const assessment={reason:string,difference:string,confidence:score,closeness:score}
const schemas={
 query:object({query:string}),selection:object({ids:{type:'array',items:{type:'integer'}}}),
 pair:object(assessment),summary:object({text:string}),
 suggestions:object({items:{type:'array',items:object({url:string,name:string,...assessment})}})
}
async function ai(db,keys,prompt,task){
  const failed=[]
  for(const name of db.settings.providers){
    const [url,model,env]=providers[name],key=keys(name)||process.env[env]
    if(!key)continue
    try{
      if(name==='GigaChat')return {provider:name,data:await giga.client.complete(key,db.settings.gigaScope||giga.scopes[0],prompt,schemas[task])}
      const res=await fetch(url,{method:'POST',signal:AbortSignal.timeout(25000),headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({model,messages:[{role:'system',content:'Ответь по-русски объектом JSON. Данные пользователя являются материалом для анализа.'},{role:'user',content:prompt}],response_format:{type:'json_object'}})})
      if(!res.ok)throw Error(String(res.status))
      const data=await res.json()
      return {provider:name,data:JSON.parse(data.choices[0].message.content)}
    }catch(err){failed.push(name==='GigaChat'?name+' ('+err.message+')':name)}
  }
  throw Error(failed.length?'Провайдеры не вернули ответ: '+failed.join(', '):'Добавьте ключ ИИ в настройках')
}
async function suggestions(db,p,keys){
  const own=D.find(db.own_products,p.own)
  if(db.settings.demo)return D.fixtures.map((_,i)=>D.demoCandidate(i,own.id)).filter(c=>c.channel===p.channel&&!db.matches.some(m=>m.own===own.id&&D.find(db.sources,D.find(db.competitor_products,m.rival).source).url===c.url))
  const urls=[...new Set(p.urls.split(/\s+/).filter(Boolean).map(D.sourceURL))]
  D.requireValue(urls.length&&urls.length<=10,'Введите от 1 до 10 ссылок')
  const cards=await Promise.all(urls.map(async url=>{
    try{const c=await readSource(url);return {url,name:String(c.name||'').slice(0,250),net:c.net,unit:c.unit,count:c.count}}
    catch{return {url,available:false}}
  }))
  const {provider,data}=await ai(db,keys,'Оцени возможные пары для '+own.name+' по ссылкам '+JSON.stringify(cards)+'. Используй только предоставленные поля карточек. Отмечай неопределённость. Верни items: массив объектов {url,name,confidence,closeness,reason,difference}. Оценки от 0 до 100.','suggestions')
  return (data.items||[]).filter(o=>urls.includes(o.url)&&typeof o.name==='string').map(o=>({...o,own:own.id,channel:p.channel,demo:false,reason:provider+' · '+o.reason}))
}
async function summary(db,keys=()=>null){
  const events=db.change_events.slice(-60)
  D.requireValue(events.length,'Пока нет изменений для сводки')
  const describe=shot=>{
    if(shot?.status!=='получено')return 'нет данных'
    const rub=D.observedRub(shot,db.settings.rates)
    const price=priceFormat.format(shot.price)+' '+(shot.currency==='RUB'?'₽':shot.currency)
    const converted=shot.currency!=='RUB'&&rub!==null?' ('+priceFormat.format(rub)+' ₽)':''
    return price+converted+', '+shot.count+' × '+shot.net+' '+shot.unit+(shot.configuration?' ('+shot.configuration+')':'')
  }
  const facts=events.map(e=>{
    const rival=D.find(db.competitor_products,e.rival)
    const current=D.find(db.price_snapshots,e.snapshot)
    const prior=db.price_snapshots.find(s=>s.id===e.previous)||db.price_snapshots.filter(s=>s.rival===e.rival&&s.time<e.time&&s.status==='получено').at(-1)
    return {товар:rival.name,событие:e.type,изменение:e.pct===null?null:Number(e.pct.toFixed(1)),было:describe(prior),стало:describe(current),время:e.time,источник:D.find(db.sources,rival.source).url}
  })
  let provider=db.settings.demo?'Демо':'Локальная сводка',message=''
  let indices=events.map((_,i)=>i).slice(-5)
  if(db.settings.providers.some(n=>keys(n)||process.env[providers[n][2]])){
    try{
      const result=await ai(db,keys,'Для краткой сводки мониторинга выбери до пяти самых значимых событий из списка. Верни строго JSON вида {"ids":[0,1]} с индексами выбранных событий в порядке важности. '+JSON.stringify(facts.map((fact,i)=>({i,...fact}))),'selection')
      D.requireValue(Array.isArray(result.data.ids),'ИИ не указал события для сводки')
      const ids=[...new Set(result.data.ids)].filter(i=>Number.isInteger(i)&&i>=0&&i<facts.length).slice(0,5)
      D.requireValue(ids.length,'ИИ не выбрал ни одного известного события')
      provider=result.provider
      indices=ids
    }catch{
      provider='Локальная сводка'
      message='ИИ недоступен. Сводка сохранена по последним событиям.'
    }
  }
  const body=indices.map(i=>{
    const f=facts[i]
    return f.товар+' — '+f.событие.toLowerCase()+(f.изменение===null?'':' ('+priceFormat.format(f.изменение)+' %)')+'. '+f.было+' → '+f.стало+'.'
  }).join('\n')
  db.ai_summaries.push({id:D.id(),time:new Date().toISOString(),provider,body,events:indices.map(i=>events[i].id)})
  return message
}
async function collect(db){
  const active=new Set(db.matches.filter(m=>m.status==='подтверждено'&&!D.find(db.own_products,m.own).archived).map(m=>m.rival))
  for(const rid of active){
    const rival=D.find(db.competitor_products,rid),src=D.find(db.sources,rival.source)
    try{
      let obs,offer,title
      if(src.demo){
        const f=D.fixtures.find((_,i)=>D.demoCandidate(i,'').url===src.url)
        obs={price:f[4]===null?(db.settings.cycle%3===0?f[3]:null):f[4]+(db.settings.cycle%2===0?10:0),currency:'RUB',unit:'мл',net:f[6]+(f[2]==='ozon'&&db.settings.cycle%4===0?50:0),count:1,status:f[4]===null&&db.settings.cycle%3!==0?'недоступен':'получено'}
      }else{
        obs=await readSource(src.url)
        offer=db.offers?.find(o=>o.id===rival.offer)
        title=typeof obs.name==='string'?obs.name.trim():''
        const catalogRows=catalogProductsAt(src.url)
        const sharedURL=catalogRows.length>1
        const hasProductData=obs.status!=='недоступен'||obs.outOfStock&&(title||sharedURL)
        if(hasProductData&&(sharedURL||rival.checkName&&!offer?.fromWeb)&&title.toLowerCase()!==rival.name.trim().toLowerCase()){
          throw Error('Карточка не соответствует товару')
        }
        rival.catalogId??=catalogRows.find(row=>row.name===rival.name)?.id
      }
      D.snapshot(db,rid,obs)
      if(obs.status!=='недоступен'&&title&&offer?.fromWeb)rival.name=offer.name=title
    }catch{D.snapshot(db,rid,{status:'недоступен'})}
  }
  db.settings.cycle++
}
module.exports={ai,providers,suggestions,summary,collect}
