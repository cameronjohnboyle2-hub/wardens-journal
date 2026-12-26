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
