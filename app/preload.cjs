const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('monitor',{call:(type,data)=>ipcRenderer.invoke('action',type,data),onRefresh:fn=>ipcRenderer.on('refresh',()=>fn())})
