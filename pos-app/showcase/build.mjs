import {build} from 'vite'
import react from '@vitejs/plugin-react'
import {mkdir,writeFile,copyFile,cp} from 'node:fs/promises'
const out='../../evidence/phase4/studio'
await mkdir(out,{recursive:true})
await cp('public/licenses',out+'/licenses',{recursive:true})
for(const pkg of ['react','react-dom','scheduler'])await copyFile('node_modules/'+pkg+'/LICENSE',out+'/licenses/'+pkg+'.txt')
await build({
  configFile:false,publicDir:false,plugins:[react()],define:{'process.env.NODE_ENV':'"production"'},
  build:{lib:{entry:'showcase/main.tsx',name:'DesignStudy',formats:['iife'],fileName:()=> 'studio.js',cssFileName:'studio'},
    outDir:out,emptyOutDir:false}
})
await writeFile(out+'/index.html',`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'; font-src data:">
<title>SecureStore • Design studies</title><link rel="stylesheet" href="studio.css"></head><body><div id="root"></div><script src="studio.js"></script></body></html>`)
