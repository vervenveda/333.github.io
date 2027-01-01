import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const html=fs.readFileSync(new URL("../app/Bazaar_Art_Live_index.html",import.meta.url),"utf8");
const script=[...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map(m=>m[1]).find(s=>s.includes("function persist()"));
assert.ok(script);
const boot=script.indexOf("// Expected write failures already have a persistent user-visible warning.");
assert.ok(boot>0);
assert.equal([...script.matchAll(/window\.addEventListener\(["']storage["']/g)].length,1,"Only one workspace storage listener");
assert.equal([...script.matchAll(/function renderHome\(/g)].length,1);
assert.equal([...script.matchAll(/function renderRightRail\(/g)].length,1);
const instrumented=script.slice(0,boot)+`
  const actualHome=renderHome,actualRail=renderRightRail;
  closeModal=updateProfileChip=updateBadges=applySettings=()=>{};
  hydrateAvatars=()=>{};hydrateMedia=()=>{};
  renderView=()=>{renders.view++};renderRightRail=()=>{renders.rail++};
  toast=(message,kind)=>messages.push({message,kind});
  globalThis.fixture={state:()=>state,seedState,normalizeState,currentFeedPosts,liveConnectionState,renderLiveFeedNotice,recordLocalFeedUpdates,pruneFeedNotice,isSample,renderPostCard,renderPersonCard,renderDiscoverTile,renderReel,renderEventCard,actualHome,actualRail,refreshLocalFeedIndicators,shareData,copyText,handleAction,acceptWorkspaceSnapshot};
})();`;
const key="bazaar_live_frontend_v1",now=Date.now();
const members=[
  {id:"artist",name:"Artist",handle:"artist",identitySource:"bazaar-local",followers:[],following:["friend"]},
  {id:"friend",name:"Friend",handle:"friend",followers:["artist"],following:[]},
  {id:"other",name:"Other",handle:"other",followers:[],following:[]},
  {id:"blocked",name:"Blocked",handle:"blocked",followers:[],following:[]},
  {id:"muted",name:"Muted",handle:"muted",followers:[],following:[]},
  {id:"u_founder",name:"Example",handle:"example",verified:true,followers:[],following:[]}
];
const post=(id,authorId="friend",audience="public",fields={})=>({id,authorId,audience,text:id,createdAt:now,tags:["art"],...fields});
const base={currentUserId:"artist",users:members,posts:[post("original")],stories:[],groups:[],events:[],blockedUserIds:["blocked"],mutedUserIds:["muted"],settings:{backendUrl:"https://example.invalid",backendStatus:"online"},activeView:"home",feedFilter:"all"};
function fixture(raw=base){
  const data=new Map([[key,JSON.stringify(raw)]]),messages=[],renders={view:0,rail:0},listeners={},docListeners={},nodes=new Map(),dots=[{className:""}],labels=[{textContent:""}],details=[{textContent:""}],times=[{dataset:{relativeTime:String(now-60000)}}];
  const nav={onLine:true,clipboard:{writeText:async()=>{throw Error("denied")}}};
  const document={visibilityState:"visible",querySelector:sel=>sel==="#activeModalLayer"?null:nodes.get(sel)||null,
    querySelectorAll:sel=>({"[data-local-feed-dot]":dots,"[data-local-feed-label]":labels,"[data-local-feed-detail]":details,"[data-relative-time]":times}[sel]||[]),
    addEventListener:(name,fn)=>(docListeners[name]??=[]).push(fn),
    createElement:()=>({style:{},select(){},remove(){}}),body:{appendChild(){}},execCommand:()=>false};
  nodes.set("#rightRail",{innerHTML:""});nodes.set("#workspaceStorageWarning",{hidden:true});
  const context=vm.createContext({messages,renders,console,URL,navigator:nav,document,window:{addEventListener:(name,fn)=>(listeners[name]??=[]).push(fn),scrollTo(){}},
    matchMedia:()=>({matches:true}),localStorage:{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)},setTimeout(){},setInterval(){},confirm:()=>true});
  vm.runInContext(instrumented,context);
  return {api:context.fixture,nav,messages,renders,nodes,dots,labels,details,times,
    update:value=>{const serialized=JSON.stringify(value);data.set(key,serialized);for(const fn of listeners.storage)fn({key,newValue:serialized})},
    event:name=>{for(const fn of listeners[name]||[])fn({})},
    docEvent:name=>{for(const fn of docListeners[name]||[])fn({})},document};
}
{
  const f=fixture();
  assert.equal(f.api.state().settings.backendStatus,"disconnected");
  f.api.state().settings.backendStatus="online";assert.equal(f.api.liveConnectionState().label,"Local workspace");
  assert.match(f.api.liveConnectionState().detail,/not connected/);
  f.nav.onLine=false;assert.equal(f.api.liveConnectionState().label,"Offline · local workspace");
  f.event("offline");assert.equal(f.labels[0].textContent,"Offline · local workspace");assert.equal(f.dots[0].className,"status-dot offline");
  f.nav.onLine=true;f.event("online");f.docEvent("visibilitychange");
  assert.equal(f.labels[0].textContent,"Local workspace");assert.match(f.times[0].textContent,/m$/);
  assert.equal(f.renders.view,0);assert.equal(f.renders.rail,0,"Connectivity must not rebuild media or rail");
}
{
  const f=fixture();
  const incoming={...base,posts:[post("original"),post("same-timestamp"),post("older", "friend","public",{createdAt:now-100000}),post("restricted","other","private"),post("hidden","friend","public",{hiddenBy:["artist"]}),post("blocked-new","blocked"),post("muted-new","muted"),post("sample","u_founder"),post("reported","friend","public",{reportedBy:["artist"]})],activeView:"reels",feedFilter:"art"};
  f.update(incoming);
  assert.match(f.api.renderLiveFeedNotice(),/2 new local posts from another tab/);
  assert.equal(f.api.state().activeView,"home");assert.equal(f.api.state().feedFilter,"all");
  f.update(incoming);assert.equal(f.api.pruneFeedNotice(),2);
  f.update({...incoming,posts:incoming.posts.filter(p=>p.id!=="older")});assert.equal(f.api.pruneFeedNotice(),1);
  f.api.handleAction("show-new-posts",{});assert.equal(f.api.renderLiveFeedNotice(),"");
  f.update({...incoming,currentUserId:"other"});assert.equal(f.api.pruneFeedNotice(),0,"No notice leak across profiles");
}
{
  const f=fixture({...base,currentUserId:null,feedFilter:"following"});
  assert.equal(f.api.currentFeedPosts().length,0);
}
{
  const f=fixture({...base,feedFilter:"following"});
  f.update({...base,posts:[post("original"),post("from-followed"),post("not-followed","other")]});
  assert.equal(f.api.pruneFeedNotice(),1);
}
{
  const seeded=fixture().api.seedState(),f=fixture(seeded);
  const sample= f.api.state().posts.find(p=>p.id==="p_welcome");
  assert.equal(f.api.isSample("posts",sample),true);
  assert.match(f.api.renderPostCard(sample),/Sample post/);
  assert.doesNotMatch(f.api.renderPostCard(sample),/title="Verified"/);
  assert.match(f.api.renderPersonCard(f.api.state().users[0]),/Sample profile/);
  assert.match(f.api.renderDiscoverTile(sample),/Sample post/);
  assert.match(f.api.renderReel(f.api.state().posts.find(p=>p.id==="p_reel_seed")),/Sample post/);
  assert.match(f.api.renderEventCard(f.api.state().events[0]),/Sample/);
  assert.match(f.api.actualHome(),/Sample content is labeled/);
  f.api.actualRail();
  const rail=f.nodes.get("#rightRail").innerHTML;
  assert.match(rail,/Recent Local Activity/);assert.match(rail,/Topics will appear when local posts are added/);
  assert.doesNotMatch(rail,/shared new work|saved new work locally|Bazaar Night/);
  assert.equal(f.api.state().posts.length,4,"Examples retained");
}
{
  const f=fixture();
  assert.equal(await f.api.shareData({title:"Fixture",text:"text"},"text"),false);
  assert.equal(f.messages.at(-1).kind,"error");
  f.document.execCommand=()=>true;
  assert.equal(await f.api.shareData({title:"Fixture",text:"text"},"text"),true);
  assert.equal(f.messages.at(-1).message,"Share text copied");
  f.nav.share=async()=>{const error=Error("cancelled");error.name="AbortError";throw error};
  assert.equal(await f.api.shareData({title:"Fixture",text:"text"},"text"),false);
}
console.log("BAZAAR_LIVE_FEED_INTEGRITY=PASS");
