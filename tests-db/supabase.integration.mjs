// Requires a freshly migrated disposable local Supabase stack. Never run against hosted services.
import assert from 'node:assert/strict';
import { randomUUID, randomBytes, createHmac } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import pg from 'pg';
import { hash } from '@node-rs/argon2';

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
const origin=process.env.JOURNAL_ORIGIN;
if(!origin || !['127.0.0.1','localhost','[::1]'].includes(new URL(origin).hostname) ||
   !['3000','3100'].includes(new URL(origin).port) || new URL(origin).protocol!=='http:' ||
   !process.env.JOURNAL_PIN_PEPPER) throw Error('Loopback app origin and PIN pepper required');
const pin=String(100000+Math.floor(Math.random()*900000));
const pinMarker=await hash(createHmac('sha256',process.env.JOURNAL_PIN_PEPPER).update(pin).digest('hex'),
  {memoryCost:19456,timeCost:2,parallelism:1});
function browser() {
  const jar=new Map();
  return async (path,body,extra={})=>{
    const res=await fetch(origin+'/api/'+path,{method:body===undefined?'GET':'POST',
      headers:{Origin:origin,Cookie:[...jar].map(([k,v])=>k+'='+v).join('; '),
        ...(body===undefined?{}:{'Content-Type':'application/json'}),...extra},
      ...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error'});
    for(const cookie of res.headers.getSetCookie()) {
      const pair=cookie.split(';')[0], at=pair.indexOf('=');
      if(at>0) jar.set(pair.slice(0,at),pair.slice(at+1));
    }
    return res;
  };
}
async function subscribe(c,characterId) {
  const {data:{session}}=await c.auth.getSession();
  if(!session) throw Error('Player session missing before subscription');
  await c.realtime.setAuth(session.access_token);
  async function version() {
    const {data,error}=await c.from('journal_ticks').select('character_id,version');
    if(error || data.length!==1 || data[0].character_id!==characterId)
      throw Error('Player cannot read exactly their own update counter');
    return Number(data[0].version);
  }
  const before=await version();
  let receive;
  const events=[];
  const channel=c.channel('test-tick-'+randomUUID()).on('postgres_changes',{
    event:'UPDATE',schema:'public',table:'journal_ticks',filter:'character_id=eq.'+characterId
  },payload=>{events.push(payload);receive?.();});
  subscriptions.push(()=>c.removeChannel(channel));
  await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Realtime subscription timed out')),15000);
    channel.subscribe(status=>{
      if(status==='SUBSCRIBED'){clearTimeout(timer);resolve();}
      else if(status==='CHANNEL_ERROR'||status==='TIMED_OUT'){clearTimeout(timer);reject(Error('Realtime unavailable'));}
    });
  });
  // Verify the server has registered the authenticated subscription before mutating.
  for(let i=0;i<50;i++) {
    const active=await db.query(`select exists(select 1 from realtime.subscription
      where entity='public.journal_ticks'::regclass and claims->>'sub'=$1) as ready`,[session.user.id]);
    if(active.rows[0].ready) break;
    if(i===49) throw Error('Authenticated tick subscription was not registered');
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  return {events,wait:async label=>{
    const after=await version();
    assert.ok(after>before,label+' failed to advance the player counter');
    const deadline=Date.now()+30000;
    while(!events.some(e=>Number(e.new.version)===after) && Date.now()<deadline)
      await new Promise(resolve=>setTimeout(resolve,25));
    assert.ok(events.some(e=>Number(e.new.version)===after),label+' Realtime tick timed out');
    console.log(label+' committed and visible to player');
  },close:()=>c.removeChannel(channel)};
}
let pinsOwned=false;
const subscriptions=[];
const users=[], root=randomUUID(), child=randomUUID(), benchmark=randomUUID(), object='test/'+randomUUID()+'.png';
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
  const devices=await db.query('select from journal.devices where character_id=any($1::uuid[])',[[char.leafland,char.grug]]);
  if(existing.rowCount || devices.rowCount) throw Error('Use a fresh disposable database without PINs or devices');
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
  const http=browser(), other=browser();
  assert.equal((await http('unlock',{character:'leafland',pin:pin==='000000'?'111111':'000000'})).status,401);
  assert.equal((await http('unlock',{character:'leafland',pin})).status,200);
  assert.equal((await other('unlock',{character:'grug',pin})).status,200);
  const tick=await subscribe(a.c,char.leafland);
  const req=randomUUID();
  const change=await call(dm,'journal_submit',{req,op:'reveal',item:root,expected:1,scope:'selected',slugs:['leafland']});
  assert.equal(await call(dm,'journal_submit',{req,op:'reveal',item:root,expected:1,scope:'selected',slugs:['leafland']}),change);
  await tick.wait('Reveal');
  assert.ok(tick.events.every(e=>e.new.character_id===char.leafland));
  await tick.close();
  // Reconnection must recover the current version from an authorized read.
  const again=await subscribe(a.c,char.leafland);
  const state=await http('journal');
  assert.equal(state.status,200);
  assert.ok((await state.json()).entries.some(e=>e.id===root));
  const file=await http('items/'+root+'/file');
  assert.equal(file.status,200);
  const bytes=Buffer.from(await file.arrayBuffer());
  assert.ok(bytes.equals(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/a1sAAAAASUVORK5CYII=','base64')));
  const range=await http('items/'+root+'/file',undefined,{Range:'bytes=0-7'});
  assert.equal(range.status,206);
  assert.deepEqual(Buffer.from(await range.arrayBuffer()),bytes.subarray(0,8));
  assert.equal((await other('items/'+root+'/file')).status,404);
  // Measure ten synthetic reveal-to-visible deliveries through Realtime and the HTTP projection.
  await db.query("insert into journal.items(id,source_key,kind,title,audience,published_at) values($1,$2,'thread','Delivery timing fixture','dm',now())",[benchmark,'test:'+benchmark]);
  const timings=[];
  async function awaitTickAfter(count) {
    const deadline=Date.now()+15000;
    while(again.events.length<=count && Date.now()<deadline) await new Promise(resolve=>setTimeout(resolve,25));
    assert.ok(again.events.length>count,'Delivery tick timed out');
  }
  let benchmarkRevision=1;
  for(let i=0;i<10;i++) {
    const before=again.events.length, started=performance.now();
    await call(dm,'journal_submit',{req:randomUUID(),op:'reveal',item:benchmark,expected:benchmarkRevision++,scope:'selected',slugs:['leafland']});
    await awaitTickAfter(before);
    const projection=await (await http('journal')).json();
    assert.ok(projection.entries.some(e=>e.id===benchmark),'Revealed item missing from projection');
    timings.push(Math.round(performance.now()-started));
    const withdrawal=again.events.length;
    await call(dm,'journal_submit',{req:randomUUID(),op:'reveal',item:benchmark,expected:benchmarkRevision++,scope:'dm',slugs:[]});
    await awaitTickAfter(withdrawal);
    assert.ok(!(await (await http('journal')).json()).entries.some(e=>e.id===benchmark),'Withdrawn item remains visible');
  }
  const sorted=timings.slice().sort((a,b)=>a-b);
  console.log('Ten reveal-to-visible trials (ms): '+timings.join(', ')+'; median '+((sorted[4]+sorted[5])/2));

  assert.equal((await call(a.c,'journal_file',{item:root})).key,object);
  await denied(b.c,'journal_file',{item:root});
  assert.ok((await call(a.c,'journal_state')).entries.some(e=>e.id===child));
  assert.ok(!(await call(b.c,'journal_state')).entries.some(e=>e.id===child));
  assert.equal((await call(dm,'journal_preview',{slug:'leafland'})).character,'leafland');
  await call(dm,'journal_submit',{req:randomUUID(),op:'undo',item:null,expected:null,scope:null,slugs:[],reverse_id:change});
  await again.wait('Undo after reconnect');
  await again.close();
  assert.equal((await http('items/'+root+'/file')).status,404);
  assert.equal((await http('items/'+root+'/file',undefined,{Range:'bytes=0-7'})).status,404);
  assert.equal((await http('logout',{})).status,200);
  assert.equal((await http('journal')).status,401);
  assert.equal((await other('logout',{})).status,200);
  await denied(a.c,'journal_file',{item:root});
  assert.ok((await a.c.storage.from('journal-private').download(object)).error);
  await call(admin,'journal_revoke_device',{uid:a.id});
  assert.equal(await call(a.c,'journal_state'),null);
  // Race two decisions based on the same preview. Exactly one may commit.
  const revision=Number((await db.query('select revision from journal.items where id=$1',[root])).rows[0].revision);
  const writes=await Promise.all(['leafland','grug'].map(slug=>dm.rpc('journal_submit',{
    req:randomUUID(),op:'reveal',item:root,expected:revision,scope:'selected',slugs:[slug]
  })));
  assert.equal(writes.filter(w=>!w.error).length,1);
  assert.equal(writes.find(w=>w.error)?.error.code,'40001');
  await denied(dm,'journal_submit',{req:randomUUID(),op:'undo',item:null,expected:null,scope:null,slugs:[],reverse_id:change});
  await db.query("update journal.devices set expires_at=now()-interval '1 minute' where user_id=$1",[b.id]);
  assert.equal(await call(b.c,'journal_state'),null);

  const desk=browser(), live=browser();
  assert.equal((await live('unlock',{character:'leafland',pin})).status,200);
  assert.equal((await desk('dm/login',{email,password})).status,200);
  const rotate='dm/characters/'+char.leafland+'/rotate';
  const nextPin=String((Number(pin)%900000)+100000);
  assert.ok([401,403].includes((await desk(rotate,{pin:nextPin})).status));
  // Avoid reuse of a one-time code from the direct client above.
  await new Promise(resolve=>setTimeout(resolve,31000-Date.now()%30000));
  assert.equal((await desk('dm/mfa/verify',{factorId:enrolled.data.id,code:totp(enrolled.data.totp.secret)})).status,200);
  assert.equal((await desk(rotate,{pin:nextPin})).status,200);
  assert.equal((await live('journal')).status,401);
  assert.equal(await call(a2.c,'journal_state'),null);
  const fresh=browser();
  assert.equal((await fresh('unlock',{character:'leafland',pin})).status,401);
  assert.equal((await fresh('unlock',{character:'leafland',pin:nextPin})).status,200);
  assert.equal((await fresh('journal')).status,200);
  for(let i=0;i<5;i++) assert.equal((await other('unlock',{character:'grug',pin:'000000'})).status,401);
  assert.equal((await other('unlock',{character:'grug',pin})).status,429);
  console.log('Concurrent writes, device expiry, HTTP MFA, PIN rotation and throttling passed.');
  console.log('Local Supabase identity, MFA, file and reveal integration passed.');
} finally {
  await Promise.allSettled(subscriptions.map(close=>close()));
  if(pinsOwned) await db.query("delete from journal.pins where character_id=any($1::uuid[])",[[char.leafland,char.grug]]);
  await db.query('delete from journal.reads where item_id=any($1::uuid[])',[[root,child]]);
  await db.query('delete from journal.changes where actor=any($1::uuid[])',[users]);
  await db.query('delete from journal.assets where item_id=$1',[root]);
  await db.query('delete from journal.player_item_versions where item_id=any($1::uuid[])',[[root,child,benchmark]]);
  await db.query('delete from journal.items where id=$1',[child]);
  await db.query('delete from journal.items where id=$1',[root]);
  await db.query('delete from journal.items where id=$1',[benchmark]);
  await admin.storage.from('journal-private').remove([object]);
  for(const id of users) await admin.auth.admin.deleteUser(id);
  await db.end();
}
