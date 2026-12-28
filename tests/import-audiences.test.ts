import test from "node:test";
import assert from "node:assert/strict";
import { bulkNewChoices, isPendingNew, parseAudienceGuide, withDraftDependencies } from "../src/lib/import-audiences";
import type { BatchReview, ReviewDetail, ImportChoice } from "../src/lib/content";

const row=(key:string,status:BatchReview["diff"][number]["status"]="pending",id:string|null=null)=>
  ({key,title:key,id,revision:null,status});
const detail=(key:string,dependencies:string[]=[],existing=false):ReviewDetail=>({
  key, dependencies, current:existing?{} as ReviewDetail["current"]:null,
  proposed:{} as ReviewDetail["proposed"], revision:null
});
test("guide validates session, keys and exact unique slugs before accepting anything",()=>{
  const keys=new Set(["s1.a","s1.b"]);
  const guide={version:1,session:1,audiences:{"s1.a":["balasar","grug"]}};
  assert.deepEqual(parseAudienceGuide(guide,1,keys).audiences["s1.a"],["balasar","grug"]);
  assert.throws(()=>parseAudienceGuide({...guide,session:2},1,keys),/session/);
  assert.throws(()=>parseAudienceGuide({...guide,session:"1.1"},1,keys),/session/);
  assert.throws(()=>parseAudienceGuide({...guide,extra:true},1,keys));
  assert.throws(()=>parseAudienceGuide({...guide,audiences:{"s1.unknown":["grug"]}},1,keys),/Unknown/);
  for(const bad of [[],["Grug"],["grug","grug"],["unknown"],"grug",null])
    assert.throws(()=>parseAudienceGuide({...guide,audiences:{"s1.a":bad}},1,keys));
});
test("bulk actions touch only pending new entries and preserve existing visibility",()=>{
  const rows=[row("new"),row("modified","pending","id"),row("applied","applied","id"),row("conflict","conflict")];
  const details=new Map(rows.map(r=>[r.key,detail(r.key,[],r.key==="modified")]));
  const guide=parseAudienceGuide({version:1,session:1,audiences:Object.fromEntries(rows.map(r=>[r.key,["grug"]]))},1,new Set(rows.map(r=>r.key)));
  const original:Record<string,ImportChoice>={modified:{key:"modified",publish:true,audience:{scope:"party",to:[]}}};
  assert.equal(isPendingNew(rows[1],details.get("modified")),false);
  assert.deepEqual(bulkNewChoices(rows,details,original,guide),{
    ...original,new:{key:"new",publish:true,audience:{scope:"selected",to:["grug"]}}
  });
  assert.deepEqual(bulkNewChoices(rows,details,original),{
    ...original,new:{key:"new",publish:false,audience:{scope:"dm",to:[]}}
  });
  assert.deepEqual(original.modified.audience,{scope:"party",to:[]});
});
test("required new entries are drafts, recursively, without overwriting explicit choices",()=>{
  const rows=[row("child"),row("parent"),row("link"),row("existing","pending","id"),row("conflict","conflict")];
  const details=new Map([
    ["child",detail("child",["parent","existing","conflict"])],
    ["parent",detail("parent",["link"])],["link",detail("link",["child"])],
    ["existing",detail("existing",[],true)],["conflict",detail("conflict")]
  ]);
  const choices:Record<string,ImportChoice>={child:{key:"child",publish:true},
    parent:{key:"parent",publish:true,audience:{scope:"selected",to:["grug"]}}};
  const result=withDraftDependencies(choices,rows,details);
  assert.deepEqual(result.parent,choices.parent);
  assert.deepEqual(result.link,{key:"link",publish:false,audience:{scope:"dm",to:[]}});
  assert.equal(result.existing,undefined);
  assert.equal(result.conflict,undefined);
  assert.equal(choices.link,undefined);
});
