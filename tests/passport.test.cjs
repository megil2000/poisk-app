const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path')
const D=require('../app/domain.cjs'),{openWorkspace}=require('../app/workspace.cjs')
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
