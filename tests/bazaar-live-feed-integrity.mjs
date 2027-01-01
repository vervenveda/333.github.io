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
  const actualHome=renderHome,actualRail=renderRightRail,actualView=renderView;
  closeModal=updateProfileChip=updateBadges=applySettings=()=>{};
  hydrateAvatars=()=>{};hydrateMedia=()=>{};
  renderView=()=>{renders.view++};renderRightRail=()=>{renders.rail++};
  toast=(message,kind)=>messages.push({message,kind});
  globalThis.fixture={state:()=>state,seedState,normalizeState,currentFeedPosts,liveConnectionState,renderLiveFeedNotice,recordLocalFeedUpdates,pruneFeedNotice,isSample,renderPostCard,renderPersonCard,renderDiscoverTile,renderReel,renderReels,currentReels,changeReel,changeReelFilter,renderEventCard,actualHome,actualRail,actualView,pauseReelPlayback,refreshLocalFeedIndicators,shareData,copyText,handleAction,acceptWorkspaceSnapshot};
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
  let pauseCount=0;const reelVideos=[];
  const nav={onLine:true,clipboard:{writeText:async()=>{throw Error("denied")}}};
  const document={visibilityState:"visible",querySelector:sel=>sel==="#activeModalLayer"?null:nodes.get(sel)||null,
    querySelectorAll:sel=>({".baz-reel-view video":reelVideos,"[data-local-feed-dot]":dots,"[data-local-feed-label]":labels,"[data-local-feed-detail]":details,"[data-relative-time]":times}[sel]||[]),
    addEventListener:(name,fn)=>(docListeners[name]??=[]).push(fn),
    createElement:()=>({style:{},select(){},remove(){}}),body:{appendChild(){}},execCommand:()=>false};
  nodes.set("#viewRoot",{innerHTML:""});nodes.set("#rightRail",{innerHTML:""});nodes.set("#workspaceStorageWarning",{hidden:true});
  const context=vm.createContext({messages,renders,console,URL,navigator:nav,document,window:{addEventListener:(name,fn)=>(listeners[name]??=[]).push(fn),scrollTo(){}},
    matchMedia:()=>({matches:true}),localStorage:{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)},setTimeout(){},setInterval(){},confirm:()=>true});
  vm.runInContext(instrumented,context);
  return {api:context.fixture,nav,messages,renders,nodes,dots,labels,details,times,
    addReelVideo:()=>reelVideos.push({pause(){pauseCount++}}),pauseCount:()=>pauseCount,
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
{
  const data={...base,posts:[
    post("old-reel","friend","public",{type:"reel",createdAt:now-100}),
    post("new-reel","other","public",{type:"reel",createdAt:now}),
    post("private-reel","other","private",{type:"reel"}),
    post("blocked-reel","blocked","public",{type:"reel"}),
    post("muted-reel","muted","public",{type:"reel"}),
    post("hidden-reel","friend","public",{type:"reel",hiddenBy:["artist"]}),
    post("ordinary-text","friend","public"),
  ]};
  const f=fixture(data),api=f.api;
  assert.deepEqual(Array.from(api.currentReels(),p=>p.id),["new-reel","old-reel"]);
  let html=api.renderReels();
  assert.match(html,/Reel 1 of 2/);assert.match(html,/data-post-id="new-reel"/);
  assert.doesNotMatch(html,/data-post-id="old-reel"|private-reel|blocked-reel|muted-reel|hidden-reel/);
  assert.match(html,/Reel options/);assert.match(html,/Public in this workspace/);
  api.changeReel(1);html=api.renderReels();assert.match(html,/Reel 2 of 2/);
  assert.match(html,/data-post-id="old-reel"/);assert.doesNotMatch(html,/data-post-id="new-reel"/);
  api.changeReel(1);assert.match(api.renderReels(),/Reel 2 of 2/);
  api.changeReel(-1);assert.match(api.renderReels(),/Reel 1 of 2/);
  api.changeReelFilter("following");assert.match(api.renderReels(),/Reel 1 of 1/);
  assert.match(api.renderReels(),/data-post-id="old-reel"/);
  f.update({...data,currentUserId:null});html=api.renderReels();
  assert.match(html,/Reel 1 of 3/); // public hidden reel is visible to a guest, not the previous viewer
  assert.match(html,/data-filter="following" disabled/);
  api.changeReelFilter("following");assert.match(api.renderReels(),/Reel 1 of 3/);
}
{
  // Exercise the real render function, not the fixture's stub; starting with
  // no videos must not throw on initial load, and multiple videos must pause.
  const f=fixture();
  assert.doesNotThrow(()=>f.api.actualView());
  assert.match(f.nodes.get("#viewRoot").innerHTML,/Local workspace/);
  f.addReelVideo();f.addReelVideo();
  f.api.state().activeView="reels";
  assert.doesNotThrow(()=>f.api.actualView());
  assert.equal(f.pauseCount(),2);
  assert.match(f.nodes.get("#viewRoot").innerHTML,/BAZ Reels/);
  f.document.visibilityState="hidden";
  f.docEvent("visibilitychange");
  assert.equal(f.pauseCount(),4);
}
console.log("BAZAAR_LIVE_FEED_INTEGRITY=PASS");
