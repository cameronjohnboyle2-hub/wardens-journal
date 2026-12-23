// Requires a freshly migrated disposable local Supabase stack. Never run against hosted services.
import assert from 'node:assert/strict';
import { randomUUID, randomBytes, createHmac } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import pg from 'pg';

const url=process.env.NEXT_PUBLIC_SUPABASE_URL;
const dbUrl=process.env.LOCAL_DATABASE_URL;
const key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const service=process.env.SUPABASE_SERVICE_ROLE_KEY;
function local(value,ports) {
  if(!value) throw Error('Missing local configuration');
  const u=new URL(value);
  if(!['127.0.0.1','localhost','[::1]'].includes(u.hostname) || !ports.includes(u.port))
    throw Error('Only disposable loopback Supabase services are supported');
  return u;
}
local(url,['54321','54328']);
if(local(dbUrl,['54322','54329']).pathname!=='/postgres' || !key || !service ||
   process.env.JOURNAL_LOCAL_INTEGRATION!=='1') throw Error('Local integration opt-in required');
const options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
const admin=createClient(url,service,options), db=new pg.Client({connectionString:dbUrl});
const pinMarker='local-test-'+randomUUID();
let pinsOwned=false;
const users=[], root=randomUUID(), child=randomUUID(), object='test/'+randomUUID()+'.png';
const char=await db.connect().then(()=>db.query("select id,slug from journal.characters where active")).then(r=>Object.fromEntries(r.rows.map(x=>[x.slug,x.id])));
const client=()=>createClient(url,key,options);
async function call(c,name,args) {
  const {data,error}=await c.rpc(name,args);
  if(error) throw Error(name+': '+error.code);
  return data;
}
async function denied(c,name,args) {
  const {error}=await c.rpc(name,args); assert.ok(error,name+' should fail');
}
async function player() {
  const c=client(), {data,error}=await c.auth.signInAnonymously();
  if(error) throw Error('Anonymous sign-in failed');
  users.push(data.user.id);return {c,id:data.user.id};
}
function totp(secret) {
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits=0,value=0;const bytes=[];
  for(const ch of secret.toUpperCase().replace(/=+$/,'')) {
    value=(value<<5)|alphabet.indexOf(ch);bits+=5;
    if(bits>=8){bytes.push((value>>>(bits-8))&255);bits-=8;}
  }
  const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));
  const digest=createHmac('sha1',Buffer.from(bytes)).update(counter).digest(), offset=digest[19]&15;
  return String((digest.readUInt32BE(offset)&0x7fffffff)%1000000).padStart(6,'0');
}
try {
  const existing=await db.query('select from journal.pins where character_id=any($1::uuid[])',[[char.leafland,char.grug]]);
  if(existing.rowCount) throw Error('Use a fresh disposable database without PINs');
  pinsOwned=true;
  const a=await player(), a2=await player(), b=await player();
  assert.equal(await call(a.c,'journal_state'),null);
  await denied(a.c,'journal_preview',{slug:'leafland'});
  await denied(a.c,'journal_pin_attempt',{slug:'leafland',network_bucket:'test'});
  assert.ok((await a.c.schema('journal').from('items').select('*')).error);
  for(const [u,slug] of [[a,'leafland'],[a2,'leafland'],[b,'grug']]) {
    await db.query('insert into journal.pins(character_id,encoded_hash) values($1,$2) on conflict(character_id) do nothing',[char[slug],pinMarker]);
    assert.equal(await call(admin,'journal_bind',{uid:u.id,slug,verified_hash:'wrong',network_bucket:randomUUID()}),false);
    assert.equal(await call(admin,'journal_bind',{uid:u.id,slug,verified_hash:pinMarker,network_bucket:randomUUID()}),true);
  }
  assert.equal((await call(a.c,'journal_state')).character,'leafland');
  assert.equal((await call(a2.c,'journal_state')).character,'leafland');
  assert.equal((await call(b.c,'journal_state')).character,'grug');
  const email='journal-test-'+randomUUID()+'@example.test', password=randomBytes(30).toString('base64url');
  const created=await admin.auth.admin.createUser({email,password,email_confirm:true});
  if(created.error) throw Error('DM test user creation failed');
  const dmId=created.data.user.id;users.push(dmId);
  await db.query('insert into journal.dms(user_id) values($1)',[dmId]);
  const dm=client();const signed=await dm.auth.signInWithPassword({email,password});
  if(signed.error) throw Error('DM sign-in failed');
  await denied(dm,'journal_desk');
  const enrolled=await dm.auth.mfa.enroll({factorType:'totp'});
  if(enrolled.error || enrolled.data.type!=='totp') throw Error('MFA enrollment failed');
  const verified=await dm.auth.mfa.challengeAndVerify({factorId:enrolled.data.id,code:totp(enrolled.data.totp.secret)});
  if(verified.error) throw Error('MFA verification failed');
  await db.query("insert into journal.items(id,source_key,kind,title,audience,published_at) values($1,$2,'map','Local test map','dm',now())",[root,'test:'+root]);
  await db.query("insert into journal.items(id,source_key,parent_id,kind,title,audience,published_at) values($1,$2,$3,'marker','Local test marker','party',now())",[child,'test:'+child,root]);
  const upload=await admin.storage.from('journal-private').upload(object,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/a1sAAAAASUVORK5CYII=','base64'),{contentType:'image/png'});
  if(upload.error) throw Error('Local test upload failed');
  await db.query("insert into journal.assets(item_id,object_key,mime,alt_text) values($1,$2,'image/png','Local test map')",[root,object]);
  await denied(a.c,'journal_file',{item:root});
  const req=randomUUID();
  const change=await call(dm,'journal_submit',{req,op:'reveal',item:root,expected:1,scope:'selected',slugs:['leafland']});
  assert.equal(await call(dm,'journal_submit',{req,op:'reveal',item:root,expected:1,scope:'selected',slugs:['leafland']}),change);
  assert.equal((await call(a.c,'journal_file',{item:root})).key,object);
  await denied(b.c,'journal_file',{item:root});
  assert.ok((await call(a.c,'journal_state')).entries.some(e=>e.id===child));
  assert.ok(!(await call(b.c,'journal_state')).entries.some(e=>e.id===child));
  assert.equal((await call(dm,'journal_preview',{slug:'leafland'})).character,'leafland');
  await call(dm,'journal_submit',{req:randomUUID(),op:'undo',item:null,expected:null,scope:null,slugs:[],reverse_id:change});
  await denied(a.c,'journal_file',{item:root});
  assert.ok((await a.c.storage.from('journal-private').download(object)).error);
  await call(admin,'journal_revoke_device',{uid:a.id});
  assert.equal(await call(a.c,'journal_state'),null);
  console.log('Local Supabase identity, MFA, file and reveal integration passed.');
} finally {
  if(pinsOwned) await db.query("delete from journal.pins where encoded_hash=$1 and character_id=any($2::uuid[])",[pinMarker,[char.leafland,char.grug]]);
  await db.query('delete from journal.reads where item_id=any($1::uuid[])',[[root,child]]);
  await db.query('delete from journal.changes where actor=any($1::uuid[])',[users]);
  await db.query('delete from journal.assets where item_id=$1',[root]);
  await db.query('delete from journal.items where id=$1',[child]);
  await db.query('delete from journal.items where id=$1',[root]);
  await admin.storage.from('journal-private').remove([object]);
  for(const id of users) await admin.auth.admin.deleteUser(id);
  await db.end();
}
