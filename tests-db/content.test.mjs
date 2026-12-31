import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { parseImport } from '../src/lib/content.ts';
import { database, identity } from './harness.mjs';
import { fixtureSql } from '../scripts/fixture-sql.mjs';

test('reviewed content writes, conflicts, imports and rollback are atomic and DM-only', async()=>{
  const db=await database();
  const q=async(sql,args=[]) => (await db.query(sql,args)).rows;
  const scalar=async(sql,args=[])=>Object.values((await q(sql,args))[0])[0];
  const dm=randomUUID(), player=randomUUID(), req=()=>randomUUID();
  const doc=(title,extra={})=>({kind:'thread',title,body:'Synthetic account',aliases:[],links:[],
    audience:{scope:'dm',to:[]},published:false,archived:false,shareable:false,...extra});
  try {
    await db.exec(fixtureSql());
    await q('insert into auth.users values ($1,false,now()),($2,true,now())',[dm,player]);
    await q('insert into journal.dms values($1)',[dm]);
    await q("insert into journal.devices(user_id,character_id,expires_at) select $1,id,now()+interval '1 day' from journal.characters where slug='leafland'",[player]);
    await identity(db,'authenticated',player);
    await assert.rejects(()=>scalar('select public.journal_save($1,null,null,$2)',[req(),doc('Forbidden')]),/Unauthorized/);
    await assert.rejects(()=>scalar("select public.journal_stage('{}', $1)",['a'.repeat(64)]),/Unauthorized/);
    await identity(db,'authenticated',dm,'aal2');
    const id=await scalar('select public.journal_save($1,null,null,$2)',[req(),doc('The Copper Crossing')]);
    const original=await scalar('select public.journal_document($1)',[id]);
    assert.equal(original.title,'The Copper Crossing');
    await assert.rejects(()=>scalar('select public.journal_save($1,$2,9,$3)',[req(),id,doc('Stale')]),/Conflict/);
    await scalar('select public.journal_save($1,$2,1,$3)',[req(),id,doc('Published crossing',{published:true,audience:{scope:'party',to:[]}})]);
    const child=await scalar('select public.journal_save($1,null,null,$2)',[req(),doc('Private observation',{
      kind:'fact',parentId:id,published:true,shareable:true,audience:{scope:'selected',to:['leafland']}})]);
    await identity(db,'authenticated',player);
    assert.ok((await scalar('select public.journal_state()')).entries.some(e=>e.id===child));
    await identity(db,'authenticated',dm,'aal2');
    const payload={version:1,session:21,entries:[
      {doc:{sourceKey:'s21.crossing',kind:'thread',title:'A second crossing',body:'A bridge.',aliases:[],linkKeys:['s21.keeper']},digest:'1'.repeat(64)},
      {doc:{sourceKey:'s21.keeper',kind:'person',title:'The Keeper',body:'A keeper.',aliases:[],linkKeys:[]},digest:'2'.repeat(64)},
      {doc:{sourceKey:'s21.fact',parentKey:'s21.crossing',kind:'fact',title:'A detail',body:'A bell rang.',aliases:[],linkKeys:[]},digest:'3'.repeat(64)}
    ]};
    const stage=()=>scalar('select public.journal_stage($1,$2)',[payload,'a'.repeat(64)]);
    const batch=await stage();
    assert.deepEqual(batch.diff.map(x=>x.status),['pending','pending','pending']);
    assert.equal((await stage()).id,batch.id);
    assert.deepEqual((await scalar("select public.test_batch_apply($1,array['unknown'],true,'party',array[]::text[])",[batch.id])).conflicts,['unknown']);
    await scalar("select public.test_batch_apply($1,array['s21.crossing','s21.keeper','s21.fact'],true,'party',array[]::text[])",[batch.id]);
    assert.ok((await scalar('select public.journal_stage($1,$2)',[payload,'a'.repeat(64)])).diff.every(x=>x.status==='applied'));
    await scalar('select public.journal_batch_rollback($1)',[batch.id]);
    assert.equal((await scalar('select public.journal_stage($1,$2)',[payload,'a'.repeat(64)])).rolledBack,true);
    await assert.rejects(()=>scalar('select public.journal_batch_rollback($1)',[batch.id]),/Conflict/);
    // Editing after a batch prevents its rollback from partially restoring other rows.
    const payload2={version:1,session:22,entries:[
      {doc:{sourceKey:'s22.a',kind:'thread',title:'A',body:'First',aliases:[],linkKeys:[]},digest:'4'.repeat(64)},
      {doc:{sourceKey:'s22.b',kind:'person',title:'B',body:'Second',aliases:[],linkKeys:[]},digest:'5'.repeat(64)}
    ]};
    const b2=await scalar('select public.journal_stage($1,$2)',[payload2,'b'.repeat(64)]);
    await scalar("select public.test_batch_apply($1,array['s22.a','s22.b'],false,'dm',array[]::text[])",[b2.id]);
    const cat=await scalar('select public.journal_catalog()');
    const a=cat.items.find(x=>x.sourceKey==='s22.a');
    await scalar('select public.journal_save($1,$2,$3,$4)',[req(),a.id,a.revision,{...a.doc,title:'Manual edit'}]);
    await assert.rejects(()=>scalar('select public.journal_batch_rollback($1)',[b2.id]),/Conflict/);
    const still=await scalar('select public.journal_catalog()');
    assert.equal(still.items.find(x=>x.id===a.id).doc.title,'Manual edit');
    assert.ok(still.items.some(x=>x.sourceKey==='s22.b' && !x.doc.archived));
    const history=(await scalar('select public.journal_desk()')).changes;
    const detail=await scalar('select public.journal_change_detail($1)',[history[0].id]);
    assert.ok(detail.at && detail.actor && detail.after);
    await identity(db,'authenticated',player);
    await assert.rejects(()=>scalar('select public.journal_change_detail($1)',[history[0].id]),/Unauthorized/);
    await identity(db,'authenticated',dm,'aal2');
    const change=history.find(c=>c.operation==='edit' && c.itemId===a.id);
    await assert.rejects(()=>scalar("select public.journal_submit($1,'undo',null,null,null,array[]::text[],$2)",[req(),change.id]),/Conflict/);
    await scalar('select public.journal_document_undo($1,$2)',[req(),change.id]);
    assert.equal((await scalar('select public.journal_document($1)',[a.id])).title,'A');
    const afterUndo=await scalar('select public.journal_document($1)',[a.id]);
    await scalar('select public.journal_asset($1,$2,$3,$4,$5,$6)',[
      req(),a.id,afterUndo.revision,a.id+'/'+req(),'image/png','Synthetic seal']);
    assert.equal((await scalar('select public.journal_document($1)',[a.id]))._asset.alt_text,'Synthetic seal');
    const assetChange=(await scalar('select public.journal_desk()')).changes.find(c=>c.operation==='asset');
    await scalar('select public.journal_document_undo($1,$2)',[req(),assetChange.id]);
    assert.equal((await scalar('select public.journal_document($1)',[a.id]))._asset,null);
    const changed=structuredClone(payload2);changed.entries[0].digest='6'.repeat(64);
    const conflict=await scalar('select public.journal_stage($1,$2)',[changed,'c'.repeat(64)]);
    assert.equal(conflict.diff.find(x=>x.key==='s22.a').status,'conflict');
    // Exercise the downloadable campaign in its documented session order.
    const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
    const applied=[];
    for(const file of ['copper-crossing','copper-crossing-session-22','copper-crossing-session-23']) {
      const batch=parseImport(JSON.parse(await readFile(new URL('../public/examples/'+file+'.json',import.meta.url),'utf8')));
      const payload={version:batch.version,session:batch.session,entries:batch.entries.map(doc=>({doc,digest:hash({session:batch.session,doc})}))};
      const staged=await scalar('select public.journal_stage($1,$2)',[payload,hash(payload)]);
      assert.ok(staged.diff.every(x=>x.status==='pending'));
      const keys=batch.entries.map(e=>e.sourceKey);
      await scalar("select public.test_batch_apply($1,$2,true,'party',array[]::text[])",[staged.id,keys]);
      applied.push(staged.id);
      const repeated=await scalar('select public.journal_stage($1,$2)',[payload,hash(payload)]);
      assert.ok(repeated.diff.every(x=>x.status==='applied'));
    }
    for(const id of applied.reverse()) await scalar('select public.journal_batch_rollback($1)',[id]);
    const edit=await scalar("select id from journal.items where source_key='s21.crossing'").catch(()=>null);
    assert.equal(edit,null); // direct journal access is denied to the DM role
  } finally { await db.close(); }
});

