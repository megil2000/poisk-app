const https=require('node:https')
const {rootCertificates}=require('node:tls')
const fs=require('node:fs'),path=require('node:path')
const roots=[...rootCertificates,fs.readFileSync(path.join(__dirname,'certs','russian-trusted-root.pem'),'utf8')]
const origins=new Set(['https://ngw.devices.sberbank.ru:9443','https://api.giga.chat','https://gigachat.devices.sberbank.ru'])
function directRequest(url,options){
  return new Promise((resolve,reject)=>{
    const req=https.request(url,{method:options.method,headers:options.headers,ca:roots,signal:options.signal},res=>{
      const chunks=[]
      res.on('data',chunk=>chunks.push(chunk))
      res.on('error',reject)
      res.on('end',()=>resolve({ok:res.statusCode>=200&&res.statusCode<300,status:res.statusCode,json:async()=>JSON.parse(Buffer.concat(chunks).toString('utf8'))}))
    })
    req.on('error',reject)
    req.end(options.body)
  })
}
async function transport(url,options){
  if(!origins.has(new URL(url).origin))throw Error('Недопустимый адрес API')
  if(process.versions.electron){
    try{return await require('electron').net.fetch(url,options)}
    catch(err){
      // A certificate failure happens during the handshake, before the HTTP request is sent.
      if(!/ERR_CERT_AUTHORITY_INVALID/.test(err.message))throw err
    }
  }
  return directRequest(url,options)
}
module.exports={transport}
