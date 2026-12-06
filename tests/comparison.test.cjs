const test=require('node:test'),assert=require('node:assert/strict')
const os=require('node:os'),fs=require('node:fs/promises'),path=require('node:path')
const Excel=require('exceljs')
const {catalog,searchCatalog,values,exportComparison}=require('../app/comparison.cjs')
test('Недоступность источника не стирает последнюю цену из каталога',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'srez-saved-price-'))
 t.after(()=>fs.rm(dir,{recursive:true}))
 const D=require('../app/domain.cjs'),db=D.seed(false)
 const own=D.product(db,{name:'Соус',description:'Для салата'})
 const url='https://example.org/sauce'
 const match=D.candidate(db,{own:own.id,url,name:'Соус из магазина',channel:D.channels[0],confidence:90,closeness:80})
 const observed='2026-12-05T05:30:00Z'
 D.snapshot(db,match.rival,{price:180,currency:'RUB',net:200,unit:'мл',count:1},observed)
 D.snapshot(db,match.rival,{status:'недоступен'})
 await fs.writeFile(path.join(dir,'work.json'),JSON.stringify(db))
 const selection=require('../app/selection.cjs').openSelection(dir)
 const [found]=selection.run('search',{query:'Соус из магазина'})
 assert.equal(found.price,180)
 assert.equal(found.observed,observed)
 assert.equal(found.url,url)
 assert.equal(selection.run('choose',{id:found.id,add:true})[0].price,180)
})
test('После запуска поиск, сравнение и экспорт используют одну цену',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'srez-selection-'))
 t.after(()=>fs.rm(dir,{recursive:true}))
 const product=catalog[0]
 await fs.writeFile(path.join(dir,'comparison.json'),JSON.stringify([{...product,price:1}]))
 const selection=require('../app/selection.cjs').openSelection(dir)
 const found=selection.run('search',{query:product.name}).find(row=>row.id===product.id)
 assert.equal(found.price,product.price)
 assert.equal(selection.run('state')[0].price,found.price)
 assert.equal(selection.rows()[0].price,found.price)
})
test('Сравнение и XLSX берут свежую цену без перезапуска, пока товар в наличии',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'srez-fresh-export-'))
 t.after(()=>fs.rm(dir,{recursive:true}))
 const D=require('../app/domain.cjs'),{openWorkspace}=require('../app/workspace.cjs')
 const w=openWorkspace(dir,{get:()=>null})
 const own=(await w.run('switch')).own_products[0].id
 const url='https://example.org/sauce'
 const {offers}=await w.run('offer',{offer:{url,name:'Соевый соус',channel:D.channels[0],manual:true}})
 const id=offers[0].id
 let price=100,availability='https://schema.org/InStock'
 t.mock.method(global,'fetch',async()=>new Response('<script type="application/ld+json">'+JSON.stringify({
   '@type':'Product',name:'Соевый соус',size:{value:250,unitCode:'MLT'},offers:{price,priceCurrency:'RUB',availability}
 })+'</script>'))
 await w.run('approve',{id})
 const match=(await w.run('propose',{id,own})).matches.at(-1)
 await w.run('match',{id:match.id,status:'подтверждено'})
 const selection=require('../app/selection.cjs').openSelection(dir)
 const item=selection.run('search',{query:'Соевый соус'}).find(row=>row.url===url)
 assert.equal(selection.run('choose',{id:item.id,add:true})[0].price,100)
 price=120
 await w.run('collect')
 assert.equal(selection.run('state')[0].price,120)
 const book=new Excel.Workbook()
 await book.xlsx.load(await exportComparison(selection.rows()))
 assert.equal(book.getWorksheet('Товары').getCell('G2').value,120)
 availability='https://schema.org/OutOfStock'
 await w.run('collect')
 assert.equal(selection.rows()[0].price,null)
 assert.equal(selection.rows()[0].note,'Товара нет в наличии')
})
test('Каталожная строка и её старая копия получают цену из мониторинга',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'srez-catalog-monitor-'))
 t.after(()=>fs.rm(dir,{recursive:true}))
 const D=require('../app/domain.cjs'),{openWorkspace}=require('../app/workspace.cjs')
 const {openSelection}=require('../app/selection.cjs')
 const w=openWorkspace(dir,{get:()=>null})
 const own=(await w.run('switch')).own_products[0].id,item=catalog[0],neighbor=catalog[1]
 const selection=openSelection(dir)
 assert.equal(item.url,neighbor.url)
 selection.run('choose',{id:item.id,add:true})
 const {offers}=await w.run('offer',{offer:{...item,channel:D.channels[0]}})
 const id=offers[0].id
 await w.run('approve',{id})
 const match=(await w.run('propose',{own,id})).matches.at(-1)
 await w.run('match',{id:match.id,status:'подтверждено'})
 t.mock.method(global,'fetch',async()=>Response.json({name:item.name,price:200,currency:'RUB',net:item.size,count:1,unit:item.unit}))
 await w.run('collect')
 const rows=selection.run('search',{query:''})
 assert.deepEqual(rows.filter(row=>row.url===item.url&&row.name===item.name).map(row=>row.id),[item.id])
 assert.equal(rows.find(row=>row.id===neighbor.id).price,neighbor.price)
 const legacyId='legacy-'+match.rival
 await fs.writeFile(path.join(dir,'comparison.json'),JSON.stringify([item,{...item,id:legacyId}]))
 const restored=openSelection(dir)
 assert.deepEqual(restored.rows().map(row=>[row.id,row.price]),[[item.id,200]])
 assert.equal(selection.rows()[0].price,200)
 const book=new Excel.Workbook()
 await book.xlsx.load(await exportComparison(selection.rows()))
 assert.equal(book.getWorksheet('Товары').getCell('G2').value,200)
 assert.equal(book.getWorksheet('Товары').getCell('H2').value,null)
 assert.deepEqual(restored.run('choose',{id:legacyId,add:false}),[])
})
test('Переименование веб-карточки сохраняет связь с выбранной строкой каталога',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'srez-renamed-catalog-'))
 t.after(()=>fs.rm(dir,{recursive:true}))
 const D=require('../app/domain.cjs'),{openWorkspace}=require('../app/workspace.cjs')
 const {openSelection}=require('../app/selection.cjs')
 const w=openWorkspace(dir,{get:()=>null})
 const own=(await w.run('switch')).own_products[0].id
 const item=catalog.find(row=>row.id==='example-7')
 let name=item.name,price=180
 t.mock.method(global,'fetch',async()=>Response.json({name,price,net:item.size,unit:item.unit,count:1,currency:'RUB'}))
 const selection=openSelection(dir)
 selection.run('choose',{id:item.id,add:true})
 const {offers}=await w.run('offer',{offer:{...item,channel:D.channels[0],fromWeb:true}})
 const id=offers[0].id
 await w.run('approve',{id})
 const match=(await w.run('propose',{own,id})).matches.at(-1)
 await w.run('match',{id:match.id,status:'подтверждено'})
 name+=' · скидка'
 price=190
 await w.run('collect')
 assert.deepEqual(openSelection(dir).rows().map(row=>[row.id,row.name,row.price]),[[item.id,name,190]])
 assert.equal(selection.run('search',{query:''}).filter(row=>row.url===item.url).length,1)
})