test('staged revisions reject competing and manual writes atomically',async()=>{
  const db=await database(), dm=randomUUID();
  const q=async(sql,args=[])=>Object.values((await db.query(sql,args)).rows[0])[0];
  const stage=async(label,entries)=>q('select public.journal_stage($1,$2)',[
    {version:1,session:7,entries:entries.map(([sourceKey,title])=>({doc:{sourceKey,kind:'thread',title,linkKeys:[]},digest:(title[0].charCodeAt(0).toString(16)).padStart(64,'0')}))},
    label.repeat(64)]);
  const apply=async(id,keys)=>q("select public.test_batch_apply($1,$2,false,'dm',array[]::text[])",[id,keys]);
  try {
    await db.query('insert into auth.users values($1,false,now())',[dm]);
    await db.query('insert into journal.dms values($1)',[dm]);
    await identity(db,'authenticated',dm,'aal2');
    const seed=await stage('a',[['test.root','Initial'],['test.other','Other']]);
    await apply(seed.id,['test.root','test.other']);
    const a=await stage('b',[['test.root','Alpha'],['test.other','Alternative']]);
    const b=await stage('c',[['test.root','Beta']]);
    assert.equal((await apply(b.id,['test.root'])).count,1);
    assert.deepEqual((await apply(a.id,['test.root','test.other'])).conflicts,['test.root']);
    const catalog=await q('select public.journal_catalog()');
    assert.equal(catalog.items.find(i=>i.sourceKey==='test.root').doc.title,'Beta');
    assert.equal(catalog.items.find(i=>i.sourceKey==='test.other').doc.title,'Other');
    const c=await stage('d',[['test.root','Delta']]), e=await stage('e',[['test.root','Echo']]);
    const results=await Promise.all([apply(c.id,['test.root']),apply(e.id,['test.root'])]);
    assert.equal(results.filter(x=>x.count===1).length,1);
    assert.equal(results.filter(x=>x.conflicts?.includes('test.root')).length,1);
    const m=await stage('f',[['test.other','Manual proposal']]);
    const current=(await q('select public.journal_catalog()')).items.find(i=>i.sourceKey==='test.other');
    await q('select public.journal_save($1,$2,$3,$4)',[randomUUID(),current.id,current.revision,{...current.doc,title:'Manual edit'}]);
    assert.deepEqual((await apply(m.id,['test.other'])).conflicts,['test.other']);
    const n=await stage('1',[['test.new','New proposal']]), o=await stage('2',[['test.new','Occupied']]);
    await apply(o.id,['test.new']);
    assert.deepEqual((await apply(n.id,['test.new'])).conflicts,['test.new']);
  } finally {await db.close();}
});

