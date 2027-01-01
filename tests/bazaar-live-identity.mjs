import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const html=fs.readFileSync(new URL("../app/Bazaar_Art_Live_index.html",import.meta.url),"utf8");
const script=[...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map(m=>m[1]).find(s=>s.includes("function persist()"));
assert.ok(script);
const boot=script.indexOf("// Expected write failures already have a persistent user-visible warning.");
assert.ok(boot>0);
assert.doesNotMatch(script.slice(boot),/adoptHolloIdentityOnLoad\(|importHolloProfile\(/,"Startup must not import or select a HOLLO identity");
const instrumented=script.slice(0,boot)+`
  closeModal=renderView=renderRightRail=updateProfileChip=updateBadges=applySettings=setView=()=>{};
  toast=(message,kind)=>messages.push({message,kind});
  modal=(title,body,footer)=>dialogs.push({title,body,footer});
  globalThis.fixture={state:()=>state,readHolloIdentity,holloIdentitySnapshot,observeHolloIdentityChange,importHolloProfile,applyReviewedHolloProfile,activateSavedProfile,savedArtistProfiles,openSavedProfilePicker,baseline:()=>observedWorkspaceRaw};
})();`;

const key="bazaar_live_frontend_v1",holloKey="hollo_333_direct_connect_v1",handoffKey="333_identity_handoff_v1";
const local={id:"artist",name:"Independent Artist",handle:"artist",identitySource:"bazaar-local",number333:"333-000-0000",bio:"original bio",avatarMediaId:"original-media",followers:[],following:[]};
const linked={id:"linked",name:"Linked Artist",handle:"linked",identitySource:"hollo",identityKey:"333-000-0000",number333:"333-000-0000",bio:"keep bio",avatarMediaId:"shared-media",followers:["artist"],following:[],participation:false,privateProfile:true};
const demo={id:"u_founder",name:"Sample",handle:"sample",identitySource:"local",followers:[],following:[]};
const legacy={id:"legacy",name:"Legacy Artist",handle:"legacy",identitySource:"local",followers:[],following:[]};
const base={currentUserId:"artist",users:[local,linked,demo,legacy],posts:[{id:"post",authorId:"artist",text:"independent artwork"},{id:"linked-post",authorId:"linked",text:"linked artwork"}]};
function enrollment(name="New HOLLO",handle="artist"){
  return {profile:{id:"local-member",name,handle,number:"333-000-0000",numberKind:"network",numberVerified:true},enrollment:{complete:true,completedAt:"2026-01-01T00:00:00Z"}};
}
function fixture({selected="artist",hollo=enrollment(),handoff=null}={}){
  const data=new Map([[key,JSON.stringify({...base,currentUserId:selected})]]);
  if(hollo!==null)data.set(holloKey,JSON.stringify(hollo));
  if(handoff!==null)data.set(handoffKey,JSON.stringify(handoff));
  let writes=0;
  const messages=[],dialogs=[],dispatched=[],windowListeners={},docListeners={},nodes=new Map();
  function node(selector){if(!nodes.has(selector))nodes.set(selector,{value:"",addEventListener(){}});return nodes.get(selector)}
  const context=vm.createContext({
    messages,dialogs,console,URL,CustomEvent:class{constructor(type,options){this.type=type;this.detail=options?.detail}},
    window:{addEventListener:(name,fn)=>(windowListeners[name]??=[]).push(fn)},
    document:{querySelectorAll:()=>[],querySelector:selector=>selector==="#activeModalLayer"?null:node(selector),addEventListener:(name,fn)=>(docListeners[name]??=[]).push(fn),dispatchEvent:event=>dispatched.push(event)},
    localStorage:{getItem:k=>data.get(k)??null,setItem:(k,v)=>{assert.equal(k,key);writes++;data.set(k,v)}},
    setTimeout(){},setInterval(){},navigator:{onLine:true}
  });
  vm.runInContext(instrumented,context);
  const api=context.fixture;
  return {api,messages,dialogs,dispatched,node,raw:()=>data.get(key),writes:()=>writes,
    set:(k,v)=>v===null?data.delete(k):data.set(k,typeof v==="string"?v:JSON.stringify(v)),
    storageEvent:k=>{for(const fn of windowListeners.storage||[])fn({key:k,newValue:data.get(k)??null})},
    customEvent:()=>{for(const fn of docListeners["333-hollo-profile-created"]||[])fn({detail:{name:"ignored event payload"}})}
  };
}
for(const selected of [null,"artist","linked"]){
  const f=fixture({selected}),original=f.raw();
  assert.equal(f.api.state().currentUserId,selected);assert.equal(f.writes(),0);
  f.set(holloKey,enrollment("Another HOLLO","changed"));f.storageEvent(holloKey);
  f.set(handoffKey,{schema:"333-identity-handoff",...enrollment("Stale handoff","stale")});f.storageEvent(handoffKey);
  f.customEvent();
  assert.equal(f.raw(),original);assert.equal(f.api.state().currentUserId,selected);assert.equal(f.writes(),0);
  assert.equal(f.messages.length,1,"duplicate identity notices should be suppressed");
}
{
  const f=fixture({hollo:{...enrollment(),enrollment:{complete:false}},handoff:{schema:"333-identity-handoff",...enrollment()}});
  assert.equal(f.api.readHolloIdentity(),null);
  f.set(holloKey,"{invalid");assert.equal(f.api.readHolloIdentity(),null);
  f.set(holloKey,null);assert.equal(f.api.readHolloIdentity().name,"New HOLLO");
  f.set(handoffKey,null);assert.equal(f.api.readHolloIdentity(),null);
  assert.equal(f.writes(),0);
}
{
  const f=fixture(),before=f.raw();
  assert.equal(f.api.importHolloProfile(),true);
  assert.match(f.dialogs.at(-1).body,/not verified identity/);
  assert.match(f.dialogs.at(-1).body,/Choose an action/);
  assert.doesNotMatch(f.dialogs.at(-1).body,/Refresh Independent Artist/);
  assert.equal(f.raw(),before);assert.equal(f.writes(),0);
  f.node("#applyHolloProfileBtn").onclick();assert.equal(f.writes(),0,"No implicit choice");
  f.set(holloKey,enrollment("Changed after review","changed"));
  f.node("#holloProfileTarget").value="__new__";f.node("#applyHolloProfileBtn").onclick();
  assert.equal(f.writes(),0);assert.equal(f.api.state().currentUserId,"artist");
}
{
  const f=fixture(),before=f.raw();
  const snapshot=f.api.holloIdentitySnapshot(f.api.readHolloIdentity());
  assert.equal(f.api.applyReviewedHolloProfile(snapshot,"artist",f.api.baseline(),"artist"),false);
  assert.equal(f.api.applyReviewedHolloProfile(snapshot,"u_founder",f.api.baseline(),"artist"),false);
  assert.equal(f.raw(),before);
  f.api.importHolloProfile();f.node("#holloProfileTarget").value="__new__";f.node("#applyHolloProfileBtn").onclick();
  let saved=JSON.parse(f.raw()),newId=saved.currentUserId;
  assert.notEqual(newId,"artist");assert.notEqual(newId,"linked");
  assert.equal(saved.users.find(u=>u.id===newId).verified,false);
  assert.notEqual(saved.users.find(u=>u.id===newId).handle,"artist","Handle collision must stay separate");
  assert.equal(saved.users.find(u=>u.id==="artist").bio,local.bio);
  assert.equal(saved.users.find(u=>u.id==="linked").bio,linked.bio);
  assert.equal(saved.posts.find(p=>p.id==="post").authorId,"artist");
  f.api.openSavedProfilePicker();assert.doesNotMatch(f.dialogs.at(-1).body,/Sample/);
  f.node("#localProfileChoice").value="artist";f.node("#activateSavedProfileBtn").onclick();
  assert.equal(JSON.parse(f.raw()).currentUserId,"artist");
  assert.equal(f.api.activateSavedProfile("u_founder",f.api.baseline(),"artist"),false);
  assert.equal(f.api.activateSavedProfile("legacy",f.api.baseline(),"artist"),true);
}
{
  const f=fixture({selected:"linked"});
  f.api.importHolloProfile();f.node("#holloProfileTarget").value="linked";f.node("#applyHolloProfileBtn").onclick();
  const saved=JSON.parse(f.raw()),user=saved.users.find(u=>u.id==="linked");
  assert.equal(saved.currentUserId,"linked");
  assert.equal(user.name,"New HOLLO");assert.equal(user.bio,linked.bio);assert.equal(user.avatarMediaId,linked.avatarMediaId);
  assert.deepEqual(user.followers,linked.followers);assert.equal(user.participation,false);assert.equal(user.privateProfile,true);assert.equal(user.verified,false);
  assert.equal(saved.posts.find(p=>p.id==="linked-post").authorId,"linked");
}
{
  const f=fixture(),snapshot=f.api.holloIdentitySnapshot(f.api.readHolloIdentity()),before=f.api.baseline();
  const newer=JSON.stringify({...base,currentUserId:"legacy"});
  f.set(key,newer);
  assert.throws(()=>f.api.applyReviewedHolloProfile(snapshot,"",before,"artist"),/another tab/);
  assert.equal(f.raw(),newer);assert.equal(f.writes(),0);
}
console.log("BAZAAR_LIVE_IDENTITY=PASS");
