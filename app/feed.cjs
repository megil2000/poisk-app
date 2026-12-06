const {requireValue}=require('./domain.cjs')
const {decodeHtml}=require('./html-encoding.cjs')
const codes={MLT:'мл',LTR:'л',GRM:'г',KGM:'кг',C62:'шт',ml:'мл',kg:'кг',g:'г',l:'л'}
function readFeed(text){
 const raw=text.trim()
 if(raw.startsWith('{')||raw.startsWith('['))return JSON.parse(raw)
 const blocks=raw.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/gi)
 const products=[]
 function visit(item){
  if(Array.isArray(item)){item.forEach(visit);return}
  if(!item||typeof item!=='object')return
  if([item['@type']].flat().includes('Product'))products.push(item)
  if(item['@graph'])visit(item['@graph'])
 }
 for(const block of blocks){try{visit(JSON.parse(block[1]))}catch{/* Страница может содержать дополнительные блоки разметки. */}}
 requireValue(products.length===1,'Нужна однозначная карточка Product')
 const product=products[0],offers=[product.offers].flat()
 if(offers.length===1&&/^(?:(?:https?:\/\/schema\.org\/)|schema:)?(?:OutOfStock|SoldOut|Discontinued)$/i.test(String(offers[0]?.availability||'').trim())){
   return {name:product.name,status:'недоступен',outOfStock:true}
 }
 requireValue(offers.length===1&&offers[0]?.price!=null,'Нужно одно предложение с ценой')
 const size=product.size||product.weight
 requireValue(size?.value!=null,'В разметке отсутствует нетто')
 const label=size.unitCode||size.unitText
 return {name:product.name,price:Number(offers[0].price),currency:offers[0].priceCurrency,net:Number(size.value),unit:codes[label]||label,count:Number(product.numberOfItems??1)}
}
async function readSource(url){
 const res=await fetch(url,{headers:{Accept:'application/json, text/html'},signal:AbortSignal.timeout(8000)})
 requireValue(res.ok,'HTTP '+res.status)
 const reader=res.body.getReader(),chunks=[]
 let size=0
 while(true){
  const part=await reader.read()
  if(part.done)break
  size+=part.value.length
  if(size>4*1024*1024){await reader.cancel();throw Error('Карточка превышает 4 МБ')}
  chunks.push(part.value)
 }
 const bytes=Buffer.concat(chunks)
 const contentType=res.headers.get('content-type')||''
 const json=/\bjson\b/i.test(contentType.split(';')[0])||/^[\s\uFEFF]*[\[{]/.test(bytes.subarray(0,128).toString('utf8'))
 return readFeed(json?new TextDecoder('utf-8',{fatal:true}).decode(bytes):decodeHtml(bytes,contentType))
}
module.exports={readFeed,readSource}
