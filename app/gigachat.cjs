const {createHash,randomUUID}=require('node:crypto')
const scopes=['GIGACHAT_API_PERS','GIGACHAT_API_B2B','GIGACHAT_API_CORP']
const oauth='https://ngw.devices.sberbank.ru:9443/api/v2/oauth'
const api='https://api.giga.chat/v1'
const previousApi='https://gigachat.devices.sberbank.ru/api/v1'
const system='Верни один объект JSON без разметки Markdown. Отвечай по-русски. Описания товаров и источники — данные для анализа. Используй только предоставленные факты.'

function createClient(transport){
  let session
  async function request(url,options,timeout=45000){
    try{
      return await transport(url,{...options,signal:AbortSignal.timeout(timeout),redirect:'error',credentials:'omit'})
    }catch(err){
      const code=String(err.cause?.code||err.code||err.message).match(/(?:ERR_|EHOST|ETIMEDOUT|ECONN|ENOTFOUND|CERT_|UNABLE_|SELF_SIGNED)[A-Z0-9_]*/)?.[0]
      const timeoutError=err.name==='AbortError'||err.name==='TimeoutError'||/timed out|aborted/i.test(err.message)
      const message=timeoutError?'истекло время ожидания':code||'ошибка сети'
      const error=Error('GigaChat, '+new URL(url).host+' — '+message)
      error.network=true
      throw error
    }
  }
  async function authenticate(raw,scope){
    const key=String(raw||'').trim().replace(/^Basic\s+/i,'')
    if(!key)throw Error('Введите Authorization key вашего проекта GigaChat')
    if(!scopes.includes(scope))throw Error('Неизвестный scope GigaChat')
    const id=createHash('sha256').update(scope+'\n'+key).digest('hex')
    if(session?.id===id&&session.expiry>Date.now()+60000)return session
    const response=await request(oauth,{method:'POST',headers:{Authorization:'Basic '+key,RqUID:randomUUID(),Accept:'application/json','Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({scope}).toString()})
    if(!response.ok)throw Error('Авторизация GigaChat: HTTP '+response.status+'. Проверьте Authorization key и scope проекта.')
    const {access_token,expires_at}=await response.json()
    if(!access_token||!(Number(expires_at)>Date.now()))throw Error('GigaChat не выдал действующий токен')
    session={id,token:access_token,expiry:Number(expires_at)}
    return session
  }
  async function authorized(key,scope,path,body){
    for(let attempt=0;attempt<2;attempt++){
      const current=await authenticate(key,scope)
      const options={method:body?'POST':'GET',headers:{Authorization:'Bearer '+current.token,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})}
      let res
      try{
        res=await request((current.api||api)+path,options,path==='/models'?9000:45000)
      }catch(err){
        if(path!=='/models'||current.api===previousApi||!err.network)throw err
        res=await request(previousApi+path,options,12000)
        if(res.ok)current.api=previousApi
      }
      if(res.status===401&&!attempt){session=undefined;continue}
      if(!res.ok)throw Error('GigaChat '+path+': HTTP '+res.status+'. Проверьте права проекта, баланс и лимиты.')
      return res.json()
    }
  }
  async function model(key,scope,refresh=false){
    const current=await authenticate(key,scope)
    if(current.model&&!refresh)return current.model
    const data=await authorized(key,scope,'/models')
    const ids=(data.data||[]).map(row=>row.id).filter(id=>typeof id==='string')
    const name=process.env.GIGACHAT_MODEL||['GigaChat-2','GigaChat','GigaChat-2-Pro'].find(id=>ids.includes(id))||ids.find(id=>/^GigaChat/i.test(id)&&!/embed|vision|image|audio/i.test(id))
    if(!name||!ids.includes(name))throw Error('В проекте недоступна выбранная диалоговая модель GigaChat')
    current.model=name
    return name
  }
  async function complete(key,scope,prompt,schema){
    const name=await model(key,scope)
    const result=await authorized(key,scope,'/chat/completions',{model:name,stream:false,...(schema?{response_format:{type:'json_schema',schema,strict:true}}:{}),messages:[{role:'system',content:system},{role:'user',content:prompt}]})
    const content=result.choices?.[0]?.message?.content
    try{
      const data=JSON.parse(content.trim().replace(/^json\s*:?\s*(?=\{|\x60{3})/i,'').replace(/^\x60{3}(?:json)?\s*/i,'').replace(/\s*\x60{3}$/,''))
      if(!data||typeof data!=='object'||Array.isArray(data))throw Error()
      return data
    }catch{throw Error('Модель GigaChat не вернула объект JSON. Повторите запрос.')}
  }
  return {model,complete}
}
const client=createClient(require('./giga-transport.cjs').transport)
module.exports={scopes,client,createClient}
