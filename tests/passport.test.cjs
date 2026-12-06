const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path')
const D=require('../app/domain.cjs'),{openWorkspace}=require('../app/workspace.cjs')

test('Поиск по каталогу сохраняет результаты при сбое ИИ',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'srez-ai-fallback-'))
 t.after(()=>fs.rm(dir,{recursive:true}))
 const w=openWorkspace(dir,{get:value=>value||'',set:value=>value})
 const own=(await w.run('switch')).own_products[0].id
 await w.run('settings',{minutes:15,threshold:5,usd:90,cny:12,provider:'DeepSeek',key:'test-fixture'})
 const ai=t.mock.method(require('../app/service.cjs'),'ai',async()=>{throw Error('HTTP 503')})
 const expected=require('../app/comparison.cjs').searchCatalog(require('../app/comparison.cjs').catalog,'соус')
 for(const query of ['соус','']){
   const state=await w.run('discover',{own,query,coverage:'catalog'})
   assert.match(state.message,/Поиск выполнен без ИИ/)
   assert.equal(state.lastDiscovery.query,'соус')
   assert.equal(state.lastDiscovery.offerIds.length,expected.length)
   assert.ok(state.offers.every(offer=>offer.discoveredBy==='Поиск по каталогу'))
 }
 assert.deepEqual(ai.mock.calls.map(call=>call.arguments[3]),['selection','query'])
})

test('При сбое ИИ можно предложить пару и сохранить локальную сводку',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'srez-local-matching-and-summary-'))
 t.after(()=>fs.rm(dir,{recursive:true}))
 const w=openWorkspace(dir,{get:value=>value||'',set:value=>value})
 const own=w.view().own_products[0].id
 await w.run('settings',{minutes:15,threshold:5,usd:90,cny:12,provider:'DeepSeek',key:'test-fixture'})
 t.mock.method(global,'fetch',async()=>new Response(null,{status:503}))
 const {offers}=await w.run('offer',{offer:{url:'https://example.org/offer',name:'Соевый соус',channel:D.channels[0]}})
 const id=offers[0].id
 await w.run('approve',{id})
 const state=await w.run('propose',{own,id})
 assert.equal(state.matches.at(-1).method,'Локальный подбор')
 assert.equal(state.matches.at(-1).status,'предложено')
 assert.match(state.message,/ручной проверки/)
 const summarized=await w.run('summary')
 assert.equal(summarized.ai_summaries.at(-1).provider,'Локальная сводка')
 assert.ok(summarized.ai_summaries.at(-1).events.length)
 assert.match(summarized.message,/Сводка сохранена/)
})

test('Изменение курса сохраняет рублёвую историю и основание события',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'srez-observed-rate-'))
 t.after(()=>fs.rm(dir,{recursive:true}))
 const db=D.seed(),rival=db.matches[0].rival
 const input={price:2,currency:'USD',net:250,count:1,unit:'мл'}
 const previous=D.snapshot(db,rival,input)
 delete previous.rate
 await fs.writeFile(path.join(dir,'demo.json'),JSON.stringify(db))
 const keys={get:()=>null},w=openWorkspace(dir,keys)
 const original=w.view().change_events.at(-1)
 const settings={minutes:15,threshold:5,usd:100,cny:12,provider:'DeepSeek'}
 const changed=await w.run('settings',settings)
 assert.equal(changed.price_snapshots.find(shot=>shot.id===previous.id).packRub,180)
 assert.deepEqual(changed.change_events.at(-1),original)
 const recorded=await w.run('observation',{...input,match:db.matches[0].id})
 assert.equal(recorded.price_snapshots.at(-1).packRub,200)
 assert.ok(Math.abs(recorded.change_events.at(-1).pct-(200/180-1)*100)<1e-8)
 const summarized=await w.run('summary')
 assert.match(summarized.ai_summaries.at(-1).body,/11,1 %\)\. 2 USD \(180 ₽\).*→ 2 USD \(200 ₽\)/)
 const restored=openWorkspace(dir,keys).view()
 assert.equal(restored.price_snapshots.find(shot=>shot.id===previous.id).packRub,180)
 assert.equal(restored.price_snapshots.at(-1).packRub,200)
})

