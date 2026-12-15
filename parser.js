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
    const n=u16(p+10), entries=new Map(), folded=new Map();
    p=u32(p+16);
    let total=0;
    for(let i=0;i<n;i++){
      if(u32(p)!==0x02014b50)fail('지원하지 않는 ZIP 형식');
      const length=u16(p+28),raw=bytes.subarray(p+46,p+46+length);
      let name;
      try{name=utf.decode(raw)}catch{name=new TextDecoder('euc-kr').decode(raw)}
      name=normalize(name);
      entries.set(name,p);
      const key=name.toLowerCase();
      folded.set(key,folded.has(key)?null:name);
      p+=46+length+u16(p+30)+u16(p+32);
    }
    function find(name){
      const path=normalize(name);
      return entries.has(path)?path:folded.get(path.toLowerCase());
    }
    async function read(name){
      const i=entries.get(name);
      if(i===undefined)fail('EPUB 항목 누락 '+name);
      const method=u16(i+10),size=u32(i+24),local=u32(i+42);
      if(u16(i+8)&1)fail('암호화된 ZIP 항목 '+name);
      if(![0,8].includes(method))fail('미지원 ZIP 압축 방식 '+method+' · '+name);
      if(u32(local)!==0x04034b50)fail('ZIP 헤더 손상 '+name);
      if(size>33554432 || (total+=size)>201326592)fail('EPUB 압축 해제 한도 초과');
      const start=local+30+u16(local+26)+u16(local+28);
      const data=bytes.subarray(start,start+u32(i+20));
      if(data.length!==u32(i+20))fail('ZIP 데이터 누락 '+name);
      if(!method){
        if(data.length!==size)fail('STORE 크기 오류 '+name);
        return data;
      }
      const out=new Uint8Array(size);
      let offset=0;
      function add(value){
        if(offset+value.length>size)fail('잘못된 압축 크기 '+name);
        out.set(value,offset);offset+=value.length;
      }
      let ds;
      try{ds=new DecompressionStream('deflate-raw')}catch{}
      if(ds){
        const reader=new Blob([data]).stream().pipeThrough(ds).getReader();
        try{
          for(;;){
            const {value,done}=await reader.read();
            if(done)break;
            add(value);
          }
        }catch(err){await reader.cancel().catch(()=>{});fail('DEFLATE 오류 '+name+' · '+err.message)}
      }else{
        if(!globalThis.pako?.Inflate)fail('DEFLATE 미지원 · pako_inflate.min.js 배포를 확인하세요');
        const inflater=new pako.Inflate({raw:true});
        inflater.onData=add;
        if(!inflater.push(data,true)||inflater.err)fail('DEFLATE 오류 '+name);
      }
      if(offset!==size)fail('압축 데이터 손상 '+name);
      return out;
    }
    return {read,find,names:[...entries.keys()]};
  }
  function normalize(path){
    const parts=[];
    for(const part of path.replace(/\\/g,'/').split('/')){
      if(part==='..')parts.pop();
      else if(part && part!=='.')parts.push(part);
    }
    return parts.join('/').normalize('NFC');
  }
  function decode(s){try{return decodeURIComponent(s)}catch{return s}}
  const all=(root,tag)=>Array.from(root.getElementsByTagNameNS('*',tag));
  const first=(root,tag)=>all(root,tag)[0];
  async function epub(bytes,title,stage,warn){
    stage('ZIP 열기');
    const {read,find,names}=archive(bytes);
    function resolve(base,href){
      if(!href)return '';
      const raw=href.trim().replace(/\\/g,'/');
      if(/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(raw))return '';
      const path=raw.split(/[?#]/)[0];
      if(!path)return base;
      const dir=path.startsWith('/')?'':base.slice(0,base.lastIndexOf('/')+1);
      const target=normalize(dir+decode(path));
      return find(target)||find(dir+path)||target;
    }
    async function xml(path,html=false){
      const data=await read(path);
      let src;
      if(data[0]===255&&data[1]===254)src=new TextDecoder('utf-16le').decode(data);
      else if(data[0]===254&&data[1]===255)src=new TextDecoder('utf-16be').decode(data);
      else try{src=utf.decode(data)}catch{
        src=new TextDecoder('euc-kr',{fatal:true}).decode(data);
        warn('EUC-KR로 해석 · '+path);
      }
      if(/<!ENTITY/i.test(src))fail('XML 엔티티 선언 미지원 · '+path);
      const parser=new DOMParser();
      let doc=parser.parseFromString(src.replace(/&nbsp;/g,'&#160;'),'application/xml');
      if(html && (first(doc,'parsererror')||!first(doc,'body'))){
        // Template contents stay detached. No imported HTML is inserted into the live document.
        const template=document.createElement('template');
        template.innerHTML=src;
        doc=document.implementation.createHTMLDocument('');
        const body=doc.body;
        body.append(template.content);
        for(const element of body.querySelectorAll('title,head,style,script,template,noscript'))element.remove();
        warn('HTML 문법으로 복구 · '+path);
      }else if(first(doc,'parsererror'))fail('XML 해석 실패 · '+path);
      return doc;
    }
    stage('container.xml 경로 확인');
    let path;
    try{
      const container=await xml(find('META-INF/container.xml')||'META-INF/container.xml');
      for(const root of all(container,'rootfile')){
        const target=resolve('',root.getAttribute('full-path'));
        if(target && find(target)){path=target;break}
      }
      if(!path)fail('rootfile의 OPF 경로를 찾지 못했습니다');
    }catch(err){
      const candidates=names.filter(f=>/\.opf$/i.test(f)&&!f.startsWith('__MACOSX/'));
      if(candidates.length!==1)throw err;
      path=candidates[0];warn(err.message+' · '+path+' 사용');
    }
    stage('OPF 읽기 · '+path);
    const opf=await xml(path);
    title=first(opf,'title')?.textContent.trim()||title;
    const items=new Map(),types=new Map();
    let nav,ncx;
    for(const item of all(opf,'item')){
      const file=resolve(path,item.getAttribute('href'));
      if(!file)continue;
      const type=(item.getAttribute('media-type')||'').toLowerCase().split(';')[0].trim();
      items.set(item.getAttribute('id')?.trim()||file,file);types.set(file,type);
      if(/\bnav\b/.test(item.getAttribute('properties')))nav=file;
      if(type==='application/x-dtbncx+xml'||/\.ncx$/i.test(file))ncx=file;
    }
    stage('spine 및 manifest 확인');
    const isPage=file=>file && (/html/.test(types.get(file))||/\.x?html?$/i.test(file));
    let order=[];
    for(const ref of all(opf,'itemref')){
      const id=ref.getAttribute('idref')?.trim(),file=items.get(id);
      if(!file)warn('spine 참조 누락 · '+id);
      else if(isPage(file))order.push(file);
    }
    if(!order.some(f=>f!==nav && find(f))){
      order=[...items.values()].filter(f=>isPage(f)&&f!==nav);
      warn('유효한 spine이 없어 manifest 순서 사용');
    }
    if(!order.length)fail('HTML 또는 XHTML 본문 항목이 없습니다');
    const anchors=new Map(),fallback=[],images={},blobs=new Map();
    // Keep offsets in UTF-16 units without flattening the growing book for every paragraph.
    const parts=[];
    let length=0,last='',lastYield=performance.now();
    function append(s){
      if(!s)return;
      parts.push(s);length+=s.length;last=s[s.length-1];
    }
    const newline=()=>{if(length && last!=='\n')append('\n')};
    for(const [i,file] of order.entries()){
      stage('본문 추출 '+(i+1)+'/'+order.length+' · '+file);
      if(performance.now()-lastYield>60){
        await new Promise(done=>setTimeout(done,0));lastYield=performance.now();
      }
      let doc;
      try{doc=await xml(file,true)}catch(err){
        if(file!==nav)throw err;
        warn(err.message);continue;
      }
      const body=first(doc,'body');
      if(!body)fail('body가 없습니다');
      anchors.set(file,length);
      fallback.push({at:length,name:(first(body,'h1')||first(body,'h2')||first(doc,'title'))?.textContent.trim()||'구간 '+(fallback.length+1)});
      const pending=[];
      function visit(el){
        if(el.nodeType===3 || el.nodeType===4){
          let s=el.data.replace(/\s+/g,' ');
          if(!length || last==='\n' || last===' ')s=s.trimStart();
          append(s);return;
        }
        if(el.nodeType!==1)return;
        const tag=el.localName.toLowerCase();
        if(['script','style','iframe','object','audio','video'].includes(tag))return;
        const block=/^(p|div|li|tr|h[1-6]|section|blockquote|figure|article)$/.test(tag);
        if(block)newline();
        if(el.id)anchors.set(file+'#'+el.id,length);
        if(tag==='br')append('\n');
        if(tag==='img'||tag==='image'){
          const src=resolve(file,el.getAttribute('src')||el.getAttribute('href')||el.getAttribute('xlink:href')||'');
          if(/^image\/(jpeg|png|gif|webp|avif)$/.test(types.get(src))){
            newline();pending.push([length,src,parts.length]);append('\ufffc\n');
          }else append(el.getAttribute('alt'));
        }
        for(const child of el.childNodes)visit(child);
        if(block)newline();
      }
      visit(body);newline();
      for(const [at,src,part] of pending){
        if(!blobs.has(src)){
          try{blobs.set(src,new Blob([await read(src)],{type:types.get(src)}))}
          catch(err){blobs.set(src,null);warn('삽화 생략 · '+err.message)}
        }
        if(blobs.get(src))images[at]=blobs.get(src);
        else parts[part]='□\n';
      }
    }
    const text=parts.join('');
    if(!text.replace(/[□\s]/g,'') && !Object.keys(images).length)fail('본문 텍스트나 삽화가 없습니다');
    stage('목차 생성');
    const toc=[];
    function link(base,href,name){
      const dest=resolve(base,href),fragment=decode(href?.split('#')[1]||'');
      const at=anchors.get(dest+'#'+fragment)??anchors.get(dest);
      if(at!==undefined && name?.trim())toc.push({at,name:name.trim()});
    }
    if(nav)try{
      const sections=all(await xml(nav,true),'nav');
      const section=sections.find(e=>e.getAttribute('epub:type')==='toc')||sections[0];
      if(section)for(const a of all(section,'a'))link(nav,a.getAttribute('href'),a.textContent);
    }catch(err){warn('nav 목차 생략 · '+err.message)}
    if(!toc.length && ncx)try{for(const point of all(await xml(ncx),'navPoint'))
      link(ncx,first(point,'content')?.getAttribute('src'),first(point,'text')?.textContent);
    }catch(err){warn('NCX 목차 생략 · '+err.message)}
    return {title,text,images,toc:(toc.length?toc:fallback).sort((a,b)=>a.at-b.at)};
  }
  return async(file,encoding='auto',stage=()=>{})=>{
    const warnings=new Set();
    const warn=message=>warnings.add(message);
    stage('파일 읽기');
    const format=file.name.split('.').pop().toUpperCase();
    if(!['TXT','EPUB'].includes(format))fail('TXT 또는 EPUB을 선택하세요');
    const bytes=new Uint8Array(await file.arrayBuffer());
    stage('파일 식별');
    const hash=await crypto.subtle.digest('SHA-256',bytes);
    const id=Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
    const name=file.name.replace(/\.[^.]+$/,'');
    const data=format==='TXT'?txt(bytes,name,encoding):await epub(bytes,name,stage,warn);
    if(!data.text.trim())fail('읽을 수 있는 본문이 없습니다');
    if(!data.toc.length || data.toc[0].at>0)data.toc.unshift({name:'처음',at:0});
    return {id,format,warnings:[...warnings],...data};
  };
})();