test('private editorial edits leave player representations and ticks unchanged',async()=>{
 const db=await database(), dm=randomUUID(), leaf=randomUUID(), grug=randomUUID();
 const q=async(sql,args=[])=>Object.values((await db.query(sql,args)).rows[0])[0];
 const uid=()=>randomUUID(), doc=(title,extra={})=>({kind:'thread',title,body:'A shared account',aliases:[],
  links:[],audience:{scope:'party',to:[]},published:true,archived:false,shareable:false,...extra});
 try {
  await db.query('insert into auth.users values($1,false,now()),($2,true,now()),($3,true,now())',[dm,leaf,grug]);
  await db.query('insert into journal.dms values($1)',[dm]);
  await db.query("insert into journal.devices(user_id,character_id,expires_at) select case slug when 'leafland' then $1::uuid else $2::uuid end,id,now()+interval '1 day' from journal.characters where slug in ('leafland','grug')",[leaf,grug]);
  const asDm=()=>identity(db,'authenticated',dm,'aal2');
  const state=async(user)=>{await identity(db,'authenticated',user);return q('select public.journal_state()');};
  await asDm();
  const root=await q('select public.journal_save($1,null,null,$2)',[uid(),doc('Shared bridge')]);
  const fact=await q('select public.journal_save($1,null,null,$2)',[uid(),doc('Private fact',{kind:'fact',parentId:root,shareable:true,audience:{scope:'selected',to:['leafland']}})]);
  await identity(db,'authenticated',leaf);
  await q('select public.journal_read($1,1)',[fact]);
  const before=await state(leaf), other=await state(grug);
  await asDm();
  let entry=(await q('select public.journal_catalog()')).items.find(x=>x.id===fact);
  for(const patch of [{note:'Private note'},{citation:'Private reference'}]) {
   await q('select public.journal_save($1,$2,$3,$4)',[uid(),fact,entry.revision,{...entry.doc,...patch}]);
   entry=(await q('select public.journal_catalog()')).items.find(x=>x.id===fact);
   assert.deepEqual(await state(leaf),before);assert.deepEqual(await state(grug),other);await asDm();
  }
  const hidden=await q('select public.journal_save($1,null,null,$2)',[uid(),doc('Other secret',{audience:{scope:'selected',to:['grug']}})]);
  assert.deepEqual(await state(leaf),before);
  const shared=await q("select public.journal_submit($1,'share',$2,1,'party',array[]::text[])",[uid(),fact]);
  assert.ok(shared);await asDm();
  entry=(await q('select public.journal_catalog()')).items.find(x=>x.id===fact);
  await q('select public.journal_save($1,$2,$3,$4)',[uid(),fact,entry.revision,{...entry.doc,body:'Changed visible text'}]);
  let visible=await state(leaf);
  assert.equal(visible.entries.find(x=>x.id===fact).unread,true);
  const oldVersion=visible.entries.find(x=>x.id===fact).revision;
  await asDm();
  entry=(await q('select public.journal_catalog()')).items.find(x=>x.id===fact);
  await q('select public.journal_asset($1,$2,$3,$4,$5,$6)',[uid(),fact,entry.revision,fact+'/'+uid(),'image/png','Seal']);
  visible=await state(leaf);assert.ok(visible.entries.find(x=>x.id===fact).revision>oldVersion);
  await asDm();entry=(await q('select public.journal_catalog()')).items.find(x=>x.id===fact);
  await q("select public.journal_submit($1,'reveal',$2,$3,'dm',array[]::text[])",[uid(),fact,entry.revision]);
  assert.ok(!(await state(leaf)).entries.some(x=>x.id===fact));
  await asDm();entry=(await q('select public.journal_catalog()')).items.find(x=>x.id===fact);
  await q("select public.journal_submit($1,'reveal',$2,$3,'selected',array['leafland'])",[uid(),fact,entry.revision]);
  assert.ok((await state(leaf)).entries.find(x=>x.id===fact).revision>oldVersion);
  await asDm();assert.ok((await q('select public.journal_desk()')).changes.filter(x=>x.itemId===fact).length>=5);
  assert.ok(hidden);
 } finally {await db.close();}
});