test('Рабочий автосбор продолжает работать при открытом демо',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'srez-profile-timers-'))
 t.after(()=>fs.rm(dir,{recursive:true}))
 const keys={get:()=>null},w=openWorkspace(dir,keys)
 const settings={minutes:0,threshold:5,usd:90,cny:12,provider:'DeepSeek'}
 await w.run('settings',settings)
 const own=(await w.run('switch')).own_products[0].id
 await w.run('settings',{...settings,minutes:2})
 const {offers}=await w.run('offer',{offer:{url:'https://example.org/offer',name:'Соевый соус',manual:true,channel:D.channels[0]}})
 let price=100
 t.mock.method(global,'fetch',async()=>Response.json({name:'Соевый соус',net:250,count:1,unit:'мл',price,currency:'RUB'}))
 const id=offers[0].id
 await w.run('approve',{id})
 const match=(await w.run('propose',{own,id})).matches.at(-1)
 await w.run('match',{id:match.id,status:'подтверждено'})
 await w.run('switch')
 const reopened=openWorkspace(dir,keys),timers=new Map()
 t.mock.method(global,'setTimeout',(callback,delay)=>{
   const timer=Symbol('timer')
   timers.set(timer,{callback,delay})
   return timer
 })
 t.mock.method(global,'clearTimeout',timer=>timers.delete(timer))
 reopened.startAutoCollect(()=>{})
 assert.equal(timers.size,1)
 const [{callback,delay}]=timers.values()
 assert.equal(delay,120000)
 price=120
 await callback()
 assert.equal(reopened.view().settings.demo,true)
 assert.equal((await reopened.run('switch')).rows.find(row=>row.match===match.id).last.price,120)
 assert.equal(timers.size,1)
 await reopened.run('settings',settings)
 assert.equal(timers.size,0)
})

