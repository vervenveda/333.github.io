/* HOLLO Sovereign Signaling Client v0.1.0
   Public client adapter only. Production endpoint, credentials, authentication,
   and deployment configuration are intentionally NOT committed here. */
(()=>{
"use strict";
if(window.HOLLOSignaling)return;

const VERSION="0.1.0";
const STORAGE_KEY="hollo_333_direct_connect_v1";
const CONFIG=Object.freeze({
  endpoint:String(window.HOLLO_SIGNALING_CONFIG?.endpoint||"").trim(),
  enabled:Boolean(window.HOLLO_SIGNALING_CONFIG?.enabled),
  token:String(window.HOLLO_SIGNALING_CONFIG?.token||"").trim(),
  reconnectMs:Math.max(1500,Number(window.HOLLO_SIGNALING_CONFIG?.reconnectMs)||4000)
});

let socket=null;
let reconnectTimer=null;
let pendingIncoming=null;
let pendingOutgoing=null;
let registeredNumber="";
let sessionId=(crypto?.randomUUID?.()||("session-"+Date.now()+"-"+Math.random().toString(36).slice(2)));

function profile(){
  try{
    const state=JSON.parse(localStorage.getItem(STORAGE_KEY)||"null");
    const p=state?.profile||{};
    return {
      name:String(p.name||"HOLLO Member").slice(0,80),
      handle:String(p.handle||"").slice(0,40),
      number:String(p.number||"").replace(/\D/g,"").slice(0,15),
      numberKind:String(p.numberKind||"none")
    };
  }catch{
    return {name:"HOLLO Member",handle:"",number:"",numberKind:"none"};
  }
}
function is333(value){
  const n=String(value||"").replace(/\D/g,"");
  return n.length===10&&n.startsWith("333");
}
function fmt(value){
  const n=String(value||"").replace(/\D/g,"");
  if(is333(n))return n.slice(0,3)+"-"+n.slice(3,6)+"-"+n.slice(6);
  return n||"Unknown";
}
function canUse(){
  return CONFIG.enabled&&/^wss:\/\//i.test(CONFIG.endpoint)&&is333(profile().number)&&Boolean(window.HOLLOLiveCallPilot);
}
function connected(){
  return Boolean(socket&&socket.readyState===WebSocket.OPEN&&registeredNumber===profile().number);
}
function emit(name,detail){
  window.dispatchEvent(new CustomEvent(name,{detail}));
}
function send(message){
  if(!socket||socket.readyState!==WebSocket.OPEN)return false;
  socket.send(JSON.stringify({...message,protocol:"hollo-signal-v1",sessionId}));
  return true;
}
function register(){
  const p=profile();
  if(!is333(p.number))return;
  send({type:"register",identity:p,token:CONFIG.token});
}
function scheduleReconnect(){
  clearTimeout(reconnectTimer);
  if(!canUse())return;
  reconnectTimer=setTimeout(connect,CONFIG.reconnectMs);
}
function connect(){
  if(!canUse())return false;
  if(socket&&[WebSocket.OPEN,WebSocket.CONNECTING].includes(socket.readyState))return true;
  try{
    socket=new WebSocket(CONFIG.endpoint);
  }catch{
    scheduleReconnect();
    return false;
  }
  socket.addEventListener("open",()=>{
    registeredNumber="";
    register();
    emit("hollo:signaling-state",{state:"connected-unregistered"});
  });
  socket.addEventListener("message",event=>{
    let msg;
    try{msg=JSON.parse(event.data)}catch{return}
    if(msg?.protocol&&msg.protocol!=="hollo-signal-v1")return;
    handleMessage(msg);
  });
  socket.addEventListener("close",()=>{
    registeredNumber="";
    emit("hollo:signaling-state",{state:"offline"});
    scheduleReconnect();
  });
  socket.addEventListener("error",()=>emit("hollo:signaling-state",{state:"error"}));
  return true;
}
function ensureIncomingUi(){
  if(document.getElementById("holloNetworkIncomingCall"))return;
  const layer=document.createElement("div");
  layer.id="holloNetworkIncomingCall";
  layer.className="modal-layer hidden";
  layer.setAttribute("aria-hidden","true");
  layer.setAttribute("role","dialog");
  layer.setAttribute("aria-modal","true");
  layer.setAttribute("aria-labelledby","holloNetworkIncomingTitle");
  layer.innerHTML=`
    <div class="modal">
      <div class="modal-head">
        <h2 id="holloNetworkIncomingTitle">Incoming HOLLO Call</h2>
      </div>
      <div class="modal-body">
        <div style="display:flex;gap:12px;align-items:center">
          <div class="avatar" id="holloNetworkIncomingAvatar">H</div>
          <div>
            <strong id="holloNetworkIncomingName" style="font-size:20px">HOLLO Member</strong>
            <div id="holloNetworkIncomingMeta" style="margin-top:4px;color:var(--muted)">333 Network</div>
          </div>
        </div>
        <p class="privacy-note" style="margin-top:12px">Accepting starts your microphone and camera through the existing HOLLO WebRTC pilot. Media attempts to travel peer-to-peer; restrictive networks may require a future 333 relay.</p>
      </div>
      <div class="modal-actions">
        <button class="danger-btn" id="holloNetworkDecline" type="button">Decline</button>
        <button class="primary-btn" id="holloNetworkAccept" type="button">Accept</button>
      </div>
    </div>`;
  document.body.append(layer);
  document.getElementById("holloNetworkDecline").addEventListener("click",declineIncoming);
  document.getElementById("holloNetworkAccept").addEventListener("click",acceptIncoming);
}
function openIncoming(msg){
  ensureIncomingUi();
  pendingIncoming=msg;
  const identity=msg.fromIdentity||{};
  const name=String(identity.name||identity.handle||fmt(msg.from)||"HOLLO Member");
  const avatar=document.getElementById("holloNetworkIncomingAvatar");
  const nameEl=document.getElementById("holloNetworkIncomingName");
  const meta=document.getElementById("holloNetworkIncomingMeta");
  const layer=document.getElementById("holloNetworkIncomingCall");
  if(avatar){
    const parts=name.replace(/^@/,"").trim().split(/\s+/);
    avatar.textContent=(parts.slice(0,2).map(x=>x[0]).join("")||"H").toUpperCase();
  }
  if(nameEl)nameEl.textContent=name;
  if(meta)meta.textContent=[fmt(msg.from),identity.handle].filter(Boolean).join(" · ");
  layer?.classList.remove("hidden");
  layer?.setAttribute("aria-hidden","false");
  emit("hollo:incoming-call",{from:msg.from,identity});
}
function closeIncoming(){
  const layer=document.getElementById("holloNetworkIncomingCall");
  layer?.classList.add("hidden");
  layer?.setAttribute("aria-hidden","true");
}
async function acceptIncoming(){
  const msg=pendingIncoming;
  if(!msg)return;
  closeIncoming();
  try{
    const answerCode=await window.HOLLOLiveCallPilot.acceptOfferCode(msg.code);
    send({type:"call.answer",callId:msg.callId,to:msg.from,from:profile().number,code:answerCode,fromIdentity:profile()});
    emit("hollo:call-state",{state:"answer-sent",callId:msg.callId,peer:msg.from});
  }catch(err){
    send({type:"call.error",callId:msg.callId,to:msg.from,from:profile().number,reason:"answer-failed"});
    emit("hollo:call-state",{state:"error",message:err?.message||"Could not answer HOLLO call."});
  }finally{
    pendingIncoming=null;
  }
}
function declineIncoming(){
  const msg=pendingIncoming;
  if(msg)send({type:"call.decline",callId:msg.callId,to:msg.from,from:profile().number});
  pendingIncoming=null;
  closeIncoming();
  emit("hollo:call-state",{state:"declined"});
}
async function dial(number){
  const target=String(number||"").replace(/\D/g,"");
  const own=profile().number;
  if(!is333(target))return {ok:false,reason:"not-333"};
  if(target===own)return {ok:false,reason:"self"};
  if(!connected())return {ok:false,reason:"offline"};
  const callId=crypto?.randomUUID?.()||("call-"+Date.now()+"-"+Math.random().toString(36).slice(2));
  try{
    const code=await window.HOLLOLiveCallPilot.createOfferCode();
    pendingOutgoing={callId,target,createdAt:Date.now()};
    send({type:"call.offer",callId,to:target,from:own,code,fromIdentity:profile()});
    emit("hollo:call-state",{state:"ringing",callId,peer:target});
    return {ok:true,callId};
  }catch(err){
    emit("hollo:call-state",{state:"error",message:err?.message||"Could not create HOLLO call."});
    return {ok:false,reason:"offer-failed"};
  }
}
async function handleMessage(msg){
  switch(msg?.type){
    case "registered":
      if(msg.number===profile().number){
        registeredNumber=msg.number;
        emit("hollo:signaling-state",{state:"ready",number:registeredNumber});
      }
      break;
    case "register.rejected":
      registeredNumber="";
      emit("hollo:signaling-state",{state:"registration-rejected",reason:msg.reason||"rejected"});
      break;
    case "call.offer":
      if(msg.to===profile().number&&msg.code&&msg.callId)openIncoming(msg);
      break;
    case "call.answer":
      if(pendingOutgoing&&msg.callId===pendingOutgoing.callId&&msg.code){
        try{
          await window.HOLLOLiveCallPilot.applyAnswerCode(msg.code);
          emit("hollo:call-state",{state:"connecting",callId:msg.callId,peer:msg.from});
        }catch(err){
          emit("hollo:call-state",{state:"error",message:err?.message||"Could not apply HOLLO answer."});
        }
      }
      break;
    case "call.decline":
      if(pendingOutgoing&&msg.callId===pendingOutgoing.callId){
        window.HOLLOLiveCallPilot.end();
        pendingOutgoing=null;
        emit("hollo:call-state",{state:"declined",peer:msg.from});
      }
      break;
    case "call.end":
      window.HOLLOLiveCallPilot.end();
      pendingOutgoing=null;
      pendingIncoming=null;
      closeIncoming();
      emit("hollo:call-state",{state:"ended",peer:msg.from});
      break;
    case "call.unreachable":
      if(pendingOutgoing&&msg.callId===pendingOutgoing.callId){
        window.HOLLOLiveCallPilot.end();
        pendingOutgoing=null;
        emit("hollo:call-state",{state:"unreachable",peer:msg.to});
      }
      break;
  }
}
function hangup(){
  const p=profile();
  const current=pendingOutgoing||pendingIncoming;
  if(current){
    const peer=current.target||current.from;
    if(peer)send({type:"call.end",callId:current.callId,to:peer,from:p.number});
  }
  pendingOutgoing=null;
  pendingIncoming=null;
  closeIncoming();
  window.HOLLOLiveCallPilot?.end();
}
function init(){
  ensureIncomingUi();
  if(canUse())connect();
  window.addEventListener("storage",event=>{
    if(event.key===STORAGE_KEY&&canUse()){
      registeredNumber="";
      if(socket?.readyState===WebSocket.OPEN)register();
      else connect();
    }
  });
  window.addEventListener("pagehide",()=>{clearTimeout(reconnectTimer);try{socket?.close(1000,"pagehide")}catch{}});
}

window.HOLLOSignaling=Object.freeze({
  version:VERSION,
  configured:()=>canUse(),
  available:()=>connected(),
  connect,
  dial,
  hangup,
  state:()=>({configured:canUse(),connected:connected(),number:registeredNumber})
});
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});else init();
})();