test('Ответ по одному товару на общей ссылке не меняет остаток другого',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'srez-shared-source-stock-'))
 t.after(()=>fs.rm(dir,{recursive:true}))
 const D=require('../app/domain.cjs'),{openWorkspace}=require('../app/workspace.cjs')
 const w=openWorkspace(dir,{get:()=>null})
 const own=(await w.run('switch')).own_products[0].id
 const [item,neighbor]=catalog
 let card={name:neighbor.name,status:'недоступен',outOfStock:true}
 t.mock.method(global,'fetch',async()=>Response.json(card))
 const {offers}=await w.run('offer',{offer:{...item,channel:D.channels[0],fromWeb:true}})
 const id=offers[0].id
 await w.run('approve',{id})
 const match=(await w.run('propose',{own,id})).matches.at(-1)
 await w.run('match',{id:match.id,status:'подтверждено'})
 let row=(await w.run('collect')).rows.find(row=>row.match===match.id)
 assert.equal(row.outOfStock,false)
 assert.equal(row.last.price,item.price)
 assert.equal(row.rival,item.name)
 card={...card,name:item.name}
 row=(await w.run('collect')).rows.find(row=>row.match===match.id)
 assert.equal(row.outOfStock,true)
})

test('Открытое сравнение обновляет цену после автосбора',async()=>{
 const vm=require('node:vm')
 const nodes=new Map()
 const document={
   querySelector(selector){
     if(!nodes.has(selector))nodes.set(selector,{value:'',classList:{toggle(){}}})
     return nodes.get(selector)
   },
   querySelectorAll:()=>[],
   addEventListener(){}
 }
 let price=100,refresh
 const selected=()=>[{id:'test',name:'Соус',price}]
 const monitor={
   async call(type){
     if(type==='watch:view')return {settings:{minutes:15},rows:[],matches:[],attention_rules:[{threshold:5}]}
     return selected()
   },
   onRefresh(callback){refresh=callback}
 }
 const context=vm.createContext({document,window:{monitor},clearTimeout})
 for(const name of ['view.js','actions.js']){
   vm.runInContext(await fs.readFile(path.join(__dirname,'../ui',name),'utf8'),context)
 }
 await document.querySelector('#compareTab').onclick()
 assert.match(document.querySelector('#comparison').innerHTML,/100 ₽/)
 price=120
 await refresh()
 assert.match(document.querySelector('#comparison').innerHTML,/120 ₽/)
})
test('Перенос из сравнения сохраняет мультиупаковку, валюту и курс наблюдения',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'srez-transfer-pack-'))
 t.after(()=>fs.rm(dir,{recursive:true}))
 const D=require('../app/domain.cjs'),{openWorkspace}=require('../app/workspace.cjs')
 const {openSelection}=require('../app/selection.cjs')
 const w=openWorkspace(dir,{get:()=>null})
 const channel=D.channels[0],name='Соус мультиупаковка',url='https://example.org/offer'
 const original={name,price:2,currency:'USD',net:100,count:2,unit:'мл',configuration:'с дозатором'}
 t.mock.method(global,'fetch',async()=>Response.json(original))
 async function add(own,offer){
   const {offers}=await w.run('offer',{offer})
   const id=offers.find(row=>row.url===url).id
   await w.run('approve',{id})
   return (await w.run('propose',{own,id})).matches.at(-1)
 }
 const own=(await w.run('switch')).own_products[0].id
 await add(own,{name,url,channel,manual:true})
 const selected=openSelection(dir).run('search',{query:name}).find(row=>row.url===url)
 assert.equal(selected.size,200)
 assert.equal(selected.price,180)
 const demoOwn=(await w.run('switch')).own_products[0].id
 await w.run('settings',{minutes:0,threshold:5,usd:100,cny:12,provider:'DeepSeek'})
 const moved=await add(demoOwn,{...selected,channel})
 const initial=w.view().price_snapshots.find(shot=>shot.rival===moved.rival)
 for(const field of ['price','currency','net','count','unit','configuration'])assert.equal(initial[field],original[field])
 assert.equal(initial.rate,90)
 assert.equal(initial.time,selected.observed)
 await w.run('match',{id:moved.id,status:'подтверждено'})
 const state=await w.run('collect')
 assert.equal(state.rows.find(row=>row.match===moved.id).status,'подтверждено')
 assert.ok(!state.change_events.some(event=>event.rival===moved.rival&&event.type==='Фасовка изменилась'))
})

