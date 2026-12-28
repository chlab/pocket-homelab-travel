/* global version, files */
const shell='pt-shell-'+version
self.addEventListener('install', event => event.waitUntil((async()=>{
  const cache=await caches.open(shell)
  await cache.addAll(files.map(path=>new Request(path,{cache:'reload'})))
  await self.skipWaiting()
})()))
self.addEventListener('activate', event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith('pt-shell-')&&key!==shell)await caches.delete(key)
  await self.clients.claim()
})()))

// Cache only same-origin images for an identified client. Never cache tiles,
// external integrations, API credentials or arbitrary document downloads.
const clientsById=new Map()
self.addEventListener('message',event=>{
  if(event.data?.type==='pt-scope' && event.source){
    clientsById.set(event.source.id,event.data.key)
    event.ports[0]?.postMessage('ok')
  }
  if(event.data?.type==='pt-clear')clientsById.clear()
})
async function photo(request,id) {
  const scope=clientsById.get(id)
  if(!scope)return fetch(request)
  const cache=await caches.open(scope)
  try {
    const response=await fetch(request,{signal:AbortSignal.timeout(6500)})
    if(response.ok && response.headers.get('Content-Type')?.startsWith('image/') && clientsById.get(id)===scope){
      await cache.put(request,response.clone()).catch(()=>{})
    }
    if([401,403,404].includes(response.status))await cache.delete(request)
    return response
  }catch{
    return (clientsById.get(id)===scope&&await cache.match(request))||Response.error()
  }
}
self.addEventListener('fetch',event=>{
  const req=event.request
  const u=new URL(req.url)
  if(req.method!=='GET'||u.origin!==location.origin)return
  if(req.mode==='navigate' && /^\/(?:trips(?:\/.*)?|settings(?:\/.*)?|login|setup)?$/.test(u.pathname)){
    event.respondWith((async()=>{
      try{return await fetch(req,{signal:AbortSignal.timeout(5000)})}
      catch{return (await (await caches.open(shell)).match('/'))||Response.error()}
    })())
  }else if(files.includes(u.pathname)&&u.pathname!=='/'){
    event.respondWith(caches.open(shell).then(async c=>(await c.match(u.pathname))||fetch(req)))
  }else if(req.destination==='image'&&/^\/api\/v1\/trips\/\d+\/(?:cover|activities\/\d+\/cover|places\/photos\/\d+|photos\/\d+\/thumb|lodging\/\d+\/image)$/.test(u.pathname)){
    event.respondWith(photo(req,event.clientId))
  }
})
