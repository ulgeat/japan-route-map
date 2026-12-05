'use strict';
(() => {
 const TILE_ZOOM=14,EMPTY=new ArrayBuffer(0);
 function tileAt(lng,lat,z=TILE_ZOOM){const n=2**z,s=Math.sin(Math.max(-85.0511,Math.min(85.0511,lat))*Math.PI/180);return{x:Math.floor((lng+180)/360*n),y:Math.floor((.5-Math.log((1+s)/(1-s))/(4*Math.PI))*n),z};}
 async function unpack(input){let bytes=new Uint8Array(input);if(bytes[0]===31&&bytes[1]===139)bytes=new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());if(bytes.length<4)throw Error('타일 묶음이 손상되었습니다.');const length=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(0,true);if(length>1048576||4+length>bytes.length)throw Error('잘못된 타일 색인');const header=JSON.parse(new TextDecoder().decode(bytes.subarray(4,4+length)));if(!header.tiles||typeof header.tiles!=='object')throw Error('타일 색인이 없습니다.');return {tiles:header.tiles,payload:bytes.subarray(4+length)};}
 // Production runs this engine in station-tiles-worker.js.
 function createClient({fetcher=fetch,baseURL,storage=globalThis.caches,memoryLimit=12}={}){
  const base=baseURL||new URL('data/station-detail/',globalThis.document?.baseURI||globalThis.location.href).href,memory=new Map(),pending=new Map(),queue=[];let manifestPromise,active=0,cacheTimer,cacheWrites=[],cacheJob=Promise.resolve();
  const limited=(fn,priority,key)=>new Promise((resolve,reject)=>{queue[priority?'unshift':'push']({fn,resolve,reject,key});pump();});
  function pump(){while(active<3&&queue.length){const job=queue.shift();active++;Promise.resolve().then(job.fn).then(job.resolve,job.reject).finally(()=>{active--;pump();});}}
  async function request(url,options={}){const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),25000);try{return await fetcher(url,{...options,signal:controller.signal});}finally{clearTimeout(timer);}}
  const manifest=()=>manifestPromise||=(async()=>{try{const r=await request(new URL('manifest.json',base).href,{cache:'no-cache'});if(!r.ok)throw Error('상세지도 색인 '+r.status);const m=await r.json();if(m.version!==1||m.zoom!==14||m.groupSize!==4||!m.groups)throw Error('지원하지 않는 상세지도');return m;}catch(e){manifestPromise=null;throw e;}})();
  function saveLater(cache,url,response){cacheWrites.push({cache,url,response});if(cacheTimer)return;cacheTimer=setTimeout(()=>{cacheTimer=null;const writes=cacheWrites;cacheWrites=[];cacheJob=cacheJob.then(async()=>{for(const w of writes)try{await w.cache.put(w.url,w.response);}catch{}try{const keys=await cache.keys();if(keys.length>64)await Promise.all(keys.slice(0,keys.length-64).map(k=>cache.delete(k)));}catch{}}).catch(()=>{});},1000);}
  async function group(url,priority=false){if(memory.has(url)){const data=memory.get(url);memory.delete(url);memory.set(url,data);return data;}if(pending.has(url)){if(priority){const i=queue.findIndex(j=>j.key===url);if(i>0)queue.unshift(queue.splice(i,1)[0]);}return pending.get(url);}
   const promise=limited(async()=>{let cache,response;try{cache=await storage?.open('jrm-station-tiles-v1');response=await cache?.match(url);}catch{}
    let data;if(response)try{data=await unpack(await response.arrayBuffer());}catch{try{await cache.delete(url);}catch{}response=null;}
    if(!data){response=await request(url,{cache:'force-cache'});if(!response.ok)throw Error('상세지도 타일 '+response.status);const copy=cache?response.clone():null;data=await unpack(await response.arrayBuffer());if(copy)saveLater(cache,url,copy);}
    memory.set(url,data);if(memory.size>memoryLimit)memory.delete(memory.keys().next().value);return data;
   },priority,url);pending.set(url,promise);try{return await promise;}finally{pending.delete(url);}
  }
  function check(signal){if(signal?.aborted)throw new DOMException('취소','AbortError');}
  async function tile(z,x,y,signal){check(signal);if(![z,x,y].every(Number.isInteger)||z!==14||x<0||y<0||x>=2**z||y>=2**z)return EMPTY.slice(0);const m=await manifest();check(signal);const entry=m.groups[Math.floor(x/4)+'/'+Math.floor(y/4)];if(!entry)return EMPTY.slice(0);const data=await group(new URL(entry.url,base).href,true);check(signal);const span=data.tiles[z+'/'+x+'/'+y];if(!span)return EMPTY.slice(0);if(!Array.isArray(span)||span.length!==2||!span.every(Number.isInteger)||span[0]<0||span[1]<0||span[0]+span[1]>data.payload.length)throw Error('잘못된 타일 범위');return data.payload.slice(span[0],span[0]+span[1]).buffer;}
  async function prefetchBounds(bounds){if(!Array.isArray(bounds)||bounds.length!==4||!bounds.every(Number.isFinite))return;const m=await manifest(),[w,s,e,n]=bounds;if(e<w||e-w>12||n-s>12)return;const a=tileAt(w,n),b=tileAt(e,s),cx=(a.x+b.x)/8,cy=(a.y+b.y)/8,entries=[];for(let x=Math.floor(a.x/4);x<=Math.floor(b.x/4);x++)for(let y=Math.floor(a.y/4);y<=Math.floor(b.y/4);y++){const entry=m.groups[x+'/'+y];if(entry)entries.push({url:new URL(entry.url,base).href,d:(x-cx)**2+(y-cy)**2});}await Promise.all(entries.sort((a,b)=>a.d-b.d).slice(0,6).map(e=>group(e.url)));}
  return {manifest,tile,prefetchBounds,async protocol(params,abort){const url=new URL(params.url),parts=url.pathname.split('/').filter(Boolean).map(Number);if(parts.length!==3||!parts.every(Number.isInteger))throw Error('잘못된 상세지도 주소');return{data:await tile(...parts,abort?.signal)};},async prefetch(lng,lat){const d=.015;await prefetchBounds([lng-d,lat-d,lng+d,lat+d]);}};
 }
 function createWorkerClient({workerURL='station-tiles-worker.js?v=3',baseURL=new URL('data/station-detail/',document.baseURI).href,WorkerClass=globalThis.Worker}={}){
  if(!WorkerClass)return createClient({baseURL});
  const worker=new WorkerClass(workerURL),pending=new Map();let next=0,broken;
  function fail(error){broken=error;for(const p of pending.values())p.finish(error);pending.clear();}
  worker.onmessage=e=>{const p=pending.get(e.data.id);if(p)p.finish(e.data.error?Object.assign(Error(e.data.error.message),{name:e.data.error.name}):null,e.data.result);};
  worker.onerror=()=>{worker.terminate();fail(Error('상세지도 워커를 시작하지 못했습니다.'));};
  function call(method,args=[],signal){if(broken)return Promise.reject(broken);if(signal?.aborted)return Promise.reject(new DOMException('취소','AbortError'));return new Promise((resolve,reject)=>{const id=++next,abort=()=>finish(new DOMException('취소','AbortError')),finish=(error,result)=>{pending.delete(id);signal?.removeEventListener('abort',abort);error?reject(error):resolve(result);};pending.set(id,{finish});signal?.addEventListener('abort',abort,{once:true});try{worker.postMessage({id,method,args,baseURL});}catch(e){finish(e);}});}
  return {manifest:()=>call('manifest'),tile:(z,x,y,signal)=>call('tile',[z,x,y],signal),prefetch:(lng,lat)=>call('prefetch',[lng,lat]),prefetchBounds:b=>call('prefetchBounds',[b]),async protocol(params,abort){const u=new URL(params.url),p=u.pathname.split('/').filter(Boolean).map(Number);if(p.length!==3||!p.every(Number.isInteger))throw Error('잘못된 상세지도 주소');return{data:await call('tile',p,abort?.signal)};},destroy(){worker.terminate();fail(new DOMException('취소','AbortError'));}};
 }
 (typeof window==='undefined'?globalThis:window).JRMStationTiles={createClient,createWorkerClient,tileAt,unpack};
})();
