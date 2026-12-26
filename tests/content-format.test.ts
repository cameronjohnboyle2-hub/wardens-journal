import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { blankDocument, parseDocument, parseImport } from "../src/lib/content";

test("synthetic import and template validate and normalize consistently",async()=>{
  for(const name of ["import-template","copper-crossing","copper-crossing-session-22","copper-crossing-session-23"]) {
    const input=JSON.parse(await readFile(new URL("../public/examples/"+name+".json",import.meta.url),"utf8"));
    const batch=parseImport(input);
    assert.deepEqual(parseImport(batch),batch);
    assert.ok(batch.entries.length>=2);
  }
});
test("reject ambiguous or unsafe import structure",()=>{
  const entry={sourceKey:"s1.root",kind:"thread",title:"Root"};
  const batch={version:1,session:1,entries:[entry]};
  assert.throws(()=>parseImport({...batch,unknown:true}),/unknown field/);
  assert.throws(()=>parseImport({...batch,entries:[entry,entry]}),/unique/);
  assert.throws(()=>parseImport({...batch,entries:[{...entry,linkKeys:["s1.root"]}]}),/self-referencing/);
  assert.throws(()=>parseImport({...batch,entries:[entry,{...entry,sourceKey:"s1.child",parentKey:"s1.root"},
    {...entry,sourceKey:"s1.grandchild",parentKey:"s1.child"}]}),/one level/);
  assert.throws(()=>parseDocument({...blankDocument(),title:"Test",audience:{scope:"selected",to:[]}}),/audience/);
  assert.throws(()=>parseDocument({...blankDocument(),title:"Test",shareable:true}),/child/);
  assert.throws(()=>parseDocument({...blankDocument(),title:"Test",html:"<script>"}),/unknown field/);
});

import { parseSession, canonicalSession, compareSessions, formatSession } from "../src/lib/session";
import { searchEntries, type Entry } from "../src/lib/journal";
test("session parts are integers and equivalent inputs normalize",()=>{
  assert.equal(canonicalSession(7),7);
  assert.deepEqual(canonicalSession("7.1"),canonicalSession({number:7,part:1}));
  assert.notDeepEqual(parseSession("7.1"),parseSession("7.10"));
  assert.throws(()=>parseSession(7.1),/string.*object/);
  const values=["10.1","7.10","8","7.2","10","7.1","7"].map(parseSession).sort(compareSessions);
  assert.deepEqual(values.map(formatSession),["Session 7","Session 7.1","Session 7.2","Session 7.10","Session 8","Session 10","Session 10.1"]);
  assert.equal(formatSession(parseSession({number:7,part:1,title:"Mini"})),"Session 7.1 · Mini");
  const entries=[1,10].map(part=>({id:String(part),title:"Account",body:"",aliases:[],session:7,sessionPart:part} as unknown as Entry));
  assert.deepEqual(searchEntries(entries,"7.1").map(e=>e.id),["1"]);
});
