const http = require('node:http')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')
const {openWorkspace} = require('./workspace.cjs')
const {openSelection} = require('./selection.cjs')
const {sourceURL} = require('./domain.cjs')
const {report} = require('./report.cjs')
const {exportComparison} = require('./comparison.cjs')

const port = Number(process.env.PORT || 4173)
const localOrigin = 'http://127.0.0.1:'+port
const publicOrigin = process.env.SREZ_WEB_ORIGIN ? new URL(process.env.SREZ_WEB_ORIGIN) : null
if(publicOrigin&&(publicOrigin.protocol!=='https:'||publicOrigin.href!==publicOrigin.origin+'/')){
  throw Error('SREZ_WEB_ORIGIN должен быть HTTPS-адресом сайта без пути, параметров и учётных данных')
}
const allowedOrigins = new Map([localOrigin,publicOrigin?.origin].filter(Boolean).map(value=>[new URL(value).host,value]))
const ui = path.join(__dirname,'../ui')
const dir = process.env.SREZ_WEB_DATA || path.join(os.homedir(),'.srez-web')
const assets = {'/':'index.html','/actions.js':'actions.js','/view.js':'view.js','/style.css':'style.css','/browser.js':'browser.js'}
let workspace, selection
const listeners = new Set()

function credentials(){
  const file=path.join(dir,'credentials.key')
  if(!fs.existsSync(file))fs.writeFileSync(file,crypto.randomBytes(32),{mode:0o600,flag:'wx'})
  const key=fs.readFileSync(file)
  return {
    set(value){
      const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',key,iv)
      const encrypted=Buffer.concat([cipher.update(value,'utf8'),cipher.final()])
      return Buffer.concat([iv,cipher.getAuthTag(),encrypted]).toString('base64')
    },
    get(value){
      if(!value)return ''
      const data=Buffer.from(value,'base64'),cipher=crypto.createDecipheriv('aes-256-gcm',key,data.subarray(0,12))
      cipher.setAuthTag(data.subarray(12,28))
      return Buffer.concat([cipher.update(data.subarray(28)),cipher.final()]).toString('utf8')
    }
  }
}

async function serve(req,res){
  const origin=allowedOrigins.get(req.headers.host)
  if(!origin ||
     (req.headers.origin && req.headers.origin!==origin)){
    res.writeHead(403).end()
    return
  }
  res.setHeader('Cache-Control','no-store')
  res.setHeader('X-Frame-Options','DENY')
  res.setHeader('X-Content-Type-Options','nosniff')
  if(req.method==='GET' && Object.hasOwn(assets,req.url)){
    const file=assets[req.url],ext=path.extname(file)
    let content=fs.readFileSync(path.join(ui,file),'utf8')
    if(ext==='.html')content=content.replace("connect-src 'none'","connect-src 'self'").replace('<script src="view.js">','<script src="browser.js"></script><script src="view.js">')
    res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css'})[ext]+'; charset=utf-8')
    res.end(content)
    return
  }
  if(req.method==='GET'&&req.url==='/events'){
    res.writeHead(200,{'Content-Type':'text/event-stream'})
    res.write(': connected\n\n')
    listeners.add(res)
    res.on('close',()=>listeners.delete(res))
    return
  }
  if(req.method!=='POST'||req.url!=='/api'){res.writeHead(404).end();return}
  if(req.headers.origin!==origin||req.headers['content-type']!=='application/json'){res.writeHead(403).end();return}
  const chunks=[]
  let size=0
  for await(const chunk of req){
    size+=chunk.length
    if(size>1024*1024){res.writeHead(413).end();return}
    chunks.push(chunk)
  }
  const {type,p={}}=JSON.parse(Buffer.concat(chunks).toString())
  if(type==='export'||type==='watch:report'){
    const rows=selection.rows()
    if(type==='export'&&!rows.length)throw Error('Сначала выберите товары')
    const bytes=type==='export'?await exportComparison(rows):await report(workspace.view())
    res.writeHead(200,{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})
    res.end(Buffer.from(bytes))
    return
  }
  let result
  if(type==='open')result=sourceURL(selection.url(p.id))
  else if(type.startsWith('watch:'))result=await workspace.run(type.slice(6),p)
  else result=selection.run(type,p)
  res.setHeader('Content-Type','application/json; charset=utf-8')
  res.end(JSON.stringify(result))
}

const server=http.createServer((req,res)=>serve(req,res).catch(error=>{
  res.writeHead(400,{'Content-Type':'application/json; charset=utf-8'})
  res.end(JSON.stringify({error:error.message}))
}))
server.on('error',error=>{console.error(error.message);process.exit(1)})
server.listen(port,'127.0.0.1',()=>{
  fs.mkdirSync(dir,{recursive:true,mode:0o700})
  workspace=openWorkspace(dir,credentials())
  selection=openSelection(dir)
  workspace.startAutoCollect(()=>{
    for(const res of listeners)res.write('data: refresh\n\n')
  })
  console.log('Срез — '+(publicOrigin?.origin||localOrigin))
})