test('Ручная цена не возвращает товар без остатка в сравнение и XLSX',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'srez-transfer-stock-'))
 t.after(()=>fs.rm(dir,{recursive:true}))
 const D=require('../app/domain.cjs'),{openWorkspace}=require('../app/workspace.cjs')
 const w=openWorkspace(dir,{get:()=>null})
 const own=(await w.run('switch')).own_products[0].id
 await w.run('product',{id:own,name:'Мидикам',min:100,max:150,net:250,unit:'мл',count:1})
 const url='https://example.org/offer',name='Соус для проверки остатка'
 let card={name,price:125,currency:'RUB',net:250,count:1,unit:'мл'}
 t.mock.method(global,'fetch',async()=>card?Response.json(card):new Response(null,{status:503}))
 const {offers}=await w.run('offer',{offer:{url,name,channel:D.channels[0],manual:true}})
 const id=offers[0].id
 await w.run('approve',{id})
 const match=(await w.run('propose',{own,id})).matches.at(-1)
 await w.run('match',{id:match.id,status:'подтверждено'})
 const selection=require('../app/selection.cjs').openSelection(dir)
 const item=selection.run('search',{query:name}).find(row=>row.url===url)
 selection.run('choose',{id:item.id,add:true})
 const original=card
 card={status:'недоступен',outOfStock:true}
 await w.run('collect')
 card=null
 await w.run('collect')
 const state=await w.run('observation',{...original,match:match.id,price:100})
 assert.equal(state.price_snapshots.at(-1).price,100)
 const row=state.rows.find(row=>row.match===match.id)
 assert.equal(row.outOfStock,true)
 assert.equal(row.diff,null)
 assert.equal(row.price,null)
 assert.equal(state.change_events.at(-1).type,'Источник недоступен')
 assert.equal(selection.rows()[0].price,null)
 const book=new Excel.Workbook()
 await book.xlsx.load(await exportComparison(selection.rows()))
 assert.equal(book.getWorksheet('Товары').getCell('G2').value,null)
 card={...original,price:150}
 const restored=await w.run('collect')
 assert.equal(restored.rows.find(row=>row.match===match.id).outOfStock,false)
 assert.equal(selection.rows()[0].price,150)
 assert.ok(Math.abs(restored.change_events.findLast(event=>event.type==='Изменение удельной цены').pct-20)<1e-8)
})
test('Поиск и сравнение по условиям исходного листа',()=>{
 assert.equal(catalog.length,37)
 assert.ok(searchCatalog(catalog,'prb wildberries').length)
 assert.equal(values(catalog[0]).position,'ниже')
 assert.equal(values({...catalog[0],size:401}).position,'')
 assert.equal(values({...catalog[0],price:null}).per100,null)
})
test('Excel сохраняет выбор, цены, ссылки и формулы',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'srez-export-'))
 const file=path.join(dir,'report.xlsx')
 try{
  await exportComparison([catalog[0],catalog.at(-1)],file)
  const book=new Excel.Workbook();await book.xlsx.readFile(file)
  const sh=book.getWorksheet('Товары')
  assert.equal(sh.rowCount,3);assert.equal(sh.columnCount,18)
  assert.equal(sh.getCell('J2').result,164/150*100)
  assert.equal(sh.getCell('P2').hyperlink,catalog[0].url)
  assert.equal(sh.getCell('G3').value,null)
  assert.equal(book.getWorksheet('Параметры').getCell('B3').value,250)
 }finally{await fs.rm(dir,{recursive:true})}
})

