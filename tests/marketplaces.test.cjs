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
