'use strict';
const $=id=>document.getElementById(id);
const icons={
 moon:'M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12M17 3v6m-3-3h6',
 books:'M3 4h4v16H3zM10 4v16M14 5l4-1 4 15-4 1z',
 gear:'M3 7h6m4 0h8M3 17h10m4 0h4M9 4h4v6H9zM13 14h4v6h-4z',
 save:'M4 15v5h16v-5M12 3v12m-5-5 5 5 5-5',
 back:'M20 12H4m7-7-7 7 7 7',mark:'M6 3h12v18l-6-4-6 4z',
 list:'M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11',
 search:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0m-2 5 6 6',
 play:'M6 4v16l14-8z',type:'M3 19 9 4l6 15m-10-5h8m2-5h7m-3.5 0v10'
};
for(const i of document.querySelectorAll('i'))i.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+icons[i.dataset.icon]+'"/></svg>';
function el(tag,value,cls){
 const e=document.createElement(tag);
 if(value!==undefined)e.textContent=value;
 if(cls)e.className=cls;
 return e;
}
function button(name,fn,cls='entry'){
 const b=el('button',name,cls);b.onclick=fn;return b;
}
let timer;
function toast(msg){
 clearTimeout(timer);$('toast').textContent=msg;$('toast').hidden=false;
 timer=setTimeout(()=>$('toast').hidden=true,3200);
}
window.onunhandledrejection=e=>toast('작업 실패 · '+(e.reason?.message||e.reason));
const defaults={size:19,line:1.85,gap:10,pad:26,font:'system-ui',theme:'#000000',trim:true,indent:false,wake:false,speed:36,encoding:'auto'};
const fields={
 theme:['배경',{'#000000':'OLED 블랙','#121212':'다크 그레이','#1E1914':'세피아'}],
 font:['글꼴',{'system-ui':'시스템','sans-serif':'고딕',serif:'명조',monospace:'고정폭'}],
 size:['글자 크기',14,36,1,'px'],line:['줄 간격',1.2,2.6,.05,'배'],
 gap:['문단 간격',0,36,1,'px'],pad:['좌우 여백',16,56,2,'px'],
 trim:['TXT 연속 빈 줄 정리'],indent:['TXT 첫 줄 들여쓰기'],
 encoding:['TXT 가져오기', {auto:'자동 감지','utf-8':'UTF-8','euc-kr':'EUC-KR / CP949'}],
 wake:['읽는 동안 화면 켜기'],speed:['자동 스크롤',8,160,2,'px/s']
};
let db,prefs={...defaults},books=[],book=null,content=null,tab='library';
const sc=$('scroll'),pages=$('pages'),panel=$('panel');
function read(store,key){
 return new Promise((ok,no)=>{
  const table=db.transaction(store).objectStore(store);
  const req=key===undefined?table.getAll():table.get(key);
  req.onsuccess=()=>ok(req.result);req.onerror=()=>no(req.error);
 });
}
function write(...ops){
 return new Promise((ok,no)=>{
  const tx=db.transaction([...new Set(ops.map(x=>x[0]))],'readwrite');
  let cause;
  tx.onerror=e=>{cause=e.target.error};
  tx.oncomplete=()=>ok();tx.onabort=()=>no(cause||tx.error||Error('저장 트랜잭션 중단'));
  try{
   for(const [name,key,val] of ops){
    const s=tx.objectStore(name);
    if(val===undefined)s.delete(key);else s.put(val,key);
   }
  }catch(e){tx.abort();no(e)}
 });
}
const save=()=>write(['books',book.id,book]);
const date=t=>t?new Date(t).toLocaleDateString('ko-KR'):'읽기 전';
const pct=(b,at=b.at)=>at>=b.length?100:Math.floor(at/b.length*100);
function library(){
 books.sort((a,b)=>b.last-a.last||b.added-a.added);
 const hero=$('hero'),latest=books[0];
 hero.replaceChildren(el('small',latest?(latest.last?'이어 읽기':'첫 페이지'):'나만의 서재'),
 el('b',latest?.title||'오늘 밤, 어떤 이야기를 읽을까요?'),
 el('span',latest?pct(latest)+'%  ·  읽기  →':'TXT · EPUB 가져오기  →'));
 hero.onclick=()=>latest?openBook(latest):$('files').click();
 $('count').textContent='모든 책  '+books.length;
 $('list').replaceChildren();
 for(const b of books){
  const row=el('div',undefined,'item'),open=button('',()=>openBook(b),'');
  const cover=el('span',b.title.slice(0,1),'cover');
  cover.style.setProperty('--h','hsl('+parseInt(b.id.slice(0,4),16)%360+' 28% 34%)');
  const info=el('div',b.title,'info'),meter=el('progress');
  meter.max=100;meter.value=pct(b);
  if(b.fileName)info.append(el('small',b.fileName));
  info.append(el('small',b.format+' · '+pct(b)+'% · '+date(b.last)),meter);
  open.append(cover,info);
  const del=button('⋯',async()=>{
   if(!confirm(b.title+' 책과 모든 독서 기록을 삭제할까요?'))return;
   await write(['books',b.id],['content',b.id],['state','active']);
   books=books.filter(x=>x.id!==b.id);library();
  },'');
  del.setAttribute('aria-label',b.title+' 삭제');
  row.append(open,del);$('list').append(row);
 }
}
function showTab(name){
 tab=name;
 for(const b of $('tabs').children){
  const on=b.dataset.tab===name;b.classList.toggle('active',on);$(b.dataset.tab).hidden=!on;
 }
 if(name==='library')library();
 if(name==='backup')navigator.storage?.estimate().then(s=>$('storage').textContent='이 사이트 사용량 약 '+Math.ceil(s.usage/1048576)+' MB');
 window.scrollTo(0,0);
}
for(const b of $('tabs').children)b.onclick=()=>showTab(b.dataset.tab);
$('add').onclick=()=>$('files').click();
let busy=false;
function explain(err){
 const hints={
  QuotaExceededError:'기기 또는 사이트 저장 공간이 부족합니다. 공간을 확보한 뒤 다시 시도하세요.',
  VersionError:'저장소 버전이 다릅니다. 기존 앱과 탭을 닫고 최신 버전을 확인하세요.',
  NotFoundError:'필요한 파일 또는 저장소를 찾지 못했습니다.',
  DataCloneError:'브라우저에서 본문 또는 삽화를 저장할 수 없습니다.',
  SecurityError:'브라우저의 사이트 저장 권한을 확인하세요.'
 };
 return [hints[err?.name],err?.message||String(err)].filter(Boolean).join(' · ');
}
function report(msg){$('report').textContent=msg}
$('files').onchange=async e=>{
 const files=Array.from(e.target.files);e.target.value='';
 if(busy){toast('이전 파일 처리 중입니다. 완료 뒤 선택하세요');return}
 if(!files.length)return;
 busy=true;$('add').disabled=true;$('hero').disabled=true;
 let count=0;
 const messages=[];
 try{
  for(const f of files){
   let step='파서 로드';
   const stage=s=>{step=s;report(f.name+' · '+s)};
   try{
    stage(step);
    if(typeof ReaderParser!=='function')throw Error('parser.js를 불러오지 못했습니다');
    const {id,title,format,text,toc,images,warnings=[]}=await ReaderParser(f,prefs.encoding,stage);
    stage('중복 확인');
    const fileName=format==='EPUB'&&f.name.replace(/\.epub$/i,'')!==title?f.name:'';
    const existing=await read('books',id);
    if(existing){
     if(fileName && !existing.fileName){
      stage('파일명 저장');
      existing.fileName=fileName;
      await write(['books',id,existing]);
      books=await read('books');library();
     }
     messages.push(f.name+' · 이미 책장에 있습니다 (등록 제목: '+existing.title+')');
     continue;
    }
    const b={id,title,fileName,format,length:text.length,added:Date.now(),at:0,last:0,marks:[]};
    stage('IndexedDB 저장');
    await write(['books',id,b],['content',id,{text,toc,images}]);
    count++;
    stage('저장 완료 · 책장 갱신');
    books.push(b);library();
    const notes=warnings.slice(0,3);
    if(warnings.length>3)notes.push('외 '+(warnings.length-3)+'건');
    messages.push('✓ '+title+(fileName?' ('+fileName+')':'')+' · '+text.length.toLocaleString()+'자',...notes);
   }catch(err){
    messages.push('실패 · '+f.name+' ['+step+'] '+explain(err));
   }
  }
 }finally{
  busy=false;$('add').disabled=false;$('hero').disabled=false;
  report(count+' / '+files.length+'권 저장\n'+messages.join('\n'));
 }
};
function control(key){
 const [name,min,max,step,unit]=fields[key],row=el('label',name);
 const input=el(typeof min==='object'?'select':'input'),value=el('output');
 if(typeof min==='object'){
  for(const [v,n] of Object.entries(min))input.add(new Option(n,v));
  input.value=prefs[key];
 }else if(min===undefined){
  input.type='checkbox';input.checked=prefs[key];
  if(key==='wake'&&!navigator.wakeLock){input.disabled=true;row.append(' (미지원)')}
 }else{
  Object.assign(input,{type:'range',min,max,step,value:prefs[key]});
  value.textContent=prefs[key]+unit;row.append(value);
 }
 input.name=key;
 input.oninput=()=>{
  prefs[key]=input.type==='checkbox'?input.checked:input.type==='range'?Number(input.value):input.value;
  value.textContent=prefs[key]+unit;
  write(['state','prefs',prefs]);
  if(key==='wake')wake();
  if(!['wake','speed','encoding'].includes(key))styleReader();
 };
 row.append(input);return row;
}
function settings(){
 $('controls').replaceChildren(...Object.keys(fields).map(control),el('p','인코딩은 새로 가져오는 TXT에 적용됩니다. 글꼴은 기기에 따라 다르게 보일 수 있습니다.'));
 styleReader();
}
function styleReader(){
 const s=document.documentElement.style;
 for(const k of ['pad','size','gap'])s.setProperty('--'+k,prefs[k]+'px');
 s.setProperty('--line',prefs.line);s.setProperty('--font',prefs.font);
 s.setProperty('--bg',prefs.theme);s.setProperty('--ink',prefs.theme==='#1E1914'?'#e7d5bc':'#e6e4eb');
 document.querySelector('meta[name=theme-color]').content=prefs.theme;
 if(book){
  pages.classList.toggle('indent',prefs.indent&&book.format==='TXT');
  jump(book.at);
 }
}