test('Карточка с неподдерживаемой фасовкой допускает ручную проверку пары',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'srez-incomplete-card-'))
 t.after(()=>fs.rm(dir,{recursive:true}))
 const w=openWorkspace(dir,{get:()=>null})
 const own=w.view().own_products[0].id,url='https://example.org/offer'
 t.mock.method(global,'fetch',async()=>Response.json({name:'Соевый соус',net:12,count:1,unit:'унция',price:300,currency:'RUB'}))
 const added=await w.run('offer',{offer:{url,name:'Соевый соус',channel:D.channels[0],manual:true}})
 const id=added.offers[0].id
 await w.run('approve',{id})
 const proposed=await w.run('propose',{own,id})
 const match=proposed.matches.at(-1)
 assert.equal(match.status,'предложено')
 assert.ok(!proposed.price_snapshots.some(shot=>shot.rival===match.rival))
 await w.run('match',{id:match.id,status:'подтверждено'})
 const observed=await w.run('observation',{match:match.id,price:300,currency:'RUB',net:340,count:1,unit:'мл'})
 assert.equal(observed.rows.find(row=>row.match===match.id).last.price,300)
})
test('Удаление товара сохраняет историю и прекращает мониторинг после перезапуска',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'srez-archive-'))
 t.after(()=>fs.rm(dir,{recursive:true}))
 const keys={get:()=>null},w=openWorkspace(dir,keys),before=w.view()
 const own=before.own_products[0].id
 assert.ok(before.rows.length)
 await w.run('archiveProduct',{id:own})
 const after=openWorkspace(dir,keys).view()
 assert.ok(after.own_products.find(p=>p.id===own).archived)
 assert.equal(after.rows.length,0)
 assert.equal(after.matches.length,0)
 assert.deepEqual(after.change_events,before.change_events)
 assert.deepEqual(after.price_snapshots,before.price_snapshots)
 await assert.rejects(w.run('discover',{own}),/удалён/)
})
test('Удаление наблюдаемой пары сохраняет историю и оставляет другие пары источника',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'srez-delete-match-'))
 t.after(()=>fs.rm(dir,{recursive:true}))
 const keys={get:()=>null},w=openWorkspace(dir,keys)
 const firstOwn=(await w.run('switch')).own_products[0].id
 const secondOwn=(await w.run('product',{name:'Другой соус',description:'Для салата'})).own_products.at(-1).id
 let price=100
 const fetch=t.mock.method(global,'fetch',async()=>Response.json({name:'Соевый соус',price,currency:'RUB',net:250,count:1,unit:'мл'}))
 const {offers}=await w.run('offer',{offer:{name:'Соевый соус',url:'https://example.org/offer',manual:true,channel:D.channels[0]}})
 const id=offers[0].id
 await w.run('approve',{id})
 const first=(await w.run('propose',{own:firstOwn,id})).matches.at(-1)
 const second=(await w.run('propose',{own:secondOwn,id})).matches.at(-1)
 assert.equal(first.rival,second.rival)
 for(const match of [first,second])await w.run('match',{id:match.id,status:'подтверждено'})
 price=120
 const {change_events}=await w.run('collect')
 await w.run('decision',{event:change_events.at(-1).id,choice:'уточнить',comment:'Проверить цену'})
 const {rows}=await w.run('deleteMatch',{id:first.id})
 assert.deepEqual(rows.map(row=>row.match),[second.id])
 price=140
 assert.equal((await w.run('collect')).rows[0].last.price,140)
 await w.run('match',{id:second.id,status:'приостановлено'})
 await w.run('deleteMatch',{id:second.id})
 const reopened=openWorkspace(dir,keys),before=reopened.view()
 assert.equal(before.matches.length,0)
 assert.equal(before.rows.length,0)
 assert.equal(before.decisions.at(-1).comment,'Проверить цену')
 assert.equal(before.price_snapshots.at(-1).price,140)
 const collectedCalls=fetch.mock.callCount()
 assert.deepEqual((await reopened.run('collect')).price_snapshots,before.price_snapshots)
 assert.equal(fetch.mock.callCount(),collectedCalls)
 const added=(await reopened.run('propose',{own:firstOwn,id})).matches.at(-1)
 assert.notEqual(added.id,first.id)
 assert.equal(added.rival,first.rival)
})
test('Поиск сохраняет более сорока предложений и повторно показывает сохранённые',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'srez-many-'))
 t.after(()=>fs.rm(dir,{recursive:true}))
 const w=openWorkspace(dir,{get:()=>null})
 const own=w.view().own_products[0].id
 t.mock.method(global,'fetch',async href=>{
   const base=new URL(href).pathname
   return new Response(Array.from({length:45},(_,i)=>'<a href="'+base+'sous-g'+(1000+i)+'.html">Соус '+i+'</a>').join(''))
 })
 const search=()=>w.run('discover',{own,query:'соус',coverage:'farpost'})
 const found=await search()
 assert.equal(found.lastDiscovery.offerIds.length,90)
 assert.deepEqual((await search()).lastDiscovery.offerIds,found.lastDiscovery.offerIds)
})
test('Выдача FarPost отделена от каталога при повторном и пустом поиске',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'srez-discovery-'))
 t.after(()=>fs.rm(dir,{recursive:true}))
 const w=openWorkspace(dir,{get:()=>null})
 const own=w.view().own_products[0].id
 const catalog=await w.run('discover',{own,query:'соус',coverage:'catalog'})
 assert.ok(catalog.lastDiscovery.offerIds.length)
 let empty=false
 let title='Соус'
 t.mock.method(global,'fetch',async href=>{
   const city=new URL(href).pathname
   return new Response(empty?'Ничего не найдено':'<a href="'+city+'sous-g123.html">'+title+'</a>')
 })
 const search=()=>w.run('discover',{own,query:'соус',coverage:'farpost'})
 const found=await search()
 assert.equal(found.lastDiscovery.offerIds.length,2)
 for(const id of found.lastDiscovery.offerIds)assert.match(found.offers.find(o=>o.id===id).market,/FarPost/)
 title='Соус · действует скидка'
 const repeat=await search()
 assert.deepEqual(repeat.lastDiscovery.offerIds,found.lastDiscovery.offerIds)
 assert.equal(repeat.offers.length,found.offers.length)
 assert.equal(repeat.offers.find(o=>o.id===found.lastDiscovery.offerIds[0]).name,title)
 const savedTitle=title
 title='Соус �'
 const damaged=await search()
 assert.equal(damaged.offers.find(o=>o.id===found.lastDiscovery.offerIds[0]).name,savedTitle)
 const restored=openWorkspace(dir,{get:()=>null}).view().lastDiscovery
 assert.equal(restored.own,own)
 assert.equal(restored.inputQuery,'соус')
 assert.equal(restored.coverage,'farpost')
 empty=true
 const none=await search()
 assert.deepEqual(none.lastDiscovery.offerIds,[])
 assert.equal(none.offers.length,found.offers.length)
})
test('После смены заголовка карточки пары продолжают делить историю источника',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'srez-renamed-card-'))
 t.after(()=>fs.rm(dir,{recursive:true}))
 const w=openWorkspace(dir,{get:()=>null})
 const own=w.view().own_products[0].id
 const second=(await w.run('product',{name:'Другой соус',description:'Для салата'})).own_products.at(-1).id
 let title='Соевый соус',price=180
 t.mock.method(global,'fetch',async href=>{
   const url=new URL(href)
   if(url.pathname.endsWith('.html'))return Response.json({name:title,net:250,count:1,unit:'мл',price,currency:'RUB'})
   return new Response('<a href="'+url.pathname+'sous-g123.html">'+title+'</a>')
 })
 const search=()=>w.run('discover',{own,query:'соус',coverage:'farpost'})
 const id=(await search()).lastDiscovery.offerIds[0]
 await w.run('approve',{id})
 const first=(await w.run('propose',{id,own})).matches.at(-1)
 await w.run('match',{id:first.id,status:'подтверждено'})
 title='Соевый соус · скидка'
 price=190
 const collected=await w.run('collect')
 const row=collected.rows.find(row=>row.match===first.id)
 assert.equal(row.receipt,'получено')
 assert.equal(row.last.price,190)
 assert.equal(row.rival,title)
 assert.equal(collected.offers.find(o=>o.id===id).name,title)
 await search()
 const next=(await w.run('propose',{id,own:second})).matches.at(-1)
 assert.notEqual(next.id,first.id)
 assert.equal(next.rival,first.rival)
 await assert.rejects(w.run('propose',{id,own}),/уже добавлена/)
 await w.run('match',{id:next.id,status:'подтверждено'})
 const monitored=await w.run('observation',{match:first.id,price:200,currency:'RUB',net:250,count:1,unit:'мл'})
 assert.equal(monitored.rows.find(row=>row.match===next.id).last.price,200)
})
test('Ручная цена сохраняется с источником и не имитирует восстановление автосбора',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'srez-observation-'))
 t.after(()=>fs.rm(dir,{recursive:true}))
 const keys={get:()=>null},w=openWorkspace(dir,keys)
 const row=w.view().rows.find(r=>r.receipt==='недоступен')
 const p={match:row.match,price:2,currency:'USD',unit:'мл',net:100,count:2}
 const initial=w.view().price_snapshots.length
 await assert.rejects(w.run('observation',{...p,count:0}),/количество/)
 assert.equal(w.view().price_snapshots.length,initial)
 await w.run('observation',p)
 const state=openWorkspace(dir,keys).view(),shot=state.price_snapshots.at(-1)
 assert.equal(shot.manual,true)
 assert.equal(shot.packRub,180)
 assert.equal(shot.unitPrice,900)
 const monitored=state.rows.find(r=>r.match===row.match)
 assert.equal(monitored.receipt,'недоступен')
 assert.equal(monitored.time,row.time)
 assert.equal(monitored.last.id,shot.id)
 assert.equal(state.rows.find(r=>r.match===row.match).diff,null)
 const events=state.change_events.filter(e=>e.snapshot===shot.id)
 assert.deepEqual(events.map(e=>e.type),['Фасовка изменилась'])
 const history=require('../app/report.cjs').reportData(state).find(([name])=>name==='История')
 assert.deepEqual(history[2].at(-1).slice(-2),['Вручную',row.url])
})
test('Пауза при смене комплектации, история последней цены и восстановление',()=>{
 const db=D.seed(),m=db.matches[0],input={price:225,net:250,unit:'мл',count:1,currency:'RUB'}
 D.snapshot(db,m.rival,{...input,configuration:'с дозатором'})
 assert.equal(m.status,'приостановлено')
 assert.equal(D.rows(db)[0].diff,null)
 const good=D.rows(db)[0].last
 const unavailable=D.snapshot(db,m.rival,{status:'недоступен'})
 assert.equal(D.rows(db)[0].last.id,good.id)
 D.snapshot(db,m.rival,{...input,price:300,configuration:'с дозатором'})
 assert.equal(db.change_events.at(-1).type,'Источник снова доступен')
 assert.equal(db.change_events.at(-1).previous,unavailable.id)
 assert.equal(db.change_events.at(-2).previous,good.id)
 assert.equal(m.status,'приостановлено')
})
test('Обновление старого профиля сохраняет ручной режим сбора',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'srez-migrate-'))
 t.after(()=>fs.rm(dir,{recursive:true}))
 const keys={get:()=>null}
 assert.equal(openWorkspace(dir,keys).view().settings.minutes,15)
 const legacy=D.seed()
 legacy.settings.minutes=0
 await fs.writeFile(path.join(dir,'demo.json'),JSON.stringify(legacy))
 assert.equal(openWorkspace(dir,keys).view().settings.minutes,0)
 assert.equal(openWorkspace(dir,keys).view().settings.minutes,0)
})
test('Источник, предложение, подтверждение, решение и повторное открытие профиля',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'srez-workspace-')),keys={get:()=>null,set:()=>''}
 try{
 const w=openWorkspace(dir,keys),own=w.view().own_products[0].id
 let s=await w.run('discover',{own,query:'соус'})
 const o=s.offers.find(x=>x.demo)
 await assert.rejects(w.run('propose',{own,id:o.id}),/подтвердите источник/)
 await w.run('approve',{id:o.id})
 s=await w.run('propose',{own,id:o.id});const m=s.matches.at(-1)
 assert.equal(m.status,'предложено')
 await w.run('match',{id:m.id,status:'подтверждено'})
 s=await w.run('collect');assert.ok(s.price_snapshots.some(x=>x.rival===m.rival))
 const paused=s.matches.find(x=>x.pauseReason)
 s=await w.run('match',{id:paused.id,status:'подтверждено'})
 assert.equal(s.matches.find(x=>x.id===paused.id).approvedPack.net,s.rows.find(x=>x.match===paused.id).last.net)
 s=await w.run('summary');assert.ok(s.ai_summaries.at(-1).events.length)
 await w.run('decision',{event:s.change_events[0].id,choice:'уточнить',comment:'Проверить цену'})
 assert.equal(openWorkspace(dir,keys).view().decisions.at(-1).comment,'Проверить цену')
 }finally{await fs.rm(dir,{recursive:true})}
})
