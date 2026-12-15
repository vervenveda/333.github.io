/* HOLLO Live Call Code Pilot v0.1.0
   Manual WebRTC offer/answer bridge for proving real peer media before
   authenticated HOLLO signaling and TURN infrastructure are commissioned. */
(()=>{
"use strict";
if(window.HOLLOLiveCallPilot)return;

const VERSION="0.1.0";
const STORAGE_KEY="hollo_333_direct_connect_v1";
const STYLE_ID="holloLiveCallPilotStyles";
const MODAL_ID="holloLiveCallPilotModal";
const STUN_URL="stun:stun.cloudflare.com:3478";

let pc=null;
let localStream=null;
let remoteStream=null;
let lastRemoteIdentity=null;

const $=(s,r=document)=>r.querySelector(s);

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
function formatNumber(value){
  const n=String(value||"").replace(/\D/g,"");
  if(n.length===10&&n.startsWith("333"))return n.slice(0,3)+"-"+n.slice(3,6)+"-"+n.slice(6);
  return n||"Unnumbered";
}
function encodePayload(value){
  const bytes=new TextEncoder().encode(JSON.stringify(value));
  let binary="";
  bytes.forEach(b=>binary+=String.fromCharCode(b));
  return btoa(binary).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
}
function decodePayload(text){
  const raw=String(text||"").trim().replace(/-/g,"+").replace(/_/g,"/");
  const padded=raw+"=".repeat((4-raw.length%4)%4);
  const binary=atob(padded);
  const bytes=Uint8Array.from(binary,ch=>ch.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}
function installStyle(){
  if(document.getElementById(STYLE_ID))return;
  const s=document.createElement("style");
  s.id=STYLE_ID;
  s.textContent=`
#holloPilotRemoteVideo{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;background:#090b16}
#holloPilotRemoteVideo.hidden{display:none}
#holloLiveCallPilotModal textarea{min-height:180px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;line-height:1.45}
#holloLiveCallPilotModal .pilot-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}
#holloLiveCallPilotModal .pilot-grid button{min-height:44px}
#holloLiveCallPilotModal .pilot-note{margin:10px 0;padding:10px;border-left:4px solid var(--gold,#c6a15b);background:#fff5d8;color:#654d20;font-size:14px;line-height:1.5;text-align:left}
#holloLiveCallPilotModal .pilot-status{margin:10px 0 0;padding:10px;border:1px solid var(--line,rgba(72,61,48,.2));border-radius:7px;background:#fffdf8;font-size:14px;line-height:1.5}
@media(max-width:620px){#holloLiveCallPilotModal .pilot-grid{grid-template-columns:1fr}}
`;
  document.head.append(s);
}
function ensureRemoteVideo(){
  const stage=$(".call-stage");
  if(!stage||document.getElementById("holloPilotRemoteVideo"))return;
  const video=document.createElement("video");
  video.id="holloPilotRemoteVideo";
  video.className="hidden";
  video.autoplay=true;
  video.playsInline=true;
  video.setAttribute("aria-label","Remote HOLLO participant");
  stage.insertBefore(video,stage.firstChild);
}
function setStatus(message){
  const el=$("#holloPilotStatus");
  if(el)el.textContent=message;
  const call=$("#callStatus");
  if(call){
    call.innerHTML="";
    const strong=document.createElement("strong");
    strong.textContent="HOLLO Live Call Pilot";
    call.append(strong,document.createTextNode(" "+message));
  }
}
function setRemoteIdentity(identity){
  lastRemoteIdentity=identity||null;
  if(!identity)return;
  const name=$("#remoteName"),status=$("#remoteStatus"),avatar=$("#remoteAvatar");
  if(name)name.textContent=identity.name||identity.handle||formatNumber(identity.number);
  if(status)status.textContent=[formatNumber(identity.number),identity.handle].filter(Boolean).join(" · ")||"HOLLO peer";
  if(avatar){
    const parts=String(identity.name||identity.handle||"H").replace(/^@/,"").trim().split(/\s+/);
    avatar.textContent=(parts.slice(0,2).map(x=>x[0]).join("")||"H").toUpperCase();
  }
}
async function capture(){
  if(localStream)return localStream;
  if(!navigator.mediaDevices?.getUserMedia)throw new Error("Camera/microphone access is unavailable in this browser.");
  localStream=await navigator.mediaDevices.getUserMedia({audio:true,video:true});
  const preview=$("#localVideo");
  if(preview){
    preview.srcObject=localStream;
    preview.classList.remove("hidden");
    await preview.play().catch(()=>{});
  }
  return localStream;
}
function waitIce(connection,timeoutMs=8000){
  if(connection.iceGatheringState==="complete")return Promise.resolve();
  return new Promise(resolve=>{
    let done=false;
    const finish=()=>{if(done)return;done=true;clearTimeout(timer);connection.removeEventListener("icegatheringstatechange",check);resolve();};
    const check=()=>{if(connection.iceGatheringState==="complete")finish();};
    const timer=setTimeout(finish,timeoutMs);
    connection.addEventListener("icegatheringstatechange",check);
  });
}
function cleanupPeer(){
  try{pc?.getSenders?.().forEach(sender=>sender.track&&sender.track.stop())}catch{}
  try{pc?.close()}catch{}
  pc=null;
  if(localStream){localStream.getTracks().forEach(t=>t.stop());localStream=null;}
  remoteStream=null;
  const rv=$("#holloPilotRemoteVideo");
  if(rv){rv.srcObject=null;rv.classList.add("hidden");}
  const lv=$("#localVideo");
  if(lv){lv.srcObject=null;lv.classList.add("hidden");}
  const badge=$("#stageBadge");if(badge)badge.textContent="Idle";
}
async function makePeer(){
  cleanupPeer();
  await capture();
  remoteStream=new MediaStream();
  pc=new RTCPeerConnection({iceServers:[{urls:STUN_URL}]});
  localStream.getTracks().forEach(track=>pc.addTrack(track,localStream));
  pc.ontrack=event=>{
    event.streams[0]?.getTracks().forEach(track=>{
      if(!remoteStream.getTracks().some(t=>t.id===track.id))remoteStream.addTrack(track);
    });
    const rv=$("#holloPilotRemoteVideo");
    if(rv){
      rv.srcObject=remoteStream;
      rv.classList.remove("hidden");
      rv.play().catch(()=>{});
    }
    const placeholder=$(".remote-placeholder");if(placeholder)placeholder.style.opacity="0";
  };
  pc.onconnectionstatechange=()=>{
    const state=pc?.connectionState||"closed";
    const badge=$("#stageBadge");if(badge)badge.textContent="Peer "+state;
    if(state==="connected")setStatus("Live peer connection established. Audio/video are flowing directly between browsers.");
    else if(["failed","disconnected"].includes(state))setStatus("Peer connection "+state+". Try fresh call codes or another network.");
    else if(state==="closed")setStatus("Live peer connection ended.");
  };
  pc.oniceconnectionstatechange=()=>{
    if(pc?.iceConnectionState==="failed")setStatus("ICE negotiation failed. This pilot has STUN but no TURN relay yet.");
  };
  return pc;
}
function payloadDescription(desc,type){
  const p=profile();
  return {
    schema:"hollo-live-call-code",
    version:1,
    type,
    from:{name:p.name,handle:p.handle,number:p.number,numberKind:p.numberKind},
    createdAt:new Date().toISOString(),
    description:{type:desc.type,sdp:desc.sdp}
  };
}
async function createOffer(){
  if(!profile().number)throw new Error("Complete HOLLO enrollment and choose a member number before creating a live call code.");
  const connection=await makePeer();
  const offer=await connection.createOffer({offerToReceiveAudio:true,offerToReceiveVideo:true});
  await connection.setLocalDescription(offer);
  await waitIce(connection);
  const code=encodePayload(payloadDescription(connection.localDescription,"offer"));
  $("#holloPilotCode").value=code;
  setStatus("Offer code ready. Send it privately to the other HOLLO user, then paste their answer code back here.");
}
async function acceptOffer(){
  const incoming=decodePayload($("#holloPilotCode").value);
  if(incoming?.schema!=="hollo-live-call-code"||incoming?.type!=="offer"||!incoming?.description?.sdp)throw new Error("That is not a valid HOLLO offer code.");
  setRemoteIdentity(incoming.from);
  const connection=await makePeer();
  await connection.setRemoteDescription(incoming.description);
  const answer=await connection.createAnswer();
  await connection.setLocalDescription(answer);
  await waitIce(connection);
  $("#holloPilotCode").value=encodePayload(payloadDescription(connection.localDescription,"answer"));
  setStatus("Answer code ready. Send this code back to the caller. Keep this page open while they apply it.");
}
async function applyAnswer(){
  if(!pc)throw new Error("Create an offer on this device before applying an answer.");
  const incoming=decodePayload($("#holloPilotCode").value);
  if(incoming?.schema!=="hollo-live-call-code"||incoming?.type!=="answer"||!incoming?.description?.sdp)throw new Error("That is not a valid HOLLO answer code.");
  setRemoteIdentity(incoming.from);
  await pc.setRemoteDescription(incoming.description);
  setStatus("Answer applied. HOLLO is negotiating the direct peer connection.");
}
async function copyCode(){
  const code=$("#holloPilotCode").value.trim();
  if(!code)throw new Error("Create or paste a call code first.");
  await navigator.clipboard.writeText(code);
  setStatus("Call code copied. Share it only with the intended HOLLO participant.");
}
function openModal(){
  const modal=$("#"+MODAL_ID);
  if(!modal)return;
  modal.classList.remove("hidden");
  modal.setAttribute("aria-hidden","false");
  $("#holloPilotCode")?.focus();
}
function closeModal(){
  const modal=$("#"+MODAL_ID);
  if(!modal)return;
  modal.classList.add("hidden");
  modal.setAttribute("aria-hidden","true");
}
function installUi(){
  installStyle();
  ensureRemoteVideo();
  const tools=$(".invite-tools");
  if(tools&&!$("#holloLiveCallPilotBtn")){
    const b=document.createElement("button");
    b.className="primary-btn";
    b.id="holloLiveCallPilotBtn";
    b.type="button";
    b.textContent="Live Call Code";
    tools.prepend(b);
    b.addEventListener("click",openModal);
  }
  if(!$("#"+MODAL_ID)){
    const layer=document.createElement("div");
    layer.id=MODAL_ID;
    layer.className="modal-layer hidden";
    layer.setAttribute("aria-hidden","true");
    layer.setAttribute("role","dialog");
    layer.setAttribute("aria-modal","true");
    layer.setAttribute("aria-labelledby","holloPilotTitle");
    layer.innerHTML=`
      <div class="modal">
        <div class="modal-head">
          <h2 id="holloPilotTitle">HOLLO Live Call Code</h2>
          <button class="icon-btn" id="holloPilotClose" type="button" aria-label="Close live call pilot">×</button>
        </div>
        <div class="modal-body">
          <p class="pilot-note">Pilot connection: call codes contain temporary WebRTC connection data and your visible HOLLO identity. Share a code only with the person you intend to call. This pilot uses Cloudflare public STUN for address discovery and has no TURN relay or server-side signaling.</p>
          <label for="holloPilotCode">Call code</label>
          <textarea id="holloPilotCode" autocomplete="off" spellcheck="false" placeholder="Create an offer here, or paste a HOLLO offer/answer code."></textarea>
          <div class="pilot-grid">
            <button class="primary-btn" id="holloPilotCreate" type="button">1 · Create Offer</button>
            <button class="small-btn" id="holloPilotAccept" type="button">2 · Accept Offer</button>
            <button class="small-btn" id="holloPilotApply" type="button">3 · Apply Answer</button>
            <button class="quiet-btn" id="holloPilotCopy" type="button">Copy Code</button>
          </div>
          <div class="pilot-status" id="holloPilotStatus" role="status" aria-live="polite">Ready. Caller creates an offer; recipient pastes it and creates an answer; caller pastes the answer and applies it.</div>
        </div>
        <div class="modal-actions">
          <button class="danger-btn" id="holloPilotEnd" type="button">End Live Call</button>
          <button class="quiet-btn" id="holloPilotDone" type="button">Close</button>
        </div>
      </div>`;
    document.body.append(layer);
    $("#holloPilotClose").addEventListener("click",closeModal);
    $("#holloPilotDone").addEventListener("click",closeModal);
    $("#holloPilotEnd").addEventListener("click",()=>{cleanupPeer();setStatus("Live call ended.");});
    $("#holloPilotCreate").addEventListener("click",()=>createOffer().catch(e=>setStatus(e.message)));
    $("#holloPilotAccept").addEventListener("click",()=>acceptOffer().catch(e=>setStatus(e.message)));
    $("#holloPilotApply").addEventListener("click",()=>applyAnswer().catch(e=>setStatus(e.message)));
    $("#holloPilotCopy").addEventListener("click",()=>copyCode().catch(e=>setStatus(e.message)));
    layer.addEventListener("mousedown",e=>{if(e.target===layer)closeModal();});
  }
}
function init(){
  if(!window.RTCPeerConnection){
    return;
  }
  installUi();
  window.addEventListener("pagehide",cleanupPeer);
}
async function createOfferCode(){ await createOffer(); return $("#holloPilotCode")?.value.trim()||""; }
async function acceptOfferCode(code){ const area=$("#holloPilotCode"); if(!area)throw new Error("HOLLO live-call UI is unavailable."); area.value=String(code||"").trim(); await acceptOffer(); return area.value.trim(); }
async function applyAnswerCode(code){ const area=$("#holloPilotCode"); if(!area)throw new Error("HOLLO live-call UI is unavailable."); area.value=String(code||"").trim(); await applyAnswer(); return true; }
function openWithCode(code){ const area=$("#holloPilotCode"); if(area)area.value=String(code||"").trim(); openModal(); }

window.HOLLOLiveCallPilot=Object.freeze({
  version:VERSION,
  open:openModal,
  openWithCode,
  end:cleanupPeer,
  createOfferCode,
  acceptOfferCode,
  applyAnswerCode
});
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});else init();
})();