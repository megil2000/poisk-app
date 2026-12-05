'use strict'
function openProduct(url){
  if(new URL(url).protocol!=='https:')throw Error('Требуется HTTPS-ссылка')
  window.open(url,'_blank','noopener,noreferrer')
}
window.monitor={
  async call(type,p={}){
    if(type==='watch:link'){openProduct(p.url);return}
    const response=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type,p})})
    if(!response.ok)throw Error((await response.json()).error||'Ошибка запроса')
    if(type==='export'||type==='watch:report'){
      const url=URL.createObjectURL(await response.blob())
      const link=document.createElement('a')
      link.href=url
      link.download=type==='export'?'Сравнение товаров.xlsx':'Мониторинг.xlsx'
      link.click()
      setTimeout(()=>URL.revokeObjectURL(url),60000)
      return link.download
    }
    const result=await response.json()
    if(type==='open'){openProduct(result);return}
    return result
  },
  onRefresh(fn){new EventSource('/events').onmessage=fn}
}
