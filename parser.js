'use strict';
const ReaderParser = (() => {
  const fail = msg => { throw Error(msg) };
  const utf = new TextDecoder('utf-8',{fatal:true});
  function txt(bytes,title,encoding){
    let text;
    if(encoding!=='auto') text=new TextDecoder(encoding).decode(bytes);
    else if(bytes[0]===255 && bytes[1]===254) text=new TextDecoder('utf-16le').decode(bytes);
    else if(bytes[0]===254 && bytes[1]===255) text=new TextDecoder('utf-16be').decode(bytes);
    else try{text=utf.decode(bytes)}catch{text=new TextDecoder('euc-kr').decode(bytes)}
    text=text.replace(/\r\n?/g,'\n');
    const toc=[];
    for(const match of text.matchAll(/^[ \t]*(?:제\s*)?\d+\s*[화장권부회](?![가-힣])[^\n]{0,100}$/gm))
      toc.push({name:match[0].trim(),at:match.index});
    return {title,text,toc,images:{}};
  }
  // ZIP central directory. Accept stored and raw deflate entries only.
  function archive(bytes){
    const v=new DataView(bytes.buffer);
    const u16=i=>v.getUint16(i,true), u32=i=>v.getUint32(i,true);
    let p=bytes.length-22;
    while(p>=0 && p>=bytes.length-65557 && u32(p)!==0x06054b50)p--;
    if(p<0 || p<bytes.length-65557)fail('ZIP 구조 오류');
    const n=u16(p+10), entries=new Map();
    p=u32(p+16);
    let total=0;
    for(let i=0;i<n;i++){
      if(u32(p)!==0x02014b50)fail('지원하지 않는 ZIP 형식');
      const length=u16(p+28),name=utf.decode(bytes.subarray(p+46,p+46+length));
      entries.set(name,p);
      p+=46+length+u16(p+30)+u16(p+32);
    }
    return async name=>{
      const i=entries.get(name);
      if(i===undefined)fail('EPUB 항목 누락 '+name);
      const method=u16(i+10),size=u32(i+24),local=u32(i+42);
      if(u16(i+8)&1 || ![0,8].includes(method))fail('암호화 또는 미지원 압축');
      if(size>33554432 || (total+=size)>201326592)fail('EPUB 압축 해제 한도 초과');
      const start=local+30+u16(local+26)+u16(local+28);
      const data=bytes.subarray(start,start+u32(i+20));
      if(!method && data.length===size)return data;
      if(!method || !globalThis.DecompressionStream)fail('압축 해제를 지원하는 브라우저가 필요합니다');
      const stream=new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      const out=new Uint8Array(size),reader=stream.getReader();
      let offset=0;
      for(;;){
        const {value,done}=await reader.read();
        if(done)break;
        if(offset+value.length>size){await reader.cancel();fail('잘못된 압축 크기')}
        out.set(value,offset);offset+=value.length;
      }
      if(offset!==size)fail('압축 데이터 손상');
      return out;
    };
  }
  function resolve(base,href){
    const root='https://book.invalid';
    const url=new URL(href,root+'/'+base);
    if(url.origin!==root)return '';
    return decodeURIComponent(url.pathname.slice(1)+url.hash);
  }
  const all=(root,tag)=>Array.from(root.getElementsByTagNameNS('*',tag));
  const first=(root,tag)=>all(root,tag)[0];
  async function epub(bytes,title){
    const read=archive(bytes);
    async function xml(path){
      const src=utf.decode(await read(path)).replace(/&nbsp;/g,'&#160;');
      if(/<!ENTITY/i.test(src))fail('XML 엔티티 미지원');
      const doc=new DOMParser().parseFromString(src,'application/xml');
      if(first(doc,'parsererror'))fail('XML 해석 실패 '+path);
      return doc;
    }
    const container=await xml('META-INF/container.xml');
    const path=first(container,'rootfile').getAttribute('full-path');
    const opf=await xml(path);
    title=first(opf,'title')?.textContent.trim()||title;
    const items=new Map(),types=new Map();
    let nav,ncx;
    for(const item of all(opf,'item')){
      const file=resolve(path,item.getAttribute('href')),type=item.getAttribute('media-type');
      items.set(item.id,file);types.set(file,type);
      if(/\bnav\b/.test(item.getAttribute('properties')))nav=file;
      if(type==='application/x-dtbncx+xml')ncx=file;
    }
    const anchors=new Map(),fallback=[],images={},blobs=new Map();
    let text='';
    const newline=()=>{if(text && !text.endsWith('\n'))text+='\n'};
    for(const ref of all(opf,'itemref')){
      const file=items.get(ref.getAttribute('idref'));
      if(!file || !/html/.test(types.get(file)))continue;
      const doc=await xml(file),body=first(doc,'body');
      if(!body)continue;
      anchors.set(file,text.length);
      fallback.push({at:text.length,name:(first(body,'h1')||first(body,'h2')||first(doc,'title'))?.textContent.trim()||'구간 '+(fallback.length+1)});
      const pending=[];
      function visit(el){
        if(el.nodeType===3 || el.nodeType===4){
          let s=el.data.replace(/\s+/g,' ');
          if(!text || text.endsWith('\n') || text.endsWith(' '))s=s.trimStart();
          text+=s;return;
        }
        if(el.nodeType!==1)return;
        const tag=el.localName;
        if(['script','style','iframe','object','audio','video'].includes(tag))return;
        const block=/^(p|div|li|tr|h[1-6]|section|blockquote|figure|article)$/.test(tag);
        if(block)newline();
        if(el.id)anchors.set(file+'#'+el.id,text.length);
        if(tag==='br')text+='\n';
        if(tag==='img'||tag==='image'){
          const src=resolve(file,el.getAttribute('src')||el.getAttribute('href')||el.getAttribute('xlink:href')||'');
          if(/^image\/(jpeg|png|gif|webp|avif)$/.test(types.get(src))){
            newline();pending.push([text.length,src]);text+='\ufffc\n';
          }else text+=el.getAttribute('alt')||'';
        }
        for(const child of el.childNodes)visit(child);
        if(block)newline();
      }
      visit(body);newline();
      for(const [at,src] of pending){
        if(!blobs.has(src))blobs.set(src,new Blob([await read(src)],{type:types.get(src)}));
        images[at]=blobs.get(src);
      }
    }
    const toc=[];
    function link(base,href,name){
      const dest=resolve(base,href),at=anchors.get(dest)??anchors.get(dest.split('#')[0]);
      if(at!==undefined && name?.trim())toc.push({at,name:name.trim()});
    }
    if(nav){
      const sections=all(await xml(nav),'nav');
      const section=sections.find(e=>e.getAttribute('epub:type')==='toc')||sections[0];
      if(section)for(const a of all(section,'a'))link(nav,a.getAttribute('href'),a.textContent);
    }
    if(!toc.length && ncx)for(const point of all(await xml(ncx),'navPoint'))
      link(ncx,first(point,'content')?.getAttribute('src'),first(point,'text')?.textContent);
    return {title,text,images,toc:(toc.length?toc:fallback).sort((a,b)=>a.at-b.at)};
  }
  return async(file,encoding)=>{
    const format=file.name.split('.').pop().toUpperCase();
    if(!['TXT','EPUB'].includes(format))fail('TXT 또는 EPUB을 선택하세요');
    const bytes=new Uint8Array(await file.arrayBuffer());
    const hash=await crypto.subtle.digest('SHA-256',bytes);
    const id=Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
    const name=file.name.replace(/\.[^.]+$/,'');
    const data=format==='TXT'?txt(bytes,name,encoding):await epub(bytes,name);
    if(!data.text.trim())fail('읽을 수 있는 본문이 없습니다');
    if(!data.toc.length || data.toc[0].at>0)data.toc.unshift({name:'처음',at:0});
    return {id,format,...data};
  };
})();
