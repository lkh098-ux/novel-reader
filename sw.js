'use strict';
const prefix='dalpi-'+self.registration.scope+'-';
const version=prefix+'3';
const files=['./','./index.html','./style.css','./pako_inflate.min.js','./parser.js','./app.js','./manifest.json','./icon192.png','./icon512.png'];
const assets=new Set(files.map(path=>new URL(path,self.registration.scope).href));
self.addEventListener('install',event=>{
 event.waitUntil(caches.open(version).then(cache=>cache.addAll(files.map(path=>new Request(new URL(path,self.registration.scope),{cache:'reload'})))));
});
self.addEventListener('activate',event=>{
 event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith(prefix)&&key!==version)await caches.delete(key);
  await self.clients.claim();
 })());
});
self.addEventListener('fetch',event=>{
 const req=event.request;
 if(req.method!=='GET')return;
 const url=new URL(req.url);url.search='';
 if(!assets.has(url.href))return;
 event.respondWith((async()=>{
  const cache=await caches.open(version);
  const hit=await cache.match(url.href);
  if(hit)return hit;
  const response=await fetch(req);
  if(response.ok)await cache.put(url.href,response.clone());
  return response;
 })());
});
