import { BrowserWindow, dialog } from 'electron'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'

type Artifact = {name:string;format:'html'|'xls';content:string}
export async function saveDocument(parent: BrowserWindow, document: Artifact) {
  const pdf = document.format==='html'
  const extension=pdf?'pdf':'xls'
  const selection=await dialog.showSaveDialog(parent,{
    defaultPath:path.basename(document.name),
    filters:[{name:pdf?'Sales report':'Spreadsheet',extensions:[extension]}]
  })
  if (selection.canceled || !selection.filePath) return false
  if (path.extname(selection.filePath).toLowerCase()!=='.'+extension) throw new Error('Invalid extension')
  if (!pdf) await writeFile(selection.filePath,document.content,{mode:0o600})
  else {
    const print=new BrowserWindow({show:false,webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true,javascript:false}})
    try {
      print.webContents.setWindowOpenHandler(()=>({action:'deny'}))
      const policy=`<meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline'">`
      await print.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(policy+document.content))
      const bytes=await print.webContents.printToPDF({printBackground:true,pageSize:'A4',
        margins:{top:0.35,right:0.35,left:0.35,bottom:0.35}})
      await writeFile(selection.filePath,bytes,{mode:0o600})
    } finally {print.destroy()}
  }
  return true
}