// Each visible block keeps its original UTF-16 offset.
let starts=[],lo=0,hi=0,urls=new Map(),saveTimer,frame,auto=0,lock,requesting=false;
function indexText(){
 const t=content.text;starts=[0];
 for(let i=3200;i<t.length;i+=3200){
  const end=t.indexOf('\n',i);
  if(end>=0 && end<i+800)i=end+1;
  else if(/[\uDC00-\uDFFF]/.test(t[i]))i++;
  if(i<t.length)starts.push(i);
 }
}
function block(i){
 const div=el('div'),t=content.text,end=starts[i+1]??t.length;
 let at=starts[i];
 while(at<end){
  const nl=t.indexOf('\n',at),stop=nl<0?end:Math.min(nl,end);
  const str=t.slice(at,stop);
  if(!(prefs.trim && book.format==='TXT' && !str.trim() && at>1 && t[at-2]==='\n' && at!==starts[i])){
   const line=el('div',str||'\u00a0','line');line.at=at;
   if(content.images[at]){
    const img=el('img');
    if(!urls.has(at))urls.set(at,URL.createObjectURL(content.images[at]));
    img.src=urls.get(at);img.alt='삽화';img.loading='lazy';
    img.style.height='min(65vh, 520px)';
    line.replaceChildren(img);
   }
   div.append(line);
  }
  at=stop+1;
 }
 return div;
}
function preceding(arr,at,key=x=>x){
 let l=0,r=arr.length;
 while(l+1<r){
  const m=(l+r)>>1;
  if(key(arr[m])<=at)l=m;else r=m;
 }
 return l;
}
function topY(){return parseFloat(getComputedStyle(pages).paddingTop)}
function jump(pos){
 if(!book)return;
 pause();clearTimeout(saveTimer);saveTimer=0;
 const at=Math.max(0,Math.min(book.length,pos));
 const index=preceding(starts,at);
 lo=Math.max(0,index-1);hi=Math.min(starts.length-1,index+1);
 releaseImages(pages);pages.replaceChildren();
 for(let i=lo;i<=hi;i++)pages.append(block(i));
 while(!pages.querySelector('.line')&&hi<starts.length-1)pages.append(block(++hi));
 const lines=pages.querySelectorAll('.line');
 const line=lines[preceding(lines,at,l=>l.at)];
 if(line){
  let y=line.getBoundingClientRect().top;
  if(line.firstChild.nodeType===3 && at>line.at){
   const r=document.createRange(),n=line.firstChild;
   const start=Math.min(n.length-1,at-line.at);
   r.setStart(n,start);r.setEnd(n,start+1);
   const rect=r.getBoundingClientRect();
   if(rect.height)y=rect.top-(parseFloat(getComputedStyle(line).lineHeight)-rect.height)/2;
  }
  sc.scrollTop=at===book.length?sc.scrollHeight:sc.scrollTop+y-topY();
 }
 book.at=at;statusReader();schedule();
}
function releaseImages(parent){
 for(const img of parent.querySelectorAll('img')){
  URL.revokeObjectURL(img.src);urls.delete(img.parentNode.at);
 }
}
function maintain(){
 const h=sc.clientHeight;
 if(sc.scrollHeight-sc.scrollTop-h<h*2 && hi<starts.length-1){
  pages.append(block(++hi));
  while(hi-lo>3 && pages.firstChild.getBoundingClientRect().bottom < -h){
   const height=pages.firstChild.getBoundingClientRect().height;
   releaseImages(pages.firstChild);pages.firstChild.remove();lo++;sc.scrollTop-=height;
  }
 }
 if(sc.scrollTop<h && lo>0){
  const before=sc.scrollHeight;
  pages.prepend(block(--lo));sc.scrollTop+=sc.scrollHeight-before;
  while(hi-lo>3 && pages.lastChild.getBoundingClientRect().top>h*2){
   releaseImages(pages.lastChild);pages.lastChild.remove();hi--;
  }
 }
}
function capture(){
 if(!book)return;
 maintain();
 if(hi===starts.length-1 && sc.scrollHeight-sc.clientHeight-sc.scrollTop<2){
  if(sc.scrollTop>0)book.at=book.length;
  pause();
 }else{
  const y=topY()+prefs.size*prefs.line*.45;
  const x=pages.getBoundingClientRect().left+prefs.pad+1;
  const overlay=!$('reader').classList.contains('quiet')||panel.open;
  if(overlay){$('top').style.pointerEvents='none';panel.style.pointerEvents='none'}
  const range=document.caretRangeFromPoint(x,y);
  if(overlay){$('top').style.pointerEvents='';panel.style.pointerEvents=''}
  const node=range?.startContainer;
  const line=(node?.parentElement)?.closest('.line');
  if(line && pages.contains(line))book.at=line.at+(node.nodeType===3?range.startOffset:0);
  else{
   const first=Array.from(pages.querySelectorAll('.line')).find(l=>l.getBoundingClientRect().bottom>y);
   if(first && !(panel.open && book.at>=first.at && book.at<=first.at+first.textContent.length))book.at=first.at;
  }
 }
 statusReader();schedule();
}
function schedule(){
 if(!saveTimer)saveTimer=setTimeout(()=>{saveTimer=0;if(book)save()},450);
}
function statusReader(){
 const chap=content.toc[preceding(content.toc,book.at,t=>t.at)];
 $('chapter').textContent=chap.name;
 $('progress').textContent=pct(book)+'% · '+(book.length-book.at).toLocaleString()+'자 남음';
 $('seek').value=book.at/book.length*10000;
}
sc.onscroll=()=>{if(!frame)frame=requestAnimationFrame(()=>{frame=0;capture()})};
$('seek').onchange=e=>jump(Math.round(book.length*e.target.value/10000));
let opening=false;
async function openBook(b){
 if(opening||book)return;
 opening=true;
 try{
  content=await read('content',b.id);
  if(!content)throw Error('본문을 찾을 수 없습니다');
  book=b;book.last=Date.now();indexText();
  $('title').textContent=b.title;$('home').hidden=true;$('reader').hidden=false;
  $('reader').classList.add('quiet');
  if(!history.state?.reader)history.pushState({reader:true},'');
  styleReader();write(['books',book.id,book],['state','active',book.id]);wake();
  toast('양옆 탭으로 이동 · 중앙 탭으로 메뉴 열기');
 }finally{opening=false}
}
function exitReader(){
 if(!book)return;
 pause();dismiss();write(['books',book.id,book],['state','active']);book=content=null;
 pages.replaceChildren();urls.forEach(v=>URL.revokeObjectURL(v));urls.clear();
 $('reader').hidden=true;$('home').hidden=false;showTab('library');wake();
}
window.onpopstate=exitReader;
$('back').onclick=()=>history.back();
window.onresize=()=>{if(book&&!panel.open)jump(book.at)};
async function wake(){
 const active=()=>book && prefs.wake && !document.hidden;
 if(!active()){
  const old=lock;lock=null;await old?.release();return;
 }
 if(!navigator.wakeLock||requesting||lock&&!lock.released)return;
 requesting=true;
 try{
  lock=await navigator.wakeLock.request('screen');
  if(!active())await lock.release();
 }catch{toast('화면 켜기를 사용할 수 없습니다')}
 finally{requesting=false}
}
document.onvisibilitychange=()=>{if(document.hidden){pause();if(book)save()}wake()};
window.onpagehide=()=>{pause();if(book)save();lock?.release()};
window.onpageshow=()=>wake();
function pause(){cancelAnimationFrame(auto);auto=0}
function start(){
 dismiss();$('reader').classList.add('quiet');
 let last=performance.now(),carry=0;
 function step(now){
  carry+=Math.min(80,now-last)*prefs.speed/1000;last=now;
  const dy=Math.floor(carry);carry-=dy;sc.scrollTop+=dy;
  if(hi===starts.length-1&&sc.scrollTop+sc.clientHeight>=sc.scrollHeight-1){pause();return}
  auto=requestAnimationFrame(step);
 }
 auto=requestAnimationFrame(step);
}
let stopped=false;
document.addEventListener('pointerdown',()=>{stopped=!!auto;pause()},true);
for(const event of ['wheel','keydown','touchstart'])document.addEventListener(event,()=>{
 pause();
},{passive:true});
sc.onclick=e=>{
 if(stopped||!getSelection().isCollapsed)return;
 const x=e.clientX,w=sc.clientWidth;
 if(x<28||x>w-28)return;
 const dir=x<w*.33?-1:x>w*.67?1:0;
 if(dir && sc.scrollHeight<=sc.clientHeight+1)jump(dir>0?book.length:0);
 else if(dir)sc.scrollBy(0,dir*Math.max(80,sc.clientHeight-prefs.size*prefs.line*2));
 else $('reader').classList.toggle('quiet');
};
function resetPanel(){
 $('settings').append($('controls'));$('body').replaceChildren();
}
function dismiss(){panel.close();resetPanel()}
$('close').onclick=dismiss;
panel.oncancel=e=>{e.preventDefault();dismiss()};
panel.onclick=e=>{if(e.target===panel&&e.clientY<panel.getBoundingClientRect().top)dismiss()};
function sheet(title,...nodes){
 pause();resetPanel();$('heading').textContent=title;
 $('body').append(...nodes);if(!panel.open)panel.showModal();$('body').scrollTop=0;
}
$('type').onclick=()=>sheet('독서 설정',$('controls'));
$('play').onclick=()=>sheet('자동 스크롤',control('speed'),el('p','화면을 터치하면 즉시 멈춥니다.'),button('시작',start,'accent'));
function go(at){dismiss();jump(at);$('reader').classList.add('quiet')}
$('toc').onclick=()=>{
 const toc=content.toc,index=preceding(toc,book.at,t=>t.at);
 const list=el('div');
 toc.forEach((t,i)=>list.append(button((i===index?'● ':'')+t.name+' · '+pct(book,t.at)+'%',()=>go(t.at),i===index?'entry current':'entry')));
 const focus=()=>list.children[index].scrollIntoView({block:'center'});
 sheet('목차',button('현재 읽는 위치로 이동',focus),list);
 focus();
};
$('search').onclick=()=>{
 const input=el('input'),list=el('div'),summary=el('p');
 input.type='search';input.placeholder='본문 검색어 입력';
 const form=el('form');form.className='row';form.append(input,button('검색',null,'accent'));
 form.lastChild.style.whiteSpace='nowrap';
 form.onsubmit=e=>{
  e.preventDefault();input.blur();list.replaceChildren();
  const q=input.value.trim(),t=content.text;
  if(!q){summary.textContent='검색어를 입력하세요';return}
  let pos=0,n=0;
  function more(){
   for(let i=0;i<60;i++){
    const at=t.indexOf(q,pos);if(at<0){pos=-1;break}
    n++;pos=at+q.length;
    const b=button(pct(book,at)+'% · '+t.slice(Math.max(0,at-18),at),()=>go(at));
    b.append(el('mark',q),t.slice(pos,pos+35));list.append(b);
   }
   summary.textContent=n?'검색 결과 '+n+'건'+(pos>=0?' 이상':''):'검색 결과가 없습니다';
   if(pos>=0)list.append(button('더 보기',e=>{e.currentTarget.remove();more()}));
  }
  more();
 };
 sheet('본문 검색',form,summary,list);input.focus();
};
function edit(mark){
 const m=mark||{at:book.at,created:Date.now(),snippet:content.text.slice(Math.min(book.at,Math.max(0,book.length-60)),book.at+85),note:''};
 const note=el('textarea');note.placeholder='메모 (선택)';note.value=m.note;note.maxLength=2000;
 sheet(mark?'메모 수정':'북마크 추가',el('p',m.snippet),note,button('저장',async()=>{
  m.note=note.value;if(!mark)book.marks.push(m);await save();dismiss();toast('북마크 저장 완료');
 },'accent'));
}
$('mark').onclick=()=>edit();
let recent=false;
function bookmarks(){
 const list=el('div'),tools=el('div',undefined,'tools');
 tools.append(button(recent?'등록순 ↓':'위치순 ↑',()=>{recent=!recent;bookmarks()},''),button('＋ 현재 위치',()=>edit(),'accent'));
 for(const m of [...book.marks].sort((a,b)=>recent?b.created-a.created:a.at-b.at)){
  const row=el('div',undefined,'tools');
  row.append(button('메모 수정',()=>edit(m),''),button('삭제',()=>{
   if(confirm('북마크를 삭제할까요?')){book.marks=book.marks.filter(x=>x!==m);save();bookmarks()}
  },''));
  list.append(button(pct(book,m.at)+'% · '+date(m.created)+' · '+m.snippet,()=>go(m.at)),el('p',m.note),row);
 }
 if(!book.marks.length)list.append(el('p','저장한 북마크가 없습니다.'));
 sheet('북마크',tools,list);
}
$('marks').onclick=bookmarks;