test('Отчёт мониторинга показывает ручную цену рядом с товаром после сбоя автосбора',async()=>{
 const D=require('../app/domain.cjs'),{report}=require('../app/report.cjs')
 const db=D.seed(false),own=D.product(db,{name:'Кетчуп',min:190,max:210,net:600,count:1,unit:'г'})
 const url='https://example.org/ketchup'
 const match=D.candidate(db,{own:own.id,url,name:'Кетчуп томатный Heinz',channel:D.channels[0],confidence:90,closeness:80})
 match.status='подтверждено'
 D.snapshot(db,match.rival,{price:200,currency:'RUB',net:600,count:1,unit:'г'},'2026-12-06T05:04:00Z',{manual:true})
 D.snapshot(db,match.rival,{status:'недоступен'},'2026-12-06T05:14:00Z')
 const book=new Excel.Workbook()
 await book.xlsx.load(await report(db))
 const monitor=book.getWorksheet('Мониторинг')
 assert.equal(monitor.getCell('C3').value,'Последняя цена упаковки')
 assert.equal(monitor.getCell('B4').value,'Кетчуп томатный Heinz')
 assert.equal(monitor.getCell('C4').value,200)
 assert.equal(monitor.getCell('D4').value,'RUB')
 assert.equal(monitor.getCell('E4').value,'Вручную')
 assert.equal(monitor.getCell('F4').value.toISOString(),'2026-12-06T05:04:00.000Z')
 assert.equal(monitor.getCell('G4').value,'недоступен')
 assert.equal(monitor.getCell('I4').value,null)
 assert.equal(monitor.getCell('O4').hyperlink,url)
 assert.equal(book.getWorksheet('История').getCell('B4').value,200)
})
