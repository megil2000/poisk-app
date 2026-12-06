const {randomUUID:id}=require('node:crypto')
const channels=['Маркетплейсы','Розничные сети','Частники (FarPost и др.)']
const statuses=['предложено','подтверждено','отклонено','приостановлено']
const units={'мл':['л',0.001],'л':['л',1],'г':['кг',0.001],'кг':['кг',1],'шт':['шт',1]}
function requireValue(test,message){if(!test) throw Error(message)}
function positive(v){return Number.isFinite(v)&&v>0}
function pack(p){
  requireValue(Object.hasOwn(units,p.unit)&&positive(p.net)&&Number.isSafeInteger(p.count)&&p.count>0,'Проверьте нетто, единицу и количество в упаковке')
  const [unit,factor]=units[p.unit]
  return {unit,amount:p.net*p.count*factor}
}
function normalized(price,currency,p,rates){
  const qty=pack(p)
  if(!positive(price)||!positive(rates[currency])) return null
  return price*rates[currency]/qty.amount
}
function observedRub(shot,rates){
  const rate=shot.rate??rates[shot.currency]
  return positive(shot.price)&&positive(rate)?shot.price*rate:null
}
function product(db,p){
  requireValue(typeof p.name==='string'&&p.name.trim()&&((p.min==null&&p.max==null&&String(p.description||'').trim())||(positive(p.min)&&positive(p.max)&&p.max>=p.min)),'Введите название и положительный диапазон цен от меньшей к большей')
  if(p.net!=null)pack(p)
  const item={id:p.id||id(),name:p.name.trim(),description:String(p.description||'').trim(),min:p.min,max:p.max,unit:p.unit,net:p.net,count:p.count,assumption:!!p.assumption}
  if(p.id) Object.assign(find(db.own_products,p.id),item)
  else db.own_products.push(item)
  return item
}
function find(items,key){const x=items.find(v=>v.id===key);requireValue(x,'Запись не найдена');return x}
function sourceURL(raw){const u=new URL(raw);requireValue(u.protocol==='https:'&&!u.username&&!u.password,'Требуется HTTPS-ссылка без логина и пароля');return u.href}
function candidate(db,c){
  const own=find(db.own_products,c.own)
  requireValue(channels.includes(c.channel)&&String(c.name||'').trim(),'Укажите канал и товар')
  const url=sourceURL(c.url)
  let src=db.sources.find(s=>s.url===url&&s.channel===c.channel)
  if(!src){src={id:id(),channel:c.channel,url,demo:!!c.demo};db.sources.push(src)}
  const sameOffer=c.offer?db.competitor_products.filter(p=>p.source===src.id&&p.offer===c.offer):[]
  let rival=sameOffer[0]||db.competitor_products.find(p=>p.source===src.id&&p.name===c.name)
  if(!rival){rival={id:id(),source:src.id,name:c.name};db.competitor_products.push(rival)}
  for(const field of ['confidence','closeness'])requireValue(Number.isFinite(c[field])&&c[field]>=0&&c[field]<=100,'Некорректная оценка пары')
  const rivalIds=new Set([rival.id,...sameOffer.map(p=>p.id)])
  requireValue(!db.matches.some(m=>m.own===own.id&&rivalIds.has(m.rival)),'Эта пара уже добавлена')
  const m={id:id(),own:own.id,rival:rival.id,status:'предложено',confidence:c.confidence,closeness:c.closeness,reason:c.reason,difference:c.difference}
  db.matches.push(m);return m
}
function packageChanged(a,b){
  const first=pack(a),second=pack(b)
  return Math.abs(first.amount-second.amount)>1e-8||first.unit!==second.unit||a.count!==b.count||String(a.configuration||'')!==String(b.configuration||'')
}
function validateObservation(input,rates){
  pack(input)
  requireValue(positive(input.price)&&Object.hasOwn(rates,input.currency),'Некорректная цена или неизвестная валюта')
}
function isStockObservation(shot){
  return !shot.manual&&(shot.status==='получено'||shot.outOfStock)
}
function snapshot(db,rival,input,time=new Date().toISOString(),{manual=false,rate}={}){
  find(db.competitor_products,rival)
  const prev=db.price_snapshots.findLast(s=>s.rival===rival&&!s.manual)
  const s={id:id(),rival,time,status:input.status==='недоступен'?'недоступен':'получено',price:null,currency:null,net:null,count:null,unit:null}
  if(s.status==='недоступен'&&input.outOfStock)s.outOfStock=true
  const events=[]
  if(manual){
    s.manual=true
    const stock=db.price_snapshots.findLast(shot=>shot.rival===rival&&isStockObservation(shot))
    if(stock?.outOfStock)s.outOfStock=true
  }
  let previous=null
  if(s.status==='получено'){
    validateObservation(input,db.settings.rates)
    for(const k of ['price','currency','net','count','unit'])s[k]=input[k]
    s.rate=positive(rate)?rate:db.settings.rates[s.currency]
    s.configuration=String(input.configuration||'').trim()
    if(s.outOfStock){
      db.price_snapshots.push(s)
      return s
    }
    const before=db.price_snapshots.findLast(v=>v.rival===rival&&v.status==='получено'&&!v.outOfStock)
    previous=before
    for(const m of db.matches.filter(m=>m.rival===rival&&m.status==='подтверждено'&&!find(db.own_products,m.own).archived)){
      const basis=m.approvedPack||before
      if(basis&&packageChanged(basis,s)){m.status='приостановлено';m.pauseReason='Изменилась фасовка или комплектация'}
      else m.approvedPack=s
    }
    if(before){
      const beforeRub=observedRub(before,db.settings.rates)
      if(packageChanged(before,s)) events.push(['Фасовка изменилась',null])
      else if(beforeRub!==null){
        const pct=(observedRub(s,db.settings.rates)/pack(s).amount/(beforeRub/pack(before).amount)-1)*100
        if(Math.abs(pct)>1e-8&&Math.abs(pct)+1e-8>=db.attention_rules[0].threshold)events.push(['Изменение удельной цены',pct])
      }
    }
    if(!manual&&prev?.status==='недоступен')events.push(['Источник снова доступен',null])
  }else if(prev?.status!==s.status)events.push(['Источник недоступен',null])
  db.price_snapshots.push(s)
  for(const [type,pct] of events){
    const prior=type==='Источник снова доступен'?prev:previous||prev
    db.change_events.push({id:id(),snapshot:s.id,previous:prior?.id,rival,time,type,pct})
  }
  return s
}
function rows(db){
  return db.matches.filter(m=>['подтверждено','приостановлено'].includes(m.status)&&!find(db.own_products,m.own).archived).map(m=>{
    const own=find(db.own_products,m.own), rival=find(db.competitor_products,m.rival),src=find(db.sources,rival.source)
    const shots=db.price_snapshots.filter(v=>v.rival===rival.id)
    const s=shots.at(-1),check=shots.findLast(v=>!v.manual)
    const outOfStock=!!shots.findLast(isStockObservation)?.outOfStock
    const available=s?.status==='получено'&&!outOfStock, unit=available?pack(s).unit:null
    const rub=available?observedRub(s,db.settings.rates):null
    const price=rub===null?null:rub/pack(s).amount
    const baseline=own.net&&own.min?normalized((own.min+own.max)/2,'RUB',own,db.settings.rates):null
    const last=shots.findLast(v=>v.status==='получено')
    const diff=m.status==='подтверждено'&&baseline&&price!==null&&unit===pack(own).unit?(price/baseline-1)*100:null
    return {match:m.id,last,baseline,own:own.name,rival:rival.name,channel:src.channel,url:src.url,price,unit,diff,outOfStock,status:m.status,receipt:check?.status||'нет данных',time:check?.time,assumption:own.assumption}
  })
}
const fixtures=[
  ['Амурский · классический',0,'ozon',260,225,250,250],
  ['Приморье · тёмный',0,'wb',310,310,300,250],
  ['Уссури · традиционный',1,'retail',295,295,250,250],
  ['Тайга · натуральный',1,'shop',279,279,250,250],
  ['Восточный берег · выдержанный',2,'farpost',330,null,300,300],
  ['Сихотэ · ремесленный',2,'local',350,350,330,330]
]
function demoCandidate(i,own){
  const [name,ch,slug]=fixtures[i]
  return {name,own,channel:channels[ch],url:'https://example.org/demo/'+slug,demo:true,confidence:i===5?61:94,closeness:i===5?72:91,reason:'Соус для сходного кулинарного применения.',difference:i===5?'Требуется уточнить выдержку и состав.':'У аналога соевая основа, у «Мидикама» — мидии. Состав и фасовку нужно сверить.'}
}
function seed(demo=true){
  const db={version:1,channels:[...channels],own_products:[],sources:[],competitor_products:[],matches:[],price_snapshots:[],attention_rules:[{threshold:5}],change_events:[],ai_summaries:[],decisions:[],settings:{demo,rates:{RUB:1,USD:90,CNY:12},minutes:15,folder:'',providers:['GigaChat','DeepSeek','OpenAI'],cycle:0}}
  if(!demo)return db
  const own=product(db,{name:'Мидикам',description:'Соус из дальневосточных мидий, Аква-Порт',min:250,max:300,net:250,count:1,unit:'мл',assumption:true})
  const base=Date.now()-3600000
  for(let i=0;i<fixtures.length-1;i++){
    const m=candidate(db,demoCandidate(i,own.id));m.status=i===3?'приостановлено':'подтверждено'
    const [,,,a,b,u,v]=fixtures[i]
    const shot=(price,net)=>({price,net,count:1,currency:'RUB',unit:'мл',status:price?'получено':'недоступен'})
    snapshot(db,m.rival,shot(a,u),new Date(base-86400000).toISOString())
    snapshot(db,m.rival,shot(b,v),new Date(base).toISOString())
  }
  return db
}
module.exports={channels,statuses,positive,requireValue,pack,normalized,observedRub,product,candidate,find,validateObservation,isStockObservation,snapshot,rows,fixtures,demoCandidate,seed,sourceURL,id}
