import path from 'node:path'

type Sink = {info:(label:string)=>unknown; warn:(label:string)=>unknown; error:(label:string)=>unknown}
let root: string | undefined
let sink: Sink = {info:()=>{},warn:()=>{},error:()=>{}}

export function configureRuntime(directory:string, log:Sink) {
  if (!path.isAbsolute(directory)) throw new Error('A private absolute application directory is required')
  root = directory
  sink = log
}
export function storageRoot() {
  const directory = root ?? process.env.POS_DATA_DIR
  if (!directory || !path.isAbsolute(directory)) throw new Error('Private storage unavailable')
  return directory
}
export const logger: Sink = {
  info: label => sink.info(label), warn: label => sink.warn(label), error: label => sink.error(label)
}
