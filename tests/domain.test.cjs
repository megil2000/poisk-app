const test=require('node:test'),assert=require('node:assert/strict')
const D=require('../app/domain.cjs'),S=require('../app/service.cjs'),{readFeed}=require('../app/feed.cjs')
test('Нетто, мультиупаковка и валюты',()=>{
 for(const [net,unit,price] of [[250,'мл',360],[0.25,'л',360],[500,'г',180],[0.5,'кг',180],[2,'шт',45]])assert.equal(D.normalized(2,'USD',{net,unit,count:2},{USD:90}),price)
 assert.throws(()=>D.pack({net:0,unit:'л',count:1}))
})
test('Середина диапазона, недоступность и несовместимые размерности',()=>{
 const db=D.seed(),rows=D.rows(db)
 assert.equal(rows[0].price,900);assert.ok(Math.abs(rows[0].diff+18.1818)<0.001)
 assert.equal(rows.at(-1).diff,null)
 db.own_products[0].unit='г';assert.equal(D.rows(db)[0].diff,null)
 assert.equal(db.change_events.length,3)
})
test('Демо-поиск, подтверждение, пауза, защита от дублей и повторного сигнала',async()=>{
 const db=D.seed(),own=db.own_products[0].id,[c]=await S.suggestions(db,{own,channel:D.channels[2]})
 const m=D.candidate(db,c);assert.throws(()=>D.candidate(db,c));m.status='подтверждено'
 const paused=db.matches.find(x=>x.status==='приостановлено')
 await S.collect(db);assert.equal(db.price_snapshots.filter(s=>s.rival===paused.rival).length,2)
 assert.equal(db.change_events.filter(e=>e.type==='Источник недоступен').length,1)
 await S.summary(db);assert.ok(db.ai_summaries[0].events.length)
})
test('Локальная сводка ссылается на пять описанных событий',async()=>{
 const db=D.seed(),rival=db.matches[0].rival
 db.settings.providers=[]
 for(const price of [500,250,500,250,500,250]){
   D.snapshot(db,rival,{price,net:250,unit:'мл',count:1,currency:'RUB'})
 }
 await S.summary(db)
 const summary=db.ai_summaries.at(-1)
 assert.equal(summary.body.split('\n').length,5)
 assert.deepEqual(summary.events,db.change_events.slice(-5).map(e=>e.id))
})
test('Карточка товара сохраняет кириллицу из HTML в Windows-1251',async t=>{
 const html=Buffer.concat([Buffer.from('<script type="application/ld+json">{"@type":"Product","name":"'),
   Buffer.from([0xd1,0xee,0xf3,0xf1]),Buffer.from('","size":{"value":250,"unitCode":"MLT"},"offers":{"price":300,"priceCurrency":"RUB"}}</script>')])
 t.mock.method(global,'fetch',async()=>new Response(html,{headers:{'Content-Type':'text/html; charset=windows-1251'}}))
 const card=await require('../app/feed.cjs').readSource('https://example.org/product')
 assert.equal(card.name,'Соус')
})
test('HTML Product и явная фасовка',()=>{
 const html='<script type="application/ld+json">'+JSON.stringify({'@type':'Product',size:{value:250,unitCode:'MLT'},offers:{price:'300',priceCurrency:'RUB'}})+'</script>'
 assert.equal(readFeed(html).net,250);assert.equal(readFeed(html).unit,'мл')
 assert.throws(()=>readFeed('<html></html>'))
})
test('Карточка без остатка останавливает сравнение до появления товара',async t=>{
 const db=D.seed(false),own=D.product(db,{name:'Соус',min:100,max:150,net:250,count:1,unit:'мл'}).id
 const match=D.candidate(db,{own,url:'https://example.org/offer',name:'Соевый',channel:D.channels[0],confidence:90,closeness:80})
 match.status='подтверждено'
 let availability='https://schema.org/InStock',price=100
 t.mock.method(global,'fetch',async()=>new Response('<script type="application/ld+json">'+JSON.stringify({
   '@type':'Product',name:'Соевый',size:{value:250,unitCode:'MLT'},offers:{price,priceCurrency:'RUB',availability}
 })+'</script>'))
 await S.collect(db)
 availability='https://schema.org/OutOfStock'
 price=60
 await S.collect(db)
 const [row]=D.rows(db)
 assert.equal(row.last.price,100)
 assert.equal(row.diff,null)
 assert.equal(db.price_snapshots.at(-1).outOfStock,true)
 availability='https://schema.org/InStock'
 await S.collect(db)
 assert.equal(D.rows(db)[0].last.price,60)
 assert.ok(db.change_events.some(event=>event.type==='Источник снова доступен'))
})
test('Рабочий сбор, предложения и резервный ИИ с подменённым транспортом',async()=>{
 const db=D.seed(false),own=D.product(db,{name:'Соус',min:100,max:150,net:250,count:1,unit:'мл'}).id
 const url='https://example.org/offer',saved=global.fetch
 global.fetch=async target=>{
 if(target===url)return Response.json({name:'Соевый',net:100,count:1,unit:'мл',price:30,currency:'CNY'})
 if(target.includes('deepseek'))return new Response('',{status:503})
 return Response.json({choices:[{message:{content:JSON.stringify({items:[{name:'Соевый',closeness:70,confidence:60,url,reason:'Состав',difference:'Объём'}]})}}]})
 }
 try{
 const [c]=await S.suggestions(db,{own,channel:D.channels[0],urls:url},()=>'fixture')
 assert.match(c.reason,/OpenAI/);const m=D.candidate(db,c);m.status='подтверждено';await S.collect(db)
 assert.equal(D.rows(db)[0].price,3600)
 }finally{global.fetch=saved}
})
