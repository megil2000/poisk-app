const fs=require('node:fs'),path=require('node:path')
const {catalog,searchCatalog,values}=require('./comparison.cjs')
function openSelection(dir){
  let selectionFile,selected
const products = new Map(catalog.map(p => [p.id,p]))
function present(p){return {...p,...values(p)}}
function saved(){return selected.map(present)}
function importPrevious(dir){
  for(const filename of ['work.json','demo.json']){
    const file=path.join(dir,filename)
    if(!fs.existsSync(file))continue
    const db=JSON.parse(fs.readFileSync(file,'utf8'))
    for(const rival of db.competitor_products){
      const src=db.sources.find(s=>s.id===rival.source)
      if(!src||src.demo)continue
      const shot=db.price_snapshots.findLast(s=>s.rival===rival.id&&s.status==='получено')
      const unit=shot?.unit??null
      const size=shot?shot.net*shot.count*(['кг','л'].includes(unit)?1000:1):null
      const item={id:'legacy-'+rival.id,name:rival.name,market:src.channel,url:src.url,
        price:shot?shot.price*db.settings.rates[shot.currency]:null,size,observed:shot?.time,
        unit:unit==='кг'?'г':unit==='л'?'мл':unit,origin:'Сохранённая карточка из прежней версии'}
      products.set(item.id,item)
    }
  }
}
  selectionFile=path.join(dir,'comparison.json')
  importPrevious(dir)
  selected=fs.existsSync(selectionFile)?JSON.parse(fs.readFileSync(selectionFile,'utf8')):[]
  for(const row of selected)if(!products.has(row.id))products.set(row.id,row)
  selected=selected.map(row=>products.get(row.id))
  function run(type,p){
  switch(type){
    case 'state':return saved()
    case 'search':{
      const query=String(p.query||'').trim().slice(0,200)
      return searchCatalog([...products.values()],query).map(present)
    }
    case 'choose':{
      const product=products.get(p.id)
      if(!product)throw Error('Товар не найден')
      const next=selected.filter(row=>row.id!==p.id)
      if(p.add)next.push(product)
      fs.writeFileSync(selectionFile+'.tmp',JSON.stringify(next))
      fs.renameSync(selectionFile+'.tmp',selectionFile)
      selected=next
      return saved()
    }
    default:throw Error('Неизвестная команда')
  }}
  return {run,rows:()=>selected.slice(),url:id=>products.get(id)?.url}
}
module.exports={openSelection}
