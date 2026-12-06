const fs=require('node:fs'),path=require('node:path')
const {catalog,catalogProductsAt,searchCatalog,values}=require('./comparison.cjs')
const {observedRub,isStockObservation}=require('./domain.cjs')

function openSelection(dir){
  const selectionFile=path.join(dir,'comparison.json')
  let selected=fs.existsSync(selectionFile)?JSON.parse(fs.readFileSync(selectionFile,'utf8')):[]
  const present=product=>({...product,...values(product)})

  function currentProducts(){
    const products=new Map(catalog.map(p=>[p.id,p]))
    const aliases=new Map()
    const catalogUpdates=new Map()
    for(const row of selected)if(!products.has(row.id))products.set(row.id,row)
    for(const filename of ['work.json','demo.json']){
      const file=path.join(dir,filename)
      if(!fs.existsSync(file))continue
      const db=JSON.parse(fs.readFileSync(file,'utf8'))
      const sources=new Map(db.sources.map(source=>[source.id,source]))
      const observations=new Map()
      const stock=new Map()
      for(const shot of db.price_snapshots){
        if(shot.status==='получено')observations.set(shot.rival,shot)
        if(isStockObservation(shot))stock.set(shot.rival,shot)
      }
      for(const rival of db.competitor_products){
        const src=sources.get(rival.source)
        if(!src||src.demo)continue
        const stockCheck=stock.get(rival.id)
        const outOfStock=stockCheck?.outOfStock
        const shot=outOfStock?null:observations.get(rival.id)
        const latest=outOfStock?stockCheck:shot
        const unit=shot?.unit??null
        const legacyId='legacy-'+rival.id
        const catalogRows=catalogProductsAt(src.url)
        const base=catalogRows.find(row=>row.id===rival.catalogId)||catalogRows.find(row=>row.name===rival.name)
        const id=base?.id||legacyId
        if(base){
          aliases.set(legacyId,id)
          products.delete(legacyId)
          const previous=catalogUpdates.get(id)
          if(!latest||previous&&(previous.filename!==filename||previous.time>latest.time))continue
          catalogUpdates.set(id,{filename,time:latest.time})
        }
        const sourceObservation=outOfStock?{status:'недоступен',outOfStock:true,time:stockCheck.time}:shot&&{
          price:shot.price,currency:shot.currency,net:shot.net,count:shot.count,unit:shot.unit,
          configuration:shot.configuration,time:shot.time,rate:shot.rate??db.settings.rates[shot.currency],manual:!!shot.manual
        }
        products.set(id,{...base,id,name:rival.name,market:base?.market||src.channel,url:src.url,
          price:shot?observedRub(shot,db.settings.rates):null,
          size:shot?shot.net*shot.count*(['кг','л'].includes(unit)?1000:1):null,
          observed:shot?.time,unit:unit==='кг'?'г':unit==='л'?'мл':unit,
          oldPrice:null,
          sourceObservation,note:outOfStock?'Товара нет в наличии':base?.note,
          origin:base?'Мониторинг · '+(base.origin||'каталог'):'Сохранённая карточка из прежней версии'})
      }
    }
    return {products,aliases}
  }

  function selectedProducts({products,aliases}){
    return [...new Set(selected.map(row=>aliases.get(row.id)||row.id))].map(id=>products.get(id))
  }

  function run(type,p){
    const state=currentProducts()
    const {products,aliases}=state
    switch(type){
      case 'state':return selectedProducts(state).map(present)
      case 'search':{
        const query=String(p.query||'').trim().slice(0,200)
        return searchCatalog([...products.values()],query).map(present)
      }
      case 'choose':{
        const product=products.get(aliases.get(p.id)||p.id)
        if(!product)throw Error('Товар не найден')
        const next=selectedProducts(state).filter(row=>row.id!==product.id)
        if(p.add)next.push(product)
        fs.writeFileSync(selectionFile+'.tmp',JSON.stringify(next))
        fs.renameSync(selectionFile+'.tmp',selectionFile)
        selected=next
        return selected.map(present)
      }
      default:throw Error('Неизвестная команда')
    }
  }

  return {run,rows:()=>selectedProducts(currentProducts()),url(id){
    const {products,aliases}=currentProducts()
    return products.get(aliases.get(id)||id)?.url
  }}
}
module.exports={openSelection}
