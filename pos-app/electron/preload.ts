import { contextBridge, ipcRenderer } from 'electron'
import { IPC } from '../shared/types'
import {createRendererApi} from '../shared/rendererApi'
if (!process.sandboxed || !process.contextIsolated) throw new Error('Renderer security requirements unmet.')

async function invoke(channel: string, ...args: unknown[]) {
  const result = await ipcRenderer.invoke(channel, ...args)
  if (channel!==IPC.AUTH_LOGOUT && result?.code === 'SESSION_EXPIRED') window.dispatchEvent(new Event('pos:session-expired'))
  return result
}

ipcRenderer.on('pos:refresh',(_event,detail)=>window.dispatchEvent(new CustomEvent('pos:refresh',{detail})))
ipcRenderer.on('pos:restaurant-refresh',(_event,detail)=>window.dispatchEvent(new CustomEvent('pos:restaurant-refresh',{detail})))
export const api = createRendererApi(invoke)

contextBridge.exposeInMainWorld('api', api)
