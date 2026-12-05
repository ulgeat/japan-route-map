'use strict';
importScripts('station-tiles.js?v=182');
let client;
self.onmessage=async({data:{id,method,args,baseURL}})=>{
 try{
  if(!['manifest','tile','prefetch','prefetchBounds'].includes(method))throw Error('잘못된 상세지도 작업');
  client||=self.JRMStationTiles.createClient({baseURL});
  const result=await client[method](...args);
  self.postMessage({id,result},result instanceof ArrayBuffer?[result]:[]);
 }catch(error){self.postMessage({id,error:{name:error.name,message:error.message}});}
};
