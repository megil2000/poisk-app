const test=require('node:test')
const assert=require('node:assert/strict')
const {regionalSearch}=require('../app/regional-search.cjs')
const {channels}=require('../app/domain.cjs')
test('Поиск маркетплейсов передаёт запрос и сохраняет только товарные ссылки',async()=>{
  const result=await regionalSearch('соевый соус','marketplaces',async href=>{
    const url=new URL(href),ozon=url.hostname.includes('ozon')
    assert.equal(url.searchParams.get(ozon?'text':'search'),'соевый соус')
    const path=ozon?'/product/sous-123/':'/catalog/456/detail.aspx'
    return new Response('<a href="'+path+'?ref=1"><img alt="Соевый соус"></a><a href="/catalog/">Раздел</a><a href="https://example.com'+path+'">Чужой сайт</a>')
  })
  assert.deepEqual(result.offers.map(o=>o.market),['Ozon','Wildberries'])
  assert.ok(result.offers.every(o=>o.name==='Соевый соус'&&o.channel===channels[0]&&!o.url.includes('?')))
})

test('FarPost читает кириллицу из Windows-1251 и UTF-8',async()=>{
  for(const [header,meta,legacy] of [
    ['text/html; charset=windows-1251','',true],
    ['text/html','<meta charset="windows-1251">',true],
    ['text/html','',true],
    ['text/html','',false]
  ]){
    const result=await regionalSearch('соус','farpost',async href=>{
      const path=new URL(href).pathname
      const title=legacy?Buffer.from([0xd1,0xee,0xf3,0xf1]):Buffer.from('Соус')
      const html=Buffer.concat([Buffer.from(meta+'<a href="'+path+'sous-123.html">'),title,Buffer.from('</a>')])
      return new Response(html,{headers:{'Content-Type':header}})
    })
    assert.deepEqual(result.offers.map(o=>o.name),['Соус','Соус'])
  }
})

test('FarPost распознаёт ссылки с префиксом g и отделяет пустую выдачу',async()=>{
  const result=await regionalSearch('кетчуп','farpost',async href=>{
    if(new URL(href).pathname.startsWith('/khabarovsk/'))return new Response('По вашему запросу нет предложений')
    return new Response('<a data-role="bulletin-link" href="/vladivostok/food/other/ketchup-g18540824143.html">Кетчуп Heinz</a>')
  })
  assert.deepEqual(result.offers.map(o=>o.name),['Кетчуп Heinz'])
  assert.match(result.reports[1].status,/ничего не найдено/)
})

test('Поиск различает перенаправления Ozon и отказ Wildberries',async t=>{
  t.mock.method(global,'fetch',async()=>Response.json({web:{results:[]}}))
  const result=await regionalSearch('кетчуп','marketplaces',async href=>{
    if(new URL(href).hostname.includes('ozon'))throw new TypeError('fetch failed',{cause:new Error('redirect count exceeded')})
    return new Response(null,{status:498})
  })
  assert.match(result.reports[0].status,/перенаправлял запрос/)
  assert.match(result.reports[1].status,/отклонила запрос \(HTTP 498\)/)
  assert.equal(result.offers.length,0)
})