test('partial imports retain pending entries, retry safely and roll back atomically', async()=>{
  const db=await database();
  const q=async(sql,args=[])=>Object.values((await db.query(sql,args)).rows[0])[0];
  const dm=randomUUID(), req=()=>randomUUID(), hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
  const entries=Array.from({length:30},(_,i)=>({doc:{sourceKey:'s30.e'+String(i).padStart(2,'0'),
    kind:'thread',title:'Entry '+i,body:'Synthetic',aliases:[],linkKeys:[]},digest:hash(i)}));
  const payload={version:1,session:30,entries};
  const apply=(id,request,keys)=>q('select public.test_import_apply($1,$2,$3)',[id,request,keys.map(key=>({key}))]);
  try {
    await db.exec(fixtureSql());
    await db.query('insert into auth.users values($1,false,now())',[dm]);
    await db.query('insert into journal.dms values($1)',[dm]);
    await identity(db,'authenticated',dm,'aal2');
    const batch=await q('select public.journal_stage($1,$2)',[payload,hash(payload)]);
    const keys=entries.map(e=>e.doc.sourceKey);
    const first=await apply(batch.id,req(),keys.slice(0,10));
    assert.equal(first.count,10);
    const reopened=await q('select public.journal_stage($1,$2)',[payload,hash(payload)]);
    assert.equal(reopened.status,'partially_applied');
    const request=req(), second=await apply(batch.id,request,keys.slice(10,20));
    assert.deepEqual(await apply(batch.id,request,keys.slice(10,20)),second);
    const state=(await q('select public.journal_batches()')).find(b=>b.id===batch.id);
    assert.equal(state.diff.filter(e=>e.status==='pending').length,10);
    await q('select public.journal_import_rollback($1,$2)',[batch.id,second.applicationId]);
    const after=(await q('select public.journal_batches()')).find(b=>b.id===batch.id);
    assert.equal(after.diff.filter(e=>e.status==='applied').length,10);
    assert.equal(after.diff.filter(e=>e.status==='rolled_back').length,10);
    assert.equal(after.diff.filter(e=>e.status==='pending').length,10);
    const cat=await q('select public.journal_catalog()');
    const item=cat.items.find(i=>i.sourceKey===keys[0]);
    await q('select public.journal_save($1,$2,$3,$4)',[req(),item.id,item.revision,{...item.doc,title:'Manual edit'}]);
    await assert.rejects(()=>q('select public.journal_import_rollback($1,null)',[batch.id]),/Conflict/);
    const preserved=(await q('select public.journal_batches()')).find(b=>b.id===batch.id);
    assert.equal(preserved.diff.filter(e=>e.status==='applied').length,10);
    const missing={version:1,session:30,entries:[{doc:{sourceKey:'s30.child',parentKey:'s30.absent',
      kind:'fact',title:'Child',body:'',aliases:[],linkKeys:[]},digest:hash('child')}]};
    const dep=await q('select public.journal_stage($1,$2)',[missing,hash(missing)]);
    assert.deepEqual((await apply(dep.id,req(),['s30.child'])).dependencies,[{key:'s30.child',missing:['s30.absent']}]);
  } finally {await db.close();}
});

