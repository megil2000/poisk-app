const { channels } = require('./domain.cjs')

const { webOffers } = require('./web-offers.cjs')
const marketplaces = [
  { market:'Ozon', url:'https://www.ozon.ru/search/', param:'text', product:/^\/product\/(?:[^/]+-)?\d+\/?$/ },
  { market:'Wildberries', url:'https://www.wildberries.ru/catalog/0/search.aspx', param:'search', product:/^\/catalog\/\d+\/detail\.aspx$/ }
]

function productLink(href,source) {
  try {
    const url=new URL(href,source.url)
    const host=new URL(source.url).hostname.replace(/^www\./,'')
    if(url.protocol!=='https:' || url.username || url.password || url.port || url.hostname.replace(/^www\./,'')!==host || !source.product.test(url.pathname))return null
    return new URL(url.pathname,source.url).href
  } catch { return null }
}

const shops = [
  { market: 'КорОпт · Владивосток', url: 'https://koropt.ru/search-smart/', kind: 'kor' },
  { market: 'Палки-Скалки · Владивосток (доставка)', url: 'https://vl.palki-skalki.ru/catalog/sousy/', kind: 'palki' }
]
const cities = [['vladivostok','Владивосток'], ['khabarovsk','Хабаровск']]

function plain(value) {
  return value.replace(/<[^>]*>/g,' ').replace(/&nbsp;/g,' ').replace(/&quot;/g,'"').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim()
}

function attr(tag, name) {
  const match = tag.match(new RegExp('\\s'+name+'=["\']([^"\']*)["\']','i'))
  return match ? plain(match[1]) : ''
}

function cards(html, source) {
  const results = new Map()
  function add(href, title) {
    let url
    try { url = new URL(href, source.url) } catch { return }
    if(source.product){
      const link=productLink(href,source)
      if(!link||!title)return
      results.set(link,{name:title,url:link,market:source.market,channel:channels[0],fromWeb:true,origin:'Поиск на '+source.market})
      return
    }
    if (url.origin !== new URL(source.url).origin || !title || !href) return
    if (source.kind === 'far' && !(url.pathname.startsWith('/'+source.city+'/food/') && /-\d+\.html$/.test(url.pathname))) return
    if (source.kind === 'palki' && !(url.pathname.startsWith(new URL(source.url).pathname) && url.pathname !== new URL(source.url).pathname)) return
    url.search = ''; url.hash = ''
    results.set(url.href,{name:title,url:url.href,market:source.market,channel:channels[source.kind==='far'?2:1],fromWeb:true,origin:'Региональный каталог'})
  }
  if (source.kind === 'kor') {
    for (const [,tag,body] of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
      if (!attr(tag,'class').split(' ').includes('koroptsearch-card')) continue
      const title = body.match(/class="koroptsearch-title"[^>]*>([\s\S]*?)<\/div>/i)
      if (title) add(attr(tag,'href'),plain(title[1]))
    }
    for (const [tag] of html.matchAll(/<button\b[^>]*data-fav-name[^>]*>/gi)) add(attr(tag,'data-fav-url'),attr(tag,'data-fav-name'))
  } else {
    for (const [,tag,body] of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
      if (source.kind==='palki' && !attr(tag,'class').split(' ').includes('product-card-info__name')) continue
      add(attr(tag,'href'),attr(tag,'aria-label')||attr(tag,'title')||plain(body)||attr(body.match(/<img\b[^>]*>/i)?.[0]||'','alt'))
    }
  }
  return [...results.values()]
}

async function farPostHtml(response) {
  const bytes = new Uint8Array(await response.arrayBuffer())
  const utf8 = new TextDecoder('utf-8', {fatal:true})
  const prefix = Buffer.from(bytes.subarray(0, 4096)).toString('latin1')
  const charset = /charset\s*=\s*["']?([\w.-]+)/i
  const declared = response.headers.get('content-type')?.match(charset)?.[1]
    || prefix.match(/<meta\b[^>]*\bcharset\s*=\s*["']?([\w.-]+)/i)?.[1]
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf)
    return new TextDecoder().decode(bytes)
  if (declared) {
    try { return new TextDecoder(declared, {fatal:true}).decode(bytes) } catch {}
  }
  try { return utf8.decode(bytes) } catch {
    return new TextDecoder('windows-1251').decode(bytes)
  }
}

async function regionalSearch(query, coverage, request=fetch) {
  const sources = ['regional','shops'].includes(coverage)?[...shops]:[]
  if(['regional','marketplaces'].includes(coverage))sources.push(...marketplaces)
  if (['regional','farpost'].includes(coverage)) for (const [city,name] of cities) {
    const url = new URL('https://www.farpost.ru/'+city+'/food/')
    url.searchParams.set('query',query)
    sources.push({city,url:url.href,market:'FarPost · '+name,kind:'far'})
  }
  const terms = query.toLowerCase().match(/[а-яёa-z0-9]{2,}/g)||[]
  const score = o => terms.filter(word=>o.name.toLowerCase().includes(word.slice(0,Math.max(4,word.length-2)))).length
  const groups = await Promise.all(sources.map(async source=>{
    const url = new URL(source.url)
    if(source.param)url.searchParams.set(source.param,query)
    if(source.kind==='kor') url.searchParams.set('query',query)
    const report = {name:source.market,url:url.href}
    try {
      const response = await request(url.href,{signal:AbortSignal.timeout(12000),headers:{Accept:'text/html'}})
      if (!response.ok) return {offers:[],report:{...report,status:'Сайт ответил HTTP '+response.status}}
      const html = source.kind === 'far' ? await farPostHtml(response) : await response.text()
      const all = cards(html,source)
      if (!all.length && !/ничего не найдено|объявлений не найдено/i.test(plain(html))) return {offers:[],report:{...report,status:'Страница получена, карточки не распознаны'}}
      const offers = all.filter(o=>source.kind!=='palki'||score(o)>0).sort((a,b)=>score(b)-score(a)).slice(0,40)
      return {offers,report:{...report,status:'По запросу «'+query+'» найдено '+offers.length+' из '+all.length+' карточек на странице'}}
    } catch (error) {
      const timeout=error.name==='TimeoutError'||error.cause?.code==='UND_ERR_CONNECT_TIMEOUT'
      return {offers:[],report:{...report,status:timeout?'Истекло время ожидания ответа':'Ошибка соединения с сайтом'}}
    }
  }))
  if(process.env.BRAVE_SEARCH_API_KEY){
    await Promise.all(groups.map(async(group,i)=>{
      const source=sources[i]
      if(!source.product||group.offers.length)return
      const host=new URL(source.url).hostname
      try{
        const items=await webOffers('site:'+host+(source.market==='Ozon'?'/product/':'/catalog/')+' '+query,process.env.BRAVE_SEARCH_API_KEY)
        const found=new Map()
        for(const item of items){
          const url=productLink(item.url,source)
          if(url)found.set(url,{...item,url,market:source.market,channel:channels[0]})
        }
        group.offers=[...found.values()]
        group.report.status+=' · Веб-поиск нашёл карточек: '+found.size
      }catch{group.report.status+=' · Веб-поиск недоступен'}
    }))
  }
  const offers=[]
  for(let i=0;i<40;i++) for(const group of groups) if(group.offers[i]) offers.push(group.offers[i])
  return {offers,reports:groups.map(group=>group.report)}
}
module.exports={regionalSearch,cards}
