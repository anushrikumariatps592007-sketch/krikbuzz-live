// Only a public offline document. No requests with account or chat data are cached.
const cacheName='kb-offline-v1'
self.addEventListener('install',e=>e.waitUntil(caches.open(cacheName).then(c=>c.add('/offline.html'))))
self.addEventListener('fetch',e=>{
  const r=e.request,u=new URL(r.url)
  if(r.method!=='GET'||r.mode!=='navigate'||u.origin!==location.origin||u.pathname.startsWith('/api'))return
  e.respondWith(fetch(r).catch(async()=> (await caches.open(cacheName)).match('/offline.html')))
})
