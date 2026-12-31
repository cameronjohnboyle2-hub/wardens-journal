import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { database, identity } from './harness.mjs';
import { fixture, fixtureSql, uuid } from '../scripts/fixture-sql.mjs';

test('migration, projections, permissions and transactional changes', async () => {
  const db=await database();
  const query=async (sql,args=[]) => (await db.query(sql,args)).rows;
  const scalar=async (sql,args=[]) => Object.values((await query(sql,args))[0])[0];
  const uid=()=>randomUUID();
  const leaf=uid(), leaf2=uid(), grug=uid(), dm=uid(), anon=uid(), expired=uid();
  const item=k=>uuid('item',k), character=k=>uuid('character',k);
  try {
    await db.exec(fixtureSql());
    await db.exec(await readFile(new URL('../db/smoke.sql',import.meta.url),'utf8'));
    for(const [id,anonymous] of [[leaf,true],[leaf2,true],[grug,true],[dm,false],[anon,true],[expired,true]]) {
      await query('insert into auth.users(id,is_anonymous,email_confirmed_at) values($1,$2,now())',[id,anonymous]);
    }
    await query("insert into journal.dms values($1)",[dm]);
    await query("insert into journal.devices(user_id,character_id,expires_at) values ($1,$2,now()+interval '1 day'),($3,$2,now()+interval '1 day'),($4,$5,now()+interval '1 day'),($6,$2,now()-interval '1 day')",
      [leaf,character('leafland'),leaf2,grug,character('grug'),expired]);
    await query("insert into journal.pins(character_id,encoded_hash) values($1,'synthetic hash')",[character('leafland')]);
    await query("insert into journal.assets(item_id,object_key,mime,alt_text) values($1,'synthetic-key','image/png','Synthetic map')",[item('map')]);
    await identity(db,'anon',null);
    await assert.rejects(()=>scalar('select public.journal_state()'),/permission denied/);
    await identity(db,'authenticated',anon);
    assert.equal(await scalar('select public.journal_state()'),null);
    await assert.rejects(()=>scalar("select public.journal_preview('leafland')"),/Unauthorized/);
    await assert.rejects(()=>scalar('select public.journal_desk()'),/Unauthorized/);
    await assert.rejects(()=>query('select * from journal.items'),/permission denied/);
    await assert.rejects(()=>scalar("select public.journal_pin_attempt('leafland','test')"),/permission denied/);
    await identity(db,'authenticated',expired);
    assert.equal(await scalar('select public.journal_state()'),null);
    for(const slug of fixture.characters) {
      const projected=await scalar('select journal.projection($1)',[character(slug)]).catch(async()=>{
        await db.exec('reset role'); return scalar('select journal.projection($1)',[character(slug)]);
      });
      const permitted=fixture.items.filter(i=>i.published && !i.archived && (i.scope==='party'||i.to?.includes(slug)));
      const expected=permitted.filter(i=>!i.parent||permitted.some(p=>p.id===i.parent&&!p.parent));
      assert.deepEqual(projected.map(e=>e.id).sort(),expected.map(e=>item(e.id)).sort());
      for(const entry of projected) {
        assert.ok(entry.links.every(id=>projected.some(e=>e.id===id)));
        assert.equal('audience' in entry,false);
        assert.equal('object_key' in entry,false);
      }
    }
    await identity(db,'authenticated',leaf);
    const initial=await scalar('select public.journal_state()');
    assert.equal(initial.character,'leafland');
    assert.equal(initial.characterId,character('leafland'));
    assert.ok(initial.expiresAt);
    assert.ok(initial.entries.some(e=>e.id===item('note')&&e.canShare));
    assert.ok(!JSON.stringify(initial).includes('Yarrack'));
    await assert.rejects(()=>scalar('select public.journal_file($1)',[item('map')]),/Unavailable/);
    await assert.rejects(()=>scalar("select public.journal_preview('grug')"),/Unauthorized/);
    await assert.rejects(()=>scalar("select public.journal_submit($1,'reveal',$2,1,'party',array[]::text[])",[uid(),item('map')]),/Unauthorized/);
    await scalar('select public.journal_read($1,1)',[item('note')]);
    const read=await scalar('select public.journal_state()');
    assert.equal(read.entries.find(e=>e.id===item('note')).unread,false);
    await identity(db,'authenticated',grug);
    const g=await scalar('select public.journal_state()');
    assert.equal(g.version,initial.version);
    assert.ok(!JSON.stringify(g).includes('Silver fern'));
    await identity(db,'authenticated',leaf);
    const request=uid();
    const share=await scalar("select public.journal_submit($1,'share',$2,1,'party',array[]::text[])",[request,item('note')]);
    assert.equal(await scalar("select public.journal_submit($1,'share',$2,1,'party',array[]::text[])",[request,item('note')]),share);
    await assert.rejects(()=>scalar("select public.journal_submit($1,'share',$2,2,'party',array[]::text[])",[request,item('note')]),/Conflict/);
    await identity(db,'authenticated',grug);
    assert.ok((await scalar('select public.journal_state()')).entries.some(e=>e.id===item('note')));
    await identity(db,'authenticated',dm,'aal1');
    await assert.rejects(()=>scalar('select public.journal_desk()'),/Unauthorized/);
    await identity(db,'authenticated',dm,'aal2');
    assert.equal((await scalar("select public.journal_preview('leafland')")).character,'leafland');
    const revealReq=uid();
    const reveal=await scalar("select public.journal_submit($1,'reveal',$2,1,'selected',array['leafland'])",[revealReq,item('map')]);
    await identity(db,'authenticated',leaf);
    assert.equal((await scalar('select public.journal_file($1)',[item('map')])).key,'synthetic-key');
    await identity(db,'authenticated',grug);
    await assert.rejects(()=>scalar('select public.journal_file($1)',[item('map')]),/Unavailable/);
    await identity(db,'authenticated',dm,'aal2');
    const desk=await scalar('select public.journal_desk()');
    assert.equal(desk.characterIds.leafland,character('leafland'));
    const undo=await scalar("select public.journal_submit($1,'undo',null,null,null,array[]::text[],$2)",[uid(),reveal]);
    assert.ok(undo);
    await assert.rejects(()=>scalar("select public.journal_submit($1,'undo',null,null,null,array[]::text[],$2)",[uid(),reveal]),/Conflict/);
    await identity(db,'authenticated',leaf);
    await assert.rejects(()=>scalar('select public.journal_file($1)',[item('map')]),/Unavailable/);
    // A later audience edit must prevent undo of an older revision.
    await identity(db,'authenticated',dm,'aal2');
    const newer=await scalar("select public.journal_submit($1,'reveal',$2,3,'selected',array['leafland'])",[uid(),item('map')]);
    await scalar("select public.journal_submit($1,'reveal',$2,4,'dm',array[]::text[])",[uid(),item('map')]);
    await assert.rejects(()=>scalar("select public.journal_submit($1,'undo',null,null,null,array[]::text[],$2)",[uid(),newer]),/Conflict/);
    await identity(db,'authenticated',grug);
    const ticks=await query('select character_id from public.journal_ticks');
    assert.deepEqual(ticks.map(t=>t.character_id),[character('grug')]);
    await identity(db,'authenticated',anon);
    assert.deepEqual(await query('select character_id from public.journal_ticks'),[]);
    await identity(db,'service_role',null);
    assert.equal(await scalar("select public.journal_pin_attempt('leafland','network')"),'synthetic hash');
    for(let n=0;n<4;n++) assert.equal(await scalar("select public.journal_pin_attempt('leafland','network')"),'synthetic hash');
    await assert.rejects(()=>scalar("select public.journal_pin_attempt('leafland','network')"),/Throttled/);
    assert.equal(await scalar("select public.journal_bind($1,'leafland','wrong','network')",[anon]),false);
    assert.equal(await scalar("select public.journal_bind($1,'leafland','synthetic hash','network')",[anon]),true);
    await scalar("select public.journal_rotate($1,'new synthetic hash',$2)",[character('leafland'),dm]);
    await identity(db,'authenticated',leaf2);
    assert.equal(await scalar('select public.journal_state()'),null);
  } finally { await db.close(); }
});