test('session parts survive publication, ordering and undo',async()=>{
  const db=await database(), dm=randomUUID(), player=randomUUID(), req=()=>randomUUID();
  const q=async(sql,args=[])=>Object.values((await db.query(sql,args)).rows[0])[0];
  try {
    await db.exec(fixtureSql());
    await db.query('insert into auth.users values($1,false,now()),($2,true,now())',[dm,player]);
    await db.query('insert into journal.dms values($1)',[dm]);
    await db.query("insert into journal.devices(user_id,character_id,expires_at) select $1,id,now()+interval '1 day' from journal.characters where slug='leafland'",[player]);
    await identity(db,'authenticated',dm,'aal2');
    const base={kind:'session',body:'Synthetic session',aliases:[],links:[],published:true,archived:false,audience:{scope:'party',to:[]}};
    const sessions=[7,{number:7,part:1,title:'Mini'},'7.2','7.10',8,10,'10.1'];
    const ids=[];
    for(const session of sessions) ids.push(await q('select public.journal_save($1,null,null,$2)',[req(),{...base,title:String(session),session}]));
    const original=await q('select public.journal_document($1)',[ids[1]]);
    await q('select public.journal_save($1,$2,$3,$4)',[req(),ids[1],original.revision,{...base,title:'Mini',session:{number:7,part:1,title:'Revised'}}]);
    const change=(await q('select public.journal_desk()')).changes[0];
    await q('select public.journal_document_undo($1,$2)',[req(),change.id]);
    const restored=await q('select public.journal_document($1)',[ids[1]]);
    assert.equal(restored.session_title,'Mini');assert.equal(restored.session_part,1);
    await identity(db,'authenticated',player);
    const state=await q('select public.journal_state()');
    assert.deepEqual(state.entries.filter(e=>ids.includes(e.id)).map(e=>[e.session,e.sessionPart]),[[10,1],[10,0],[8,0],[7,10],[7,2],[7,1],[7,0]]);
  } finally {await db.close();}
});

