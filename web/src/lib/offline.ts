import { useSyncExternalStore } from 'react'

const pointer='pt-read-scope-v1'
const prefix='pt-data-v1-'
const status='/api/v1/auth/status'
const signal='pt:network'
const missing='No saved copy. Open this page while connected first.'
const permitted=/^\/api\/v1\/(auth\/status|settings|users|currencies|meta|home|trips(?:\?archived=[01]|\/\d+\/overview)?)$/
let offline=!navigator.onLine
let scope=''
let generation=0
const changed=()=>window.dispatchEvent(new Event(signal))
function network(down:boolean) {
  if(offline===down)return
  offline=down
  changed()
  if(!down)window.dispatchEvent(new Event('pt:reconnected'))
}
function subscribe(fn:()=>void){
  window.addEventListener(signal,fn)
  return ()=>window.removeEventListener(signal,fn)
}
export function useOffline(){return useSyncExternalStore(subscribe,()=>offline)}
export function requireOnline(){
  if(offline)throw new Error('Offline · Changes are disabled until you reconnect.')
}
function identity(){try{return localStorage.getItem(pointer)||''}catch{return ''}}
function notifyWorker(){
  navigator.serviceWorker?.controller?.postMessage({type:'pt-scope',key:scope})
}
export async function forgetTripData(){
  generation++
  scope=''
  navigator.serviceWorker?.controller?.postMessage({type:'pt-clear'})
  try {
    localStorage.removeItem(pointer)
    for(const key of await caches.keys())if(key.startsWith(prefix))await caches.delete(key)
  }catch{ /* storage may be unavailable */ }
}
async function cacheFor(key:string){
  if(!key||!key.startsWith(prefix)||!('caches' in window))return
  try{return await caches.open(key)}catch{return}
}
type Status={authenticated:boolean;instance?:string;user?:{id:number;created_at:string}}
async function identify(st:Status){
  const key=st.authenticated&&st.instance&&st.user ? prefix+st.instance+'-'+st.user.id+'-'+st.user.created_at : ''
  if(identity()!==key)await forgetTripData()
  scope=key
  try{if(scope)localStorage.setItem(pointer,scope)}catch{ /* online only */ }
  notifyWorker()
}
window.addEventListener('storage',e=>{
  if(e.key===pointer&&scope&&e.newValue!==scope){scope='';generation++;location.reload()}
})
function safeSettings(data:Record<string,unknown>){
  const keys=['title','home_currency','date_format','time_format','distance_unit','map_tiles','setup_complete']
  return Object.fromEntries(keys.map(k=>[k,data[k]]))
}
const revisions=new Map<string,number>()
export async function readJSON<T>(url:string,fetchValue:()=>Promise<T>):Promise<T>{
  const allow=permitted.test(url)
  const epoch=generation
  const rev=(revisions.get(url)||0)+1
  if(allow)revisions.set(url,rev)
  let value:T
  try{
    if(offline)throw new TypeError('Offline')
    value=await fetchValue()
  }catch(err){
    if(!(err instanceof TypeError || err instanceof DOMException && err.name==='TimeoutError')){
      if(allow && [403,404].includes((err as {status:number}).status))await (await cacheFor(scope))?.delete(url)
      throw err
    }
    if(!allow)throw new Error(missing)
    network(true)
    const cache=await cacheFor(url===status?identity():scope)
    const response=await cache?.match(url)
    if(!response)throw new Error(missing)
    const data=await response.json()
    if(url===status)await identify(data)
    return data
  }
  if(!allow||epoch!==generation||rev!==revisions.get(url))return value
  if(url===status)await identify(value as Status)
  const cache=await cacheFor(scope)
  if(cache && identity()===scope){
    try{
      const snapshot=url==='/api/v1/settings'?safeSettings(value as Record<string,unknown>):value
      await cache.put(url,new Response(JSON.stringify(snapshot),{headers:{'x-saved-at':new Date().toISOString()}}))
      changed()
    }catch{ /* quota failures must not prevent online use */ }
  }
  return value
}
export async function savedAt(url:string){
  const c=await cacheFor(scope)
  return (await c?.match(url))?.headers.get('x-saved-at')
}

async function probe(){
  if(!offline || !navigator.onLine)return
  try{
    const res=await fetch(status,{cache:'no-store',signal:AbortSignal.timeout(4500)})
    if(!res.ok)return
    const st:Status=await res.json()
    const previous=scope
    await identify(st)
    if(!previous || previous!==scope){location.reload();return}
    network(false)
  }catch{ /* retry on the next heartbeat */ }
}
export async function setupOffline(){
  window.addEventListener('online',probe)
  window.addEventListener('offline',()=>network(true))
  window.setInterval(probe,10000)
  navigator.serviceWorker?.addEventListener('controllerchange',notifyWorker)
  if (!('serviceWorker' in navigator)||!window.isSecureContext||location.port==='5173')return
  try{
    await navigator.serviceWorker.register('/offline-worker.js',{updateViaCache:'none'})
    await Promise.race([navigator.serviceWorker.ready,new Promise(resolve=>setTimeout(resolve,2000))])
  }catch{ /* the online app remains usable without service workers */ }
}
