const {app, BrowserWindow, dialog, ipcMain, shell, safeStorage} = require('electron')
const path = require('node:path')
const {exportComparison} = require('./comparison.cjs')
const {sourceURL} = require('./domain.cjs')
let win, selection, workspace, timer
function schedule(){
  clearTimeout(timer)
  const minutes=workspace.view().settings.minutes
  if(minutes)timer=setTimeout(async()=>{try{await workspace.run("collect");if(!win.isDestroyed())win.webContents.send("refresh")}catch(err){console.error(err.message)}finally{schedule()}},minutes*60000)
}
async function action(event,type,p={}){
  if(event.senderFrame!==win.webContents.mainFrame)throw Error('Недоступно')
  if(type.startsWith('watch:')){
    const name=type.slice(6)
    if(name==='link')return shell.openExternal(sourceURL(p.url))
    if(name==='report'){
      const result=await dialog.showSaveDialog(win,{defaultPath:path.join(app.getPath('documents'),'Мониторинг.xlsx'),filters:[{name:'Excel',extensions:['xlsx']}]})
      if(!result.canceled)await require('./report.cjs').report(workspace.view(),result.filePath)
      return result.filePath||''
    }
    const data=await workspace.run(name,p)
    if(['switch','settings'].includes(name))schedule()
    return data
  }
  switch(type){
    case 'state':case 'search':case 'choose':return selection.run(type,p)
    case 'open':{
      const url=selection.url(p.id)
      if(url)await shell.openExternal(sourceURL(url))
      return
    }
    case 'export':{
      const rows=selection.rows()
      if(!rows.length)throw Error('Сначала выберите товары')
      const save=await dialog.showSaveDialog(win,{defaultPath:path.join(app.getPath('documents'),'Сравнение товаров.xlsx'),filters:[{name:'Таблица Excel',extensions:['xlsx']}]})
      if(save.canceled)return ''
      await exportComparison(rows,save.filePath)
      return save.filePath
    }
    default:throw Error('Неизвестная команда')
  }
}
if(!app.requestSingleInstanceLock())app.quit()
else app.whenReady().then(()=>{
  const dir=app.getPath('userData')
  workspace=require('./workspace.cjs').openWorkspace(dir,{get:value=>value?safeStorage.decryptString(Buffer.from(value,'base64')):'',set:value=>{
    if(!safeStorage.isEncryptionAvailable())throw Error('Системное хранилище ключей недоступно')
    return safeStorage.encryptString(value).toString('base64')
  }})
  schedule()
  selection=require('./selection.cjs').openSelection(dir)
  win=new BrowserWindow({width:1250,height:840,minWidth:780,minHeight:560,backgroundColor:'#f6f7f3',autoHideMenuBar:true,webPreferences:{preload:path.join(__dirname,'preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false}})
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
  win.webContents.on('will-navigate',e=>e.preventDefault())
  ipcMain.handle('action',action)
  win.loadFile(path.join(__dirname,'../ui/index.html'))
}).catch(err=>{dialog.showErrorBox('Ошибка запуска',err.message);app.quit()})
app.on('window-all-closed',()=>app.quit())
