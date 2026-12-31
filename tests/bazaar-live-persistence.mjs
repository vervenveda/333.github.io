import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const html=fs.readFileSync(new URL("../app/Bazaar_Art_Live_index.html",import.meta.url),"utf8");
const script=[...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map(m=>m[1]).find(s=>s.includes("function persist()"));
assert.ok(script,"Application script missing");
const boot=script.indexOf("// Expected write failures already have a persistent user-visible warning.");
assert.ok(boot>0,"Application startup boundary missing");
const instrumented=script.slice(0,boot)+`
  closeModal=renderView=renderRightRail=updateProfileChip=updateBadges=applySettings=setView=openFirstRunProfile=()=>{};
  toast=(message,kind)=>messages.push({message,kind});
  globalThis.fixture={state:()=>state,persist,assertWorkspaceUnchanged,deletePost,deleteStory,resetWorkspace,cleanOrphanMedia,pruneExpiredStories,exportWorkspaceFile,importWorkspaceFile,MediaDB,STATE_KEY,acceptWorkspaceSnapshot,blocked:()=>workspaceWriteBlocked};
})();`;

const key="bazaar_live_frontend_v1";
const base={currentUserId:"artist",users:[{id:"artist",name:"Fixture",handle:"artist",avatarMediaId:"shared",followers:[],following:[]}],posts:[{id:"post",authorId:"artist",text:"original",media:[{id:"shared",type:"image/png"}]}],stories:[{id:"story",userId:"artist",expiresAt:Date.now()+100000,items:[{mediaId:"shared"}]}]};
function fixture({raw=JSON.stringify(base),readDenied=false,dialogOpen=false}={}){
  let data=raw, failure=null, writes=0;
  const messages=[], warning={hidden:true}, listeners={};
  const context=vm.createContext({
    messages,console,URL,confirm:()=>true,
    window:{addEventListener:(name,fn)=>(listeners[name]??=[]).push(fn)},
    document:{querySelectorAll:()=>[],querySelector:selector=>selector==="#workspaceStorageWarning"?warning:selector==="#activeModalLayer"&&dialogOpen?{}:null,addEventListener(){}},
    localStorage:{
      getItem(){if(readDenied||failure==="read")throw Error("denied");return data},
      setItem(k,v){assert.equal(k,key);writes++;if(failure==="quota")throw Error("quota");if(failure!=="no-write")data=v},
    },setTimeout(){},setInterval(){},navigator:{onLine:true}
  });
  vm.runInContext(instrumented,context);
  return {api:context.fixture,messages,warning,raw:()=>data,writes:()=>writes,fail:v=>failure=v,external:v=>data=v,listeners};
}
{
  const f=fixture();f.api.state().posts[0].text="saved";
  assert.equal(f.api.persist(),true);
  assert.equal(JSON.parse(f.raw()).posts[0].text,"saved");
  assert.equal(f.api.blocked(),false);
}
for(const mode of ["quota","no-write","read"]){
  const f=fixture();const before=f.raw();f.api.state().posts[0].text="unsaved";f.fail(mode);
  assert.throws(()=>f.api.persist(),/Workspace|storage/i);
  assert.equal(f.raw(),before);
  assert.equal(f.api.state().posts[0].text,"original");
  assert.equal(f.warning.hidden,false);
  assert.equal(f.api.blocked(),true);
  f.fail(null);assert.throws(()=>f.api.persist(),/paused/);
}
{
  const f=fixture();const newer=JSON.stringify({...base,posts:[{id:"post",authorId:"artist",text:"other tab"}]});
  f.external(newer);f.api.state().posts[0].text="stale update";
  assert.throws(()=>f.api.persist(),/another tab/);
  assert.equal(f.raw(),newer);
  assert.equal(f.writes(),0);
}
{
  const f=fixture();const initial=f.raw(),newer=JSON.stringify({...base,posts:[]});
  f.external(newer);f.api.acceptWorkspaceSnapshot(newer,{...base,posts:[]});
  assert.throws(()=>f.api.assertWorkspaceUnchanged(initial),/another tab/);
  assert.equal(f.raw(),newer);
}
{
  const f=fixture({raw:"{invalid"});assert.equal(f.api.blocked(),true);
  assert.throws(()=>f.api.persist(),/paused/);assert.equal(f.raw(),"{invalid");assert.equal(f.writes(),0);
  await f.api.exportWorkspaceFile();
  assert.match(f.messages.at(-1).message,/Backup not created/);
}
{
  const f=fixture({readDenied:true});assert.equal(f.api.blocked(),true);
  assert.throws(()=>f.api.persist(),/paused/);assert.equal(f.writes(),0);
}
{
  const f=fixture();f.api.MediaDB.delete=()=>assert.fail("Unexpected media deletion");f.api.MediaDB.clear=()=>assert.fail("Unexpected media wipe");
  f.api.deletePost("post");
  assert.equal(JSON.parse(f.raw()).posts.length,0);
  assert.equal(JSON.parse(f.raw()).stories[0].items[0].mediaId,"shared");
  await f.api.deleteStory("story");
  assert.equal(JSON.parse(f.raw()).stories.length,0);
  assert.equal(JSON.parse(f.raw()).users[0].avatarMediaId,"shared");
  f.api.MediaDB.all=async()=>[{id:"shared"},{id:"orphan"}];
  await f.api.cleanOrphanMedia();assert.match(f.messages.at(-1).message,/1 potentially unused/);
  f.api.resetWorkspace();assert.equal(JSON.parse(f.raw()).currentUserId,null);
}
{
  const f=fixture();f.api.MediaDB.delete=()=>assert.fail("Unexpected media deletion");f.fail("quota");
  assert.throws(()=>f.api.deletePost("post"),/save/);
  assert.equal(JSON.parse(f.raw()).posts.length,1);
}
{
  const f=fixture();f.api.MediaDB.all=async()=>{throw Error("media unavailable")};
  await f.api.exportWorkspaceFile();assert.match(f.messages.at(-1).message,/Backup not created/);
  await f.api.cleanOrphanMedia();assert.match(f.messages.at(-1).message,/Nothing was deleted/);
}
{
  const f=fixture({dialogOpen:true});const newer=JSON.stringify({...base,posts:[]});f.external(newer);
  for(const fn of f.listeners.storage)fn({key,newValue:newer});
  assert.equal(f.api.state().posts.length,0);
  assert.equal(f.api.blocked(),true);
  assert.match(f.warning.textContent,/dialog was open/);
}
{
  const f=fixture(),storage=new Map([["shared",{id:"shared",type:"image/png",dataUrl:"data:image/png;base64,AA"}]]);
  f.api.MediaDB.db={transaction(){
    const tx={error:null,abort(){queueMicrotask(()=>tx.onabort())}};
    const store={get(id){const req={result:storage.get(id)};queueMicrotask(()=>{req.onsuccess();if(!tx.aborted&&(!req.result||req.result.dataUrl==="data:image/png;base64,AA"))queueMicrotask(()=>{if(!tx.aborted)tx.oncomplete()})});return req},
      add(item){storage.set(item.id,item)}};
    tx.abort=()=>{tx.aborted=true;queueMicrotask(()=>tx.onabort())};
    tx.objectStore=()=>store;
    return tx;
  }};
  await f.api.MediaDB.put({id:"shared",type:"image/png",dataUrl:"data:image/png;base64,AA"});
  await assert.rejects(f.api.MediaDB.put({id:"shared",type:"image/png",dataUrl:"data:image/png;base64,BB"}),/collided/);
  assert.equal(storage.get("shared").dataUrl,"data:image/png;base64,AA");
  await f.api.MediaDB.put({id:"new",type:"image/png",dataUrl:"data:image/png;base64,CC"});
  assert.equal(storage.get("new").dataUrl,"data:image/png;base64,CC");
}
{
  const f=fixture();f.api.MediaDB.open=async()=>({});f.api.MediaDB.all=async()=>[];
  const imported={...base,posts:[{id:"restored",authorId:"artist",text:"restored"}]};
  await f.api.importWorkspaceFile({size:100,text:async()=>JSON.stringify({schema:"bazaar-art-live-workspace",state:imported,media:[]})});
  assert.equal(JSON.parse(f.raw()).posts[0].id,"restored");
  f.api.state().posts[0].text="edited after restore";f.api.persist();
  assert.equal(JSON.parse(f.raw()).posts[0].text,"edited after restore");
}
{
  const f=fixture();const initial=f.raw();f.api.MediaDB.open=async()=>({});f.api.MediaDB.all=async()=>[];f.fail("quota");
  await f.api.importWorkspaceFile({size:100,text:async()=>JSON.stringify({schema:"bazaar-art-live-workspace",state:{...base,posts:[]},media:[]})});
  assert.equal(f.raw(),initial);assert.equal(f.api.state().posts.length,1);assert.equal(f.api.blocked(),true);
}
assert.doesNotMatch(script,/MediaDB\.(?:delete|clear)\s*\(/,"No automatic or uncoordinated physical media deletion");
console.log("BAZAAR_LIVE_PERSISTENCE=PASS");
