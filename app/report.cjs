const Excel=require('exceljs')
const D=require('./domain.cjs')
function reportData(db){
 const rivalName=id=>D.find(db.competitor_products,id).name
 const monitor=D.rows(db)
 return [
 ['Мониторинг',[
   'Мой товар','Товар конкурента','Последняя цена упаковки','Валюта','Как получена цена','Дата цены UTC',
   'Автопроверка','Дата автопроверки UTC','Текущая удельная цена, ₽','Единица','К ориентиру',
   'Пара','Канал','Фасовка своя','Источник'
 ],monitor.map(r=>[
   r.own,r.rival,r.last?.price,r.last?.currency,r.last?(r.last.manual?'Вручную':'Карточка / каталог'):null,
   r.last?new Date(r.last.time):null,r.outOfStock?'Товара нет в наличии':r.receipt,r.time?new Date(r.time):null,
   r.price,r.unit,r.diff==null?null:r.diff/100,r.status,r.channel,r.assumption?'Допущение':'Указана',r.url
 ])],
 ['События',['Товар','Событие','Изменение','Время UTC'],db.change_events.map(e=>[rivalName(e.rival),e.type,e.pct==null?null:e.pct/100,new Date(e.time)])],
 ['История',['Товар','Цена упаковки','Валюта','Нетто','Единица','Количество','Статус','Время UTC','Ввод','Источник'],db.price_snapshots.map(s=>[rivalName(s.rival),s.price,s.currency,s.net,s.unit,s.count,s.status,new Date(s.time),s.manual?'Вручную':'',D.find(db.sources,D.find(db.competitor_products,s.rival).source).url])],
 ['Решения',['Товар','Событие','Решение','Комментарий','Время UTC'],db.decisions.map(d=>{const e=D.find(db.change_events,d.event);return [rivalName(e.rival),e.type,d.choice,d.comment,new Date(d.time)]})],
 ['Сводки',['Провайдер','Сводка','Время UTC'],db.ai_summaries.map(s=>[s.provider,s.body,new Date(s.time)])]
 ]
}
async function report(db,file){
 const wb=new Excel.Workbook()
 for(const [name,headers,rows] of reportData(db)){
  const sh=wb.addWorksheet(name,{views:[{state:'frozen',ySplit:3,showGridLines:false}]})
  sh.addRow([(db.settings.demo?'Учебные данные · ':'')+name]);sh.addRow([]);const h=sh.addRow(headers)
  h.font={bold:true,color:{argb:'FFFFFFFF'}};h.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF245041'}}
  for(const values of rows){
   const row=sh.addRow(values)
   headers.forEach((head,i)=>{
    const cell=row.getCell(i+1)
    if(head==='Источник'&&cell.value)cell.value={text:'Открыть источник',hyperlink:cell.value}
    if(['К ориентиру','Изменение'].includes(head))cell.numFmt='0.0%'
    if(['Последняя цена упаковки','Текущая удельная цена, ₽'].includes(head))cell.numFmt='#,##0.00'
    if(cell.value instanceof Date)cell.numFmt='dd.mm.yyyy hh:mm'
    cell.alignment={vertical:'middle',wrapText:true}
   })
  }
  sh.columns.forEach((col,i)=>{
   let width=Math.max(14,headers[i].length+3)
   for(const values of rows){
    if(width>=80)break
    const value=values[i]
    width=Math.max(width,value instanceof Date?21:String(value??'').length+2)
   }
   col.width=Math.min(80,width)
  })
  sh.autoFilter={from:{row:3,column:1},to:{row:3,column:headers.length}}
 }
 return file ? wb.xlsx.writeFile(file) : wb.xlsx.writeBuffer()
}
module.exports={report,reportData}
