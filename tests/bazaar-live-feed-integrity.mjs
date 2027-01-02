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
  const actualHome=renderHome,actualRail=renderRightRail,actualView=renderView,actualHydrateMedia=hydrateMedia,actualHydrateAvatars=hydrateAvatars;
  closeModal=()=>{closed.count++;resetMediaDraft()};updateProfileChip=updateBadges=applySettings=()=>{};
  modal=(...args)=>modals.push(args);
  hydrateAvatars=()=>{};hydrateMedia=()=>{};
  renderView=()=>{renders.view++};renderRightRail=()=>{renders.rail++};
  toast=(message,kind)=>messages.push({message,kind});
  globalThis.fixture={state:()=>state,seedState,normalizeState,currentFeedPosts,liveConnectionState,renderLiveFeedNotice,recordLocalFeedUpdates,pruneFeedNotice,isSample,renderPostCard,renderPersonCard,renderDiscoverTile,renderReel,renderProfile,renderPublicChannel,channelPosts,renderReels,currentReels,changeReel,changeReelFilter,renderEventCard,actualHome,actualRail,actualView,actualHydrateMedia,actualHydrateAvatars,canViewPostMedia,canViewStoryMedia,canDownloadPostMedia,canViewMediaInNode,openMedia,downloadOwnMedia,mediaDownloadName,MediaDB,resetMediaDraft,pauseReelPlayback,refreshLocalFeedIndicators,shareData,copyText,handleAction,acceptWorkspaceSnapshot};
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
  let pauseCount=0;const reelVideos=[],modals=[],downloads=[],closed={count:0};
  const nav={onLine:true,clipboard:{writeText:async()=>{throw Error("denied")}}};
  const document={visibilityState:"visible",querySelector:sel=>nodes.get(sel)||null,
    querySelectorAll:sel=>({".baz-reel-view video":reelVideos,"[data-local-feed-dot]":dots,"[data-local-feed-label]":labels,"[data-local-feed-detail]":details,"[data-relative-time]":times}[sel]||[]),
    addEventListener:(name,fn)=>(docListeners[name]??=[]).push(fn),
    createElement:tag=>({style:{},select(){},remove(){},click(){if(tag==="a")downloads.push({href:this.href,name:this.download})}}),body:{appendChild(){}},execCommand:()=>false};
  nodes.set("#viewRoot",{innerHTML:""});nodes.set("#rightRail",{innerHTML:""});nodes.set("#workspaceStorageWarning",{hidden:true});
  const context=vm.createContext({messages,renders,modals,closed,console,URL,navigator:nav,document,window:{addEventListener:(name,fn)=>(listeners[name]??=[]).push(fn),scrollTo(){}},
    matchMedia:()=>({matches:true}),localStorage:{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)},setTimeout(){},setInterval(){},confirm:()=>true});
  vm.runInContext(instrumented,context);
  return {api:context.fixture,nav,messages,renders,nodes,dots,labels,details,times,modals,downloads,closed,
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
{
  const people=members.map(user=>({...user,
    ...(user.id==="friend"?{privateProfile:true,bio:"Approved creator biography",website:"https://example.invalid/creator",number333:"fixture-number"}:{}),
    ...(user.id==="other"?{privateProfile:true,bio:"Never expose this biography",website:"https://example.invalid/restricted",number333:"restricted-number"}:{})
  }));
  const posts=[
    post("artist-private","artist","private"),
    post("artist-reel","artist","public",{type:"reel"}),
    post("artist-video","artist","public",{media:[{id:"clip",type:"video/mp4"}]}),
    post("artist-photo","artist","public",{media:[{id:"photo",type:"image/png"}]}),
    post("friend-followers","friend","followers",{savedBy:["artist"]}),
    post("friend-private","friend","private",{savedBy:["artist"]}),
    post("friend-hidden","friend","public",{hiddenBy:["artist"]}),
    post("friend-group","friend","group",{groupId:"unknown"}),
    post("other-public","other","public"),
    post("blocked-saved","blocked","public",{savedBy:["artist"]}),
    ...Array.from({length:14},(_,i)=>post("friend-item-"+i,"friend","public",{createdAt:now-i-1000}))
  ];
  const f=fixture({...base,users:people,posts,profileTab:"media"}),api=f.api;
  const artist=api.state().users.find(u=>u.id==="artist");
  const friend=api.state().users.find(u=>u.id==="friend");
  const other=api.state().users.find(u=>u.id==="other");
  const ids=(user,tab,owner)=>Array.from(api.channelPosts(user,tab,owner),p=>p.id);
  assert.deepEqual(ids(artist,"reels",true),["artist-reel","artist-video"]);
  assert.deepEqual(ids(artist,"media",true),["artist-video","artist-photo"]);
  assert.deepEqual(ids(artist,"saved",true),["friend-followers"]);
  assert.deepEqual(ids(artist,"saved",false),[]);
  assert.deepEqual(ids(friend,"saved",true),[]);
  assert.deepEqual(ids(other,"posts",false),[]);
  assert.deepEqual(ids(friend,"posts",false).slice(0,1),["friend-followers"]);
  let html=api.renderProfile();
  api.state().activeView="profile";
  assert.doesNotThrow(()=>api.actualView());
  assert.match(f.nodes.get("#viewRoot").innerHTML,/Your creator channel/);
  assert.match(html,/Your creator channel/);assert.match(html,/data-tab="media"/);
  assert.match(html,/data-post-id="artist-video"/);assert.doesNotMatch(html,/data-post-id="artist-private"/);
  api.handleAction("profile-tab",{dataset:{tab:"saved"}});html=api.renderProfile();
  assert.match(html,/only in your local collection/);assert.match(html,/data-post-id="friend-followers"/);
  assert.doesNotMatch(html,/friend-private|blocked-saved/);
  html=api.renderPublicChannel(friend);
  assert.match(html,/Approved creator biography/);assert.match(html,/Show more/);assert.match(html,/12 of 15 posts/);
  assert.doesNotMatch(html,/data-tab="saved"|friend-private|friend-hidden|friend-group/);
  html=api.renderPublicChannel(friend,"posts",24);
  assert.match(html,/15 of 15 posts/);assert.doesNotMatch(html,/Show more/);
  assert.match(html,/data-post-id="friend-item-13"/);
  html=api.renderPublicChannel(other);
  assert.match(html,/This profile is private/);assert.doesNotMatch(html,/Never expose|restricted-number|example.invalid\/restricted|other-public|Channel content/);
  assert.equal(api.renderPublicChannel(api.state().users.find(u=>u.id==="blocked")),"");
  html=api.renderPublicChannel(friend,"saved");
  assert.doesNotMatch(html,/data-tab="saved"|only in your local collection/);
  f.update({...base,users:people,posts,currentUserId:null});
  html=api.renderPublicChannel(api.state().users.find(u=>u.id==="friend"));
  assert.match(html,/This profile is private/);assert.doesNotMatch(html,/Approved creator|friend-item|fixture-number/);
}
{
  const people=members.map(user=>({...user,...(user.id==="other"?{privateProfile:true,avatarMediaId:"private-avatar"}:{})}));
  const attachment=id=>({id,type:"image/png"});
  const data={...base,users:people,groups:[{id:"joined",memberIds:["artist","friend"]}],posts:[
    post("own","artist","private",{media:[attachment("own-media")]}),
    post("public","friend","public",{media:[attachment("shared")]}),
    post("private","other","private",{media:[attachment("shared"),attachment("restricted")]}),
    post("following","friend","followers",{media:[attachment("follower-media")]}),
    post("group","friend","group",{groupId:"joined",media:[attachment("group-media")]}),
    post("hidden","friend","public",{hiddenBy:["artist"],media:[attachment("hidden-media")]}),
    post("blocked","blocked","public",{media:[attachment("blocked-media")]}),
  ],stories:[
    {id:"active",userId:"friend",expiresAt:now+100000,items:[{mediaId:"story-media"}]},
    {id:"private-story",userId:"other",expiresAt:now+100000,items:[{mediaId:"private-story-media"}]},
    {id:"expired",userId:"friend",expiresAt:now-1000,items:[{mediaId:"expired-media"}]}
  ]};
  const f=fixture(data),api=f.api,media={id:"own-media",type:"image/heic",name:"portrait.heic",dataUrl:"data:image/jpeg;base64,AA=="};
  assert.equal(api.canViewPostMedia("own","own-media"),true);
  assert.equal(api.canViewPostMedia("public","shared"),true);
  assert.equal(api.canViewPostMedia("private","shared"),false,"A shared attachment id must not bypass the exact post");
  assert.equal(api.canViewPostMedia("public","restricted"),false);
  assert.equal(api.canViewPostMedia("following","follower-media"),true);
  assert.equal(api.canViewPostMedia("group","group-media"),true);
  assert.equal(api.canViewPostMedia("hidden","hidden-media"),false);
  assert.equal(api.canViewPostMedia("blocked","blocked-media"),false);
  assert.equal(api.canViewStoryMedia("active","story-media"),true);
  assert.equal(api.canViewStoryMedia("private-story","private-story-media"),false);
  assert.equal(api.canViewStoryMedia("expired","expired-media"),false);
  let reads=0;api.MediaDB.get=async()=>{reads++;return media};
  await api.openMedia("shared","private");assert.equal(reads,0);
  await api.downloadOwnMedia("shared","public");assert.equal(reads,0);
  await api.openMedia("own-media","own");
  assert.equal(f.modals.length,1);assert.match(f.modals[0][2],/Download my attachment/);
  await api.downloadOwnMedia("own-media","own");
  assert.equal(f.downloads.length,1);assert.equal(f.downloads[0].name,"portrait.jpg");
  assert.equal(api.mediaDownloadName({...media,name:"../folder\\image.heic"}),"_folder_image.jpg");
  // Exercise the real hydration path with a post-bound placeholder.
  const makeNode=(postId,mediaId)=>({dataset:{mediaId},tagName:"BUTTON",isConnected:true,children:[],querySelector:()=>null,closest:selector=>selector==="[data-post-id]"?{dataset:{postId}}:null,replaceChildren(...children){this.children=children}});
  const allowed=makeNode("own","own-media"),denied=makeNode("private","shared");
  await api.actualHydrateMedia({querySelectorAll:()=>[allowed,denied]});
  assert.equal(allowed.children.length,1);assert.equal(denied.children.length,0);assert.match(denied.textContent,/not available/);
  let finish;api.MediaDB.get=()=>new Promise(resolve=>{finish=resolve});
  const stale=api.openMedia("own-media","own");
  f.update({...data,currentUserId:null});
  finish(media);await stale;
  assert.equal(f.modals.length,1,"Old asynchronous reads cannot open another profile's media");
  assert.equal(api.canViewPostMedia("own","own-media"),false);
  assert.equal(api.canViewPostMedia("following","follower-media"),false);
  assert.equal(api.canViewPostMedia("group","group-media"),false);
  assert.equal(api.canViewPostMedia("public","shared"),true);
  assert.equal(api.canViewStoryMedia("private-story","private-story-media"),false);
  f.update(data);
  let finishDownload;api.MediaDB.get=()=>new Promise(resolve=>{finishDownload=resolve});
  const delayedDownload=api.downloadOwnMedia("own-media","own");
  api.resetMediaDraft();finishDownload(media);await delayedDownload;
  assert.equal(f.downloads.length,1,"Closing the dialog cancels a pending download");
  let finishHydrate;api.MediaDB.get=()=>new Promise(resolve=>{finishHydrate=resolve});
  const delayedNode=makeNode("own","own-media");
  const hydration=api.actualHydrateMedia({querySelectorAll:()=>[delayedNode]});
  f.update({...data,currentUserId:null});
  finishHydrate(media);await hydration;
  assert.equal(delayedNode.children.length,0);
  let avatarReads=0;api.MediaDB.get=async()=>{avatarReads++;return media};
  const avatarNode={dataset:{avatarUser:"other"},isConnected:true,replaceChildren(){assert.fail("Private avatar must not be hydrated")}};
  await api.actualHydrateAvatars({querySelectorAll:()=>[avatarNode]});
  assert.equal(avatarReads,0);
  f.nodes.set("#activeModalLayer",{querySelector:selector=>selector==="[data-baz-readonly-media]"?{}:null});
  f.update(data);assert.equal(f.closed.count,1,"Read-only media dialog closes on snapshot change");
}
console.log("BAZAAR_LIVE_FEED_INTEGRITY=PASS");
