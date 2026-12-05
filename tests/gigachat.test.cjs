const test=require('node:test'),assert=require('node:assert/strict')
const {createClient,scopes}=require('../app/gigachat.cjs')
const {webOffers}=require('../app/web-offers.cjs')
test('Обмен ключа, выбор модели, кэш токена и повтор после 401',async()=>{
  let grants=0,chats=0
  const client=createClient(async(url,opts)=>{
    if(url.endsWith('/oauth')){
      assert.equal(opts.headers.Authorization,'Basic example')
      assert.equal(opts.body,'scope=GIGACHAT_API_PERS')
      assert.match(opts.headers.RqUID,/^[0-9a-f-]{36}$/)
      return Response.json({access_token:'token'+(++grants),expires_at:Date.now()+1800000})
    }
    assert.equal(opts.headers.Authorization,'Bearer token'+grants)
    if(url.endsWith('/models'))return Response.json({data:[{id:'GigaChat-2'}]})
    assert.equal(JSON.parse(opts.body).model,'GigaChat-2')
    if(++chats===1)return new Response('',{status:401})
    return Response.json({choices:[{message:{content:'JSON\n\n{"ids":[0]}'}}]})
  })
  assert.equal(await client.model('Basic example',scopes[0]),'GigaChat-2')
  assert.deepEqual(await client.complete('example',scopes[0],'Тест'),{ids:[0]})
  assert.equal(grants,2);assert.equal(chats,2)
})
test('Неверный ключ GigaChat не попадает в ошибку',async()=>{
 const client=createClient(async()=>new Response('sensitive-body',{status:403}))
 await assert.rejects(client.model('private-key',scopes[0]),e=>e.message.includes('403')&&!e.message.includes('private-key')&&!e.message.includes('sensitive-body'))
})
test('Новые ссылки из поисковой выдачи остаются без цены до проверки',async()=>{
 const original=global.fetch
 try{
  global.fetch=async()=>Response.json({web:{results:[{title:'Соус',url:'https://example.org/item'},{title:'Ошибка',url:'javascript:void(0)'}]}})
  const offers=await webOffers('соус','example')
  assert.equal(offers.length,1);assert.equal(offers[0].fromWeb,true);assert.equal(offers[0].price,undefined)
 }finally{global.fetch=original}
})
test('При недоступности основного адреса список моделей и чат используют доступный API Сбера',async()=>{
 const urls=[]
 const client=createClient(async(url)=>{
   urls.push(url)
   if(url.endsWith('/oauth'))return Response.json({access_token:'token',expires_at:Date.now()+1800000})
   if(url.startsWith('https://api.giga.chat/'))throw Error('net::ERR_CONNECTION_TIMED_OUT')
   if(url.endsWith('/models'))return Response.json({data:[{id:'GigaChat-2'}]})
   return Response.json({choices:[{message:{content:'{"ok":true}'}}]})
 })
 await client.model('example',scopes[0])
 await client.model('example',scopes[0],true)
 assert.deepEqual(await client.complete('example',scopes[0],'Тест'),{ok:true})
 assert.equal(urls.filter(u=>u.endsWith('/models')).length,3)
 assert.equal(urls.at(-1),'https://gigachat.devices.sberbank.ru/api/v1/chat/completions')
})
