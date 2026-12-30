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
// A whole gallery can arrive at once. Start each deadline only when
// there is capacity, and hold the slot until the image has downloaded.
const photoQueue=[]
let activePhotos=0
async function photo(request,id) {
  const scope=clientsById.get(id)
  if(!scope)return fetch(request)
  if(activePhotos>=4)await new Promise(resolve=>photoQueue.push(resolve))
  else activePhotos++
  try {
    if(clientsById.get(id)!==scope || request.signal.aborted)return Response.error()
    return await downloadPhoto(request,id,scope)
  }finally{
    const next=photoQueue.shift()
    if(next)next()
    else activePhotos--
  }
}
async function downloadPhoto(request,id,scope) {
  const cache=await caches.open(scope)
  const controller=new AbortController()
  const timer=setTimeout(()=>controller.abort(),30000)
  try {
    const response=await fetch(request,{signal:AbortSignal.any([request.signal,controller.signal])})
    if(response.ok && response.headers.get('Content-Type')?.startsWith('image/') && clientsById.get(id)===scope){
      // A body read failure should use the offline copy. A cache write
      // failure (e.g. quota exceeded) should still show the fresh image.
      const image=new Response(await response.blob(),{headers:response.headers})
      if(clientsById.get(id)!==scope)return Response.error()
      await cache.put(request,image.clone()).catch(()=>{})
      return image
    }
    if([401,403,404].includes(response.status))await cache.delete(request)
    return response
  }catch{
    const cached=await cache.match(request)
    return (clientsById.get(id)===scope&&cached)||Response.error()
  }finally{
    clearTimeout(timer)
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
