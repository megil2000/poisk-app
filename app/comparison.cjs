const Excel = require('exceljs')
const catalog = require('./catalog.json')
const catalogByURL = new Map()
for (const item of catalog) {
  const url = new URL(item.url).href
  if (!catalogByURL.has(url)) catalogByURL.set(url, [])
  catalogByURL.get(url).push(item)
}

const text = value => String(value ?? '').toLocaleLowerCase('ru').replaceAll('ё', 'е')
const catalogProductsAt = url => catalogByURL.get(url) || []
function searchCatalog(products, query) {
  const words = text(query).trim().split(/\s+/)
  return products.filter(product => {
    const fields = text([product.name, product.brand, product.market, product.type, product.country].join(' '))
    return words.every(word => fields.includes(word))
  })
}
function values(p) {
  const hasSize = p.size > 0 && ['г', 'мл'].includes(p.unit)
  const inRange = hasSize && p.size >= 150 && p.size <= 400
  const price = typeof p.price === 'number' && p.price > 0
  return {
    per100: price && hasSize ? p.price * 100 / p.size : null,
    discount: price && p.oldPrice > 0 ? 1 - p.price / p.oldPrice : null,
    inRange: hasSize ? inRange ? 'Да' : 'Нет' : '',
    position: price && inRange ? p.price < 250 ? 'ниже' : p.price > 300 ? 'выше' : 'в диапазоне' : ''
  }
}
async function exportComparison(products, file) {
  if (!products.length) throw Error('Выберите товары для сравнения')
  const book = new Excel.Workbook()
  const sheet = book.addWorksheet('Товары', {views:[{state:'frozen',ySplit:1,xSplit:3}]})
  const params = book.addWorksheet('Параметры')
  params.addRows([['Параметры сравнения с «Мидикамом»'],[],['Цена за упаковку от, ₽',250],['Цена за упаковку до, ₽',300],['Фасовка «Мидикама»','Не уточнена']])
  params.getColumn(1).width=44
  params.getColumn(2).width=24
  const headers=['Маркетплейс','Бренд','Название','Тип','Объём / вес','Ед.','Цена, ₽','Цена до скидки, ₽','Скидка, %','Цена за 100 мл/г, ₽','Рейтинг','Кол-во оценок','Продавец / магазин','Страна','Примечание','Ссылка','В диапазоне 150–400','Позиция к «Мидикаму»']
  sheet.addRow(headers)
  for(const p of products){
    const row=sheet.addRow([p.market,p.brand,p.name,p.type,p.size,p.unit,p.price,p.oldPrice,null,null,p.rating,p.reviews,p.seller,p.country,[p.note,p.origin].filter(Boolean).join('\n'),p.url?{text:p.url,hyperlink:p.url}:null])
    const n=row.number,v=values(p)
    const formula=(col,expression,result)=>{row.getCell(col).value={formula:expression,result:result??''}}
    formula(9,`IF(AND(G${n}>0,H${n}>0),1-G${n}/H${n},"")`,v.discount)
    formula(10,`IF(AND(G${n}>0,E${n}>0,OR(F${n}="мл",F${n}="г")),G${n}/E${n}*100,"")`,v.per100)
    formula(17,`IF(OR(E${n}="",AND(F${n}<>"мл",F${n}<>"г")),"",IF(AND(E${n}>=150,E${n}<=400),"Да","Нет"))`,v.inRange)
    formula(18,`IF(OR(G${n}<=0,Q${n}<>"Да"),"",IF(G${n}<'Параметры'!$B$3,"ниже",IF(G${n}>'Параметры'!$B$4,"выше","в диапазоне")))`,v.position)
    row.alignment={vertical:'middle',wrapText:true}
  }
  sheet.getColumn(9).numFmt='0.0%'
  sheet.getColumn(10).numFmt='#,##0.00'
  ;[20,28,48,32,14,9,15,20,14,23,12,16,30,18,55,48,25,26].forEach((width,i)=>sheet.getColumn(i+1).width=width)
  sheet.autoFilter='A1:R1'
  for(const s of [sheet,params]){
    const header=s.getRow(1)
    header.height=27
    header.font={bold:true,color:{argb:'FFFFFFFF'}}
    header.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF245041'}}
  }
  return file ? book.xlsx.writeFile(file) : book.xlsx.writeBuffer()
}
module.exports={catalog,catalogProductsAt,values,searchCatalog,exportComparison}