$('export').onclick=()=>{
 const records=books.map(({id,title,length,at,last,marks})=>({id,title,length,at,last,marks}));
 const link=el('a');
 link.href=URL.createObjectURL(new Blob([JSON.stringify({version:1,prefs,records})],{type:'application/json'}));
 link.download='dalpi-'+Date.now()+'.json';link.click();
 setTimeout(()=>URL.revokeObjectURL(link.href),30000);
};
$('restore').onclick=()=>$('json').click();
function validate(data){
 const check=v=>{if(!v)throw Error('백업 형식이나 값이 올바르지 않습니다')};
 check(data?.version===1 && Array.isArray(data.records)&&data.prefs);
 const options={};
 for(const [k,[,min,max]] of Object.entries(fields)){
  const v=data.prefs[k];
  check(min===undefined?typeof v==='boolean':typeof min==='object'?typeof v==='string'&&Object.hasOwn(min,v):Number.isFinite(v)&&v>=min&&v<=max);
  options[k]=v;
 }
 const num=(v,max=8640000000000000)=>Number.isSafeInteger(v)&&v>=0&&v<=max;
 const seen=new Set(),updates=[];
 for(const rec of data.records){
  const {id,length,last,at,marks}=rec;
  check(typeof id==='string'&&/^[a-f0-9]{64}$/.test(id)&&!seen.has(id)&&num(length)&&num(last)&&num(at,length)&&Array.isArray(marks));
  seen.add(id);
  const clean=marks.map(({at,created,note,snippet})=>{
   check(num(at,length)&&num(created)&&typeof note==='string'&&typeof snippet==='string');
   return {at,created,note,snippet};
  });
  const b=books.find(x=>x.id===id && x.length===length);
  if(b)updates.push(['books',id,{...b,last,at,marks:clean}]);
 }
 return {options,updates};
}
$('json').onchange=async e=>{
 const file=e.target.files[0];e.target.value='';if(!file)return;
 try{
  const data=JSON.parse(await file.text());
  const {options,updates}=validate(data);
  if(book||busy)throw Error('책장 작업이 끝난 후 복원하세요');
  if(!confirm('설정과 '+updates.length+'권의 기록을 덮어씁니다. 일치하지 않는 '+(data.records.length-updates.length)+'권은 건너뜁니다. 계속할까요?'))return;
  await write(['state','prefs',options],...updates);
  prefs=options;books=await read('books');settings();library();toast('복원 완료');
 }catch(err){alert('복원 실패 · '+err.message)}
};
async function init(){
 if(!isSecureContext)throw Error('HTTPS 또는 localhost에서 열어 주세요');
 db=await new Promise((ok,no)=>{
  const req=indexedDB.open('dalpi',1);
  req.onblocked=()=>report('저장소 열기 대기 중 · 다른 달피 탭을 닫아 주세요');
  req.onupgradeneeded=()=>{for(const name of ['books','content','state'])req.result.createObjectStore(name)};
  req.onsuccess=()=>ok(req.result);req.onerror=()=>no(req.error);
 });
 db.onversionchange=()=>{db.close();$('add').disabled=true;report('저장소 버전 변경 · 앱을 다시 열어 주세요')};
 for(const name of ['books','content','state']){
  if(!db.objectStoreNames.contains(name))throw Error('저장소 스키마에 '+name+'이 없습니다');
 }
 prefs={...defaults,...await read('state','prefs')};
 books=await read('books');settings();showTab('library');
 if(typeof ReaderParser!=='function')report('파서 로드 실패 · parser.js를 확인하세요');
 else{
  $('add').disabled=false;
  report(globalThis.pako?.Inflate?'':'pako_inflate.min.js 로드 실패 · DEFLATE 호환 모드를 사용할 수 없습니다');
 }
 const active=await read('state','active');
 const recentBook=books.find(b=>b.id===active);
 if(recentBook)await openBook(recentBook);
 if('serviceWorker' in navigator){
  try{
   await navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'});
   await navigator.serviceWorker.ready;
   $('offline').textContent='● 오프라인 준비 완료 · v3';
  }catch{$('offline').textContent='오프라인 준비 실패'}
 }
}
init().catch(err=>report('앱 초기화 실패 · '+explain(err)));

