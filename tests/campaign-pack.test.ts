import test from "node:test";
import assert from "node:assert/strict";
import { campaignChoices, MAX_PACK_BYTES, parseCampaignPack, parseCampaignPackText } from "../src/lib/campaign-pack";
import type { BatchReview, ReviewDetail } from "../src/lib/content";

const item=(session:number|string,key:string)=>({
  batch:{version:1,session,entries:[{sourceKey:key,kind:"place",title:"A place"}]},
  guide:{version:1,session,audiences:{[key]:["grug"]}}
});
const pack=(...sessions:ReturnType<typeof item>[])=>({version:1,sessions});
const row=(key:string,status:BatchReview["diff"][number]["status"]="pending",id:string|null=null)=>
  ({key,title:key,id,revision:null,status});
const review=(...diff:BatchReview["diff"]):BatchReview=>({id:"batch",applied:false,rolledBack:false,diff});
const detail=(key:string,current=false):ReviewDetail=>({
  key,current:current?{} as ReviewDetail["current"]:null,proposed:{} as ReviewDetail["proposed"],revision:null,dependencies:[]
});

test("validates and sorts sessions, preserving integer parts",()=>{
  const result=parseCampaignPack(pack(item("7.10","a"),item("7.1","b"),item(2,"c")));
  assert.deepEqual(result.sessions.map(s=>s.batch.entries[0].sourceKey),["c","b","a"]);
  assert.deepEqual(result.sessions[2].guide.audiences.a,["grug"]);
});
test("rejects invalid pack structure, duplicate sessions and duplicate keys",()=>{
  assert.throws(()=>parseCampaignPack({version:2,sessions:[]}));
  assert.throws(()=>parseCampaignPack({...pack(item(1,"a")),extra:true}));
  assert.throws(()=>parseCampaignPack(pack(...Array.from({length:41},(_,i)=>item(i+1,"k"+i)))));
  assert.throws(()=>parseCampaignPack(pack(item(7,"a"),item("7.0","b"))),/Duplicate session/);
  assert.throws(()=>parseCampaignPack(pack(item(1,"a"),item(2,"a"))),/multiple sessions/);
  const bad=item(1,"a");bad.guide.session=2;
  assert.throws(()=>parseCampaignPack(pack(bad)),/match/);
  bad.guide.session=1;bad.guide.audiences={other:["grug"]};
  assert.throws(()=>parseCampaignPack(pack(bad)),/Unknown source key/);
});
test("bounds UTF-8 file size before parsing",()=>{
  assert.throws(()=>parseCampaignPackText("é".repeat(MAX_PACK_BYTES/2+1)),/2 MB/);
  assert.equal(parseCampaignPackText(JSON.stringify(pack(item(1,"a")))).sessions.length,1);
});
test("only publishes pending new entries and leaves applied and duplicate entries alone",()=>{
  const s=parseCampaignPack(pack(item(1,"a"))).sessions[0];
  assert.deepEqual(campaignChoices(s,review(row("a")),[detail("a")]),[
    {key:"a",publish:true,audience:{scope:"selected",to:["grug"]}}
  ]);
  for(const status of ["applied","duplicate"] as const)
    assert.deepEqual(campaignChoices(s,review(row("a",status,"id")),[detail("a",true)]),[]);
});
test("blocks existing changes, stale rows, conflicts, missing audiences and mismatched snapshots",()=>{
  const s=parseCampaignPack(pack(item(1,"a"))).sessions[0];
  assert.throws(()=>campaignChoices(s,review(row("a","pending","id")),[detail("a",true)]),/existing/);
  assert.throws(()=>campaignChoices(s,review({...row("a"),stale:true}),[detail("a")]),/conflict/);
  for(const status of ["conflict","skipped","rolled_back"] as const)
    assert.throws(()=>campaignChoices(s,review(row("a",status)),[detail("a")]),/conflict/);
  assert.throws(()=>campaignChoices({...s,guide:{...s.guide,audiences:{}}},review(row("a")),[detail("a")]),/Missing audience/);
  assert.throws(()=>campaignChoices(s,review(row("b")),[detail("b")]),/does not match/);
  assert.throws(()=>campaignChoices(s,{...review(row("a")),restageRequired:true},[detail("a")]),/restaging/);
});
