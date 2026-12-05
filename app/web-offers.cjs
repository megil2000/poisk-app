async function webOffers(query,key){
  if(!key)throw Error('Для поиска в интернете задайте BRAVE_SEARCH_API_KEY')
  const url=new URL('https://api.search.brave.com/res/v1/web/search')
  url.search=new URLSearchParams({q:query+' купить цена',count:'8',search_lang:'ru',country:'ALL'})
  const response=await fetch(url,{headers:{Accept:'application/json','X-Subscription-Token':key},redirect:'error',signal:AbortSignal.timeout(15000)})
  if(!response.ok)throw Error('Поиск источников: HTTP '+response.status)
  const data=await response.json()
  return (data.web?.results||[]).flatMap(item=>{
    let target
    try{target=new URL(item.url)}catch{return []}
    if(target.protocol!=='https:'||target.username||target.password||!item.title)return []
    return [{name:item.title,url:target.href,market:target.hostname,fromWeb:true,origin:'Веб-поиск',note:'Цена и фасовка требуют проверки карточки.'}]
  })
}
module.exports={webOffers}
