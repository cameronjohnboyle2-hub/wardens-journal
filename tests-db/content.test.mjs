import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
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
    assert.deepEqual(batch.diff.map(x=>x.status),['addition','addition','addition']);
    assert.equal((await stage()).id,batch.id);
    await assert.rejects(()=>scalar("select public.journal_batch_apply($1,array['unknown'],true,'party',array[]::text[])",[batch.id]),/Conflict/);
    await scalar("select public.journal_batch_apply($1,array['s21.crossing','s21.keeper','s21.fact'],true,'party',array[]::text[])",[batch.id]);
    assert.ok((await scalar('select public.journal_stage($1,$2)',[payload,'a'.repeat(64)])).diff.every(x=>x.status==='duplicate'));
    await scalar('select public.journal_batch_rollback($1)',[batch.id]);
    assert.equal((await scalar('select public.journal_stage($1,$2)',[payload,'a'.repeat(64)])).rolledBack,true);
    await assert.rejects(()=>scalar('select public.journal_batch_rollback($1)',[batch.id]),/Conflict/);
    const edit=await scalar("select id from journal.items where source_key='s21.crossing'").catch(()=>null);
    assert.equal(edit,null); // direct journal access is denied to the DM role
  } finally { await db.close(); }
});
