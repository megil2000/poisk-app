const test=require('node:test')
const assert=require('node:assert/strict')
const {regionalSearch}=require('../app/regional-search.cjs')
const {channels}=require('../app/domain.cjs')
test('Поиск маркетплейсов передаёт запрос и сохраняет только товарные ссылки',async()=>{
  const result=await regionalSearch('соевый соус','marketplaces',async href=>{
    const url=new URL(href),ozon=url.hostname.includes('ozon')
    assert.equal(url.searchParams.get(ozon?'text':'search'),'соевый соус')
    const path=ozon?'/product/sous-123/':'/catalog/456/detail.aspx'
    return {ok:true,text:async()=>'<a href="'+path+'?ref=1"><img alt="Соевый соус"></a><a href="/catalog/">Раздел</a><a href="https://example.com'+path+'">Чужой сайт</a>'}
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
