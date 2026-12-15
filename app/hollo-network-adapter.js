/* HOLLO public network adapter boundary v0.1.0
   Public client seam only. Private identity, signaling, number authority,
   credentials, and deployment details are intentionally external. */
(()=>{
"use strict";
if(window.HOLLOConnection)return;

function privateAdapter(){
  const a=window.HOLLO_PRIVATE_NETWORK_ADAPTER;
  return a&&typeof a==="object"?a:null;
}
async function invoke(name,...args){
  const a=privateAdapter();
  if(!a||typeof a[name]!=="function")return {ok:false,reason:"adapter-unavailable"};
  try{return await a[name](...args)}
  catch(error){
    window.dispatchEvent(new CustomEvent("hollo:network-state",{detail:{state:"error",message:String(error?.message||error)}}));
    return {ok:false,reason:"adapter-error"};
  }
}
const api=Object.freeze({
  version:"0.1.0",
  installed:()=>Boolean(privateAdapter()),
  available:()=>Boolean(privateAdapter()?.available?.()),
  state:()=>privateAdapter()?.state?.()||Object.freeze({state:"local-only"}),
  connect:()=>invoke("connect"),
  dial:(number,mode="voice")=>invoke("dial",String(number||""),mode==="video"?"video":"voice"),
  answer:(callId)=>invoke("answer",String(callId||"")),
  decline:(callId)=>invoke("decline",String(callId||"")),
  hangup:(callId)=>invoke("hangup",String(callId||""))
});
window.HOLLOConnection=api;
window.dispatchEvent(new CustomEvent("hollo:network-adapter-ready",{detail:{version:api.version}}));
})();