test('confirmation binds selection, audience, revisions and private comparison data',async()=>{
  const db=await database(),dm=randomUUID(),player=randomUUID(),req=()=>randomUUID();
  const q=async(sql,args=[])=>Object.values((await db.query(sql,args)).rows[0])[0];
  const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
  try {
    await db.exec(fixtureSql());
    await db.query('insert into auth.users values($1,false,now()),($2,true,now())',[dm,player]);
    await db.query('insert into journal.dms values($1)',[dm]);
    await identity(db,'authenticated',dm,'aal2');
    const payload={version:1,session:{number:7,part:1,title:'Mini'},entries:[{doc:{sourceKey:'review.root',
      kind:'thread',title:'Review root',body:'A gate',aliases:[],linkKeys:[],note:'Private'},digest:hash('root')}]};
    const batch=await q('select public.journal_stage($1,$2)',[payload,hash(payload)]);
    const details=await q('select public.journal_import_details($1)',[batch.id]);
    assert.equal(details[0].current,null);assert.equal(details[0].proposed.note,'Private');
    const selection=[{key:'review.root',publish:true,audience:{scope:'selected',to:['leafland']}}];
    const plan=await q('select public.journal_import_plan($1,$2)',[batch.id,selection]);
    assert.equal(plan.new,1);assert.equal(plan.newlyVisible.leafland[0].key,'review.root');
    const changed=[{...selection[0],audience:{scope:'party',to:[]}}];
    const confirm=(sel,token)=>q('select public.journal_import_confirmed($1,$2,$3,$4)',[batch.id,req(),sel,token]);
    assert.equal((await confirm(changed,plan.token)).stalePlan,true);
    await assert.rejects(()=>q('select public.journal_import_apply($1,$2,$3)',[batch.id,req(),selection]),/permission denied/);
    await assert.rejects(()=>q("select public.journal_batch_apply($1,array['review.root'],true,'party',array[]::text[])",[batch.id]),/permission denied/);
    await confirm(selection,plan.token);
    const item=(await q('select public.journal_catalog()')).items.find(i=>i.sourceKey==='review.root');
    const newer=structuredClone(payload);newer.entries[0].doc.body='Updated gate';newer.entries[0].digest=hash('updated');
    const next=await q('select public.journal_stage($1,$2)',[newer,hash(newer)]);
    const proposal=[{key:'review.root'}];
    const before=await q('select public.journal_import_plan($1,$2)',[next.id,proposal]);
    await q('select public.journal_save($1,$2,$3,$4)',[req(),item.id,item.revision,{...item.doc,note:'Edited privately'}]);
    assert.equal((await q('select public.journal_import_confirmed($1,$2,$3,$4)',[next.id,req(),proposal,before.token])).stalePlan,true);
    await identity(db,'authenticated',player);
    await assert.rejects(()=>q('select public.journal_import_details($1)',[batch.id]),/Unauthorized/);
    await assert.rejects(()=>q('select public.journal_import_plan($1,$2)',[batch.id,selection]),/Unauthorized/);
  } finally {await db.close();}
});

test('restoring a parent previews indirect grants and rechecks child revisions',async()=>{
  const db=await database(),dm=randomUUID();
  const q=async(sql,args=[])=>Object.values((await db.query(sql,args)).rows[0])[0];
  const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
  try {
    await db.query('insert into auth.users values($1,false,now())',[dm]);
    await db.query('insert into journal.dms values($1)',[dm]);
    await identity(db,'authenticated',dm,'aal2');
    const party={scope:'party',to:[]}, leaf={scope:'selected',to:['leafland']};
    async function stage(title,audience,initial=false) {
      const root={sourceKey:'gate',kind:'thread',title,body:'Bridge',aliases:[],linkKeys:[]};
      const child={...root,parentKey:'gate',sourceKey:'bell',kind:'fact',title:'Bell'};
      const payload={version:1,session:7,entries:(initial?[root,child]:[root]).map(doc=>({doc,digest:hash(doc)}))};
      const {id}=await q('select public.journal_stage($1,$2)',[payload,hash(payload)]);
      const sel=payload.entries.map(e=>({key:e.doc.sourceKey,publish:true,allowBroaden:true,audience}));
      const plan=()=>q('select public.journal_import_plan($1,$2)',[id,sel]);
      const apply=token=>q('select public.journal_import_confirmed($1,$2,$3,$4)',[id,randomUUID(),sel,token]);
      return {plan,apply};
    }
    {
      const op=await stage('Open',party,true);
      const p=await op.plan();
      assert.equal(p.newlyVisible.grug.length,2);
      await op.apply(p.token);
    }
    const hide=await stage('Hidden',leaf);
    await hide.apply((await hide.plan()).token);
    const restore=await stage('Restored',party);
    const before=await restore.plan();
    assert.deepEqual(before.newlyVisible.grug.map(e=>e.key).sort(),['bell','gate']);
    assert.equal(before.newlyVisible.leafland,undefined);
    const item=(await q('select public.journal_catalog()')).items.find(i=>i.sourceKey==='bell');
    await q('select public.journal_save($1,$2,$3,$4)',[randomUUID(),item.id,item.revision,{...item.doc,title:'Updated bell',audience:leaf}]);
    assert.equal((await restore.apply(before.token)).stalePlan,true);
    const after=await restore.plan();
    assert.deepEqual(after.newlyVisible.grug.map(e=>e.key),['gate']);
    await restore.apply(after.token);
    const preview=await q("select public.journal_preview('grug')");
    assert.deepEqual(preview.entries.map(e=>e.title),['Restored']);
  } finally {await db.close();}
});
