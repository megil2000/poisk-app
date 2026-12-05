const fs=require('node:fs'),path=require('node:path')
const {execFileSync}=require('node:child_process')
for(const dir of ['app','ui']){
 for(const file of fs.readdirSync(dir).filter(n=>/\.c?js$/.test(n)))execFileSync(process.execPath,['--check',path.join(dir,file)])
 fs.cpSync(dir,path.join('build',dir),{recursive:true})
}
fs.copyFileSync('package.json','build/package.json')
console.log('Готово: build/')
