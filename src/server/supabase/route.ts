import "server-only";
import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { characters, type Audience, type Feed } from "@/lib/journal";
import { JournalError } from "@/server/repository";
import { stageImport, uploadAsset, validatedDocument } from "./content";
import { admin, checkOrigin, configured, hashPin, networkBucket, recentlyVerified, rpc, serverClient,
  user, validPin, verificationCookie, verifyPin, streamAsset } from "./service";
export { configured };

const headers={"Cache-Control":"private, no-store, max-age=0","Vary":"Cookie"};
const json=(data:unknown,status=200)=>NextResponse.json(data,{status,headers});
const bad=():never=>{throw new JournalError(400,"Invalid request.");};
const unauthorized=():never=>{throw new JournalError(401,"Sign in again.");};
function uuid(v:unknown):string {
  return typeof v==="string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) ? v : bad();
}
function rev(v:unknown) { return typeof v==="number" && Number.isSafeInteger(v) && v>0 ? v : bad(); }
function slug(v:unknown) { return typeof v==="string" && (characters as readonly string[]).includes(v) ? v : bad(); }
function importSelection(value:unknown) {
  if(!Array.isArray(value) || !value.length || value.length>200) bad();
  const selection=(value as unknown[]).map(v=>{
    if(!v || typeof v!=="object" || Array.isArray(v)) return bad();
    const c=v as Record<string,unknown>;
    if(typeof c.key!=="string" || !/^[a-z0-9][a-z0-9._:-]{0,119}$/.test(c.key) ||
      (c.publish!==undefined && typeof c.publish!=="boolean") ||
      (c.allowBroaden!==undefined && typeof c.allowBroaden!=="boolean")) return bad();
    const a=c.audience as Audience|undefined;
    if(a && (!["dm","selected","party"].includes(a.scope) || !Array.isArray(a.to))) return bad();
    return {key:c.key,...(c.publish===undefined?{}:{publish:c.publish}),
      ...(a?{audience:{scope:a.scope,to:a.to.map(slug)}}:{}),
      ...(c.allowBroaden===undefined?{}:{allowBroaden:c.allowBroaden})};
  });
  return selection;
}
// Bound streamed JSON before parsing, including requests without Content-Length.
async function readJson(req:NextRequest):Promise<unknown> {
  const limit=2_100_000;
  const advertised=req.headers.get("content-length");
  if(advertised && (!/^\d+$/.test(advertised) || Number(advertised)>limit))
    throw new JournalError(413,"Request exceeds the JSON size limit.");
  const reader=req.body?.getReader();
  if(!reader) return bad();
  const chunks:Uint8Array[]=[];let size=0;
  try {
    while(true) {
      const {done,value}=await reader.read();
      if(done) break;
      size+=value.byteLength;
      if(size>limit) {await reader.cancel();throw new JournalError(413,"Request exceeds the JSON size limit.");}
      chunks.push(value);
    }
    try {return JSON.parse(Buffer.concat(chunks).toString("utf8"));} catch {return bad();}
  } finally {reader.releaseLock();}
}
function cookieOptions() {
  return {httpOnly:true,sameSite:"strict" as const,secure:process.env.JOURNAL_ORIGIN?.startsWith("https://") ?? true,path:"/",maxAge:300};
}
export async function supabaseHandle(req:NextRequest, params:{path:string[]}, write:boolean) {
  const {client,apply}=serverClient(req);
  try {
    if(write) checkOrigin(req);
    const upload=write && params.path.length===3 && params.path[0]==="dm" && params.path[1]==="assets";
    const body=(write && !upload ? await readJson(req) : {}) as Record<string,unknown>;
    if(!body || typeof body!=="object" || Array.isArray(body)) bad();
    const path=params.path, route=path.join("/");
    const finish=(data:unknown)=>apply(json(data));
    const who=await user(client);
    async function requireUser() { return who ?? unauthorized(); }
    async function dm() {
      const u=await requireUser();
      if(!await rpc<boolean>(client,"journal_dm_status")) unauthorized();
      return u;
    }
    async function feed() {
      const data=await rpc<(Feed & {characterId?:string})|null>(client,"journal_state");
      return data ?? unauthorized();
    }
    if(upload) {
      await dm();
      await uploadAsset(req,client,uuid(path[2]),rev(Number(req.headers.get("x-journal-revision"))));
      return finish({ok:true});
    }
    if(!write && route==="dm/catalog") { await dm(); return finish(await rpc(client,"journal_catalog")); }
    if(!write && path.length===3 && path[0]==="dm" && path[1]==="documents") {
      await dm(); return finish(await rpc(client,"journal_document",{item:uuid(path[2])}));
    }
    if(write && route==="dm/documents") {
      await dm();
      const item=body.id==null?null:uuid(body.id);
      const id=await rpc<string>(client,"journal_save",{req:uuid(body.requestId),item,
        expected:item?rev(body.revision):null,doc:validatedDocument(body.doc)});
      return finish({id});
    }
    if(write && route==="dm/documents/undo") {
      await dm();
      if(typeof body.changeId!=="string" || !/^\d+$/.test(body.changeId)) bad();
      await rpc(client,"journal_document_undo",{req:uuid(body.requestId),change_id:body.changeId});
      return finish({ok:true});
    }
    if(!write && path.length===3 && path[0]==="dm" && path[1]==="history" && /^\d+$/.test(path[2])) {
      await dm(); return finish(await rpc(client,"journal_change_detail",{change_id:path[2]}));
    }
    if(!write && route==="dm/imports") { await dm(); return finish(await rpc(client,"journal_batches")); }
    if(write && route==="dm/imports/stage") {
      await dm(); return finish(await stageImport(client,body.batch));
    }
    if(write && route==="dm/imports/restage") {
      await dm(); await rpc(client,"journal_restage",{batch:uuid(body.id)}); return finish({ok:true});
    }
    if(write && route==="dm/imports/compare") {
      await dm();
      if(typeof body.key!=="string" || !/^[a-z0-9][a-z0-9._:-]{0,119}$/.test(body.key) ||
        (body.decision!=null && !["keep","refresh"].includes(String(body.decision)))) bad();
      return finish(await rpc(client,"journal_import_compare",{batch:uuid(body.id),key:body.key,decision:body.decision??null}));
    }
    if(write && route==="dm/imports/details") {
      await dm(); return finish(await rpc(client,"journal_import_details",{batch:uuid(body.id)}));
    }
    if(write && route==="dm/imports/plan") {
      await dm(); return finish(await rpc(client,"journal_import_plan",{batch:uuid(body.id),selection:importSelection(body.selection)}));
    }
    if(write && route==="dm/imports/apply") {
      await dm();
      const selection=importSelection(body.selection);
      const result=await rpc<{conflicts?:string[];dependencies?:unknown[];stalePlan?:boolean}>(client,"journal_import_confirmed",
        {batch:uuid(body.id),req:uuid(body.requestId),selection,confirmation:typeof body.confirmation==="string" && /^[a-f0-9]{64}$/.test(body.confirmation)?body.confirmation:bad()});
      if(result.conflicts || result.dependencies || result.stalePlan) return apply(json({...result,
        error:result.stalePlan?"The review has changed. Review the selection again.":result.conflicts?"This entry has changed since this import was reviewed.":"Include the missing dependencies before applying."},409));
      return finish(result);
    }
    if(write && route==="dm/imports/rollback") {
      await dm(); await rpc(client,"journal_import_rollback",{batch:uuid(body.id),application:body.applicationId==null?null:uuid(body.applicationId)}); return finish({ok:true});
    }
    if(!write && route==="session") {
      let session:unknown=null;
      if(who) {
        const f=await rpc<Feed|null>(client,"journal_state");
        if(f) session={role:"player",character:f.character};
        else if(await rpc<boolean>(client,"journal_dm_status")) session={role:"dm"};
        else if(await rpc<boolean>(client,"journal_dm_candidate")) session={role:"dm-pending"};
      }
      return finish({session,mode:"supabase"});
    }
    if(write && route==="unlock") {
      const character=slug(body.character);
      if(!validPin(body.pin)) throw new JournalError(401,"Unable to unlock journal.");
      if(who && (!who.is_anonymous || await rpc<Feed|null>(client,"journal_state")))
        throw new JournalError(409,"Sign out before switching journals.");
      const encoded=await rpc<string|null>(admin(),"journal_pin_attempt",{slug:character,network_bucket:networkBucket(req)});
      if(!encoded || !await verifyPin(encoded,body.pin)) throw new JournalError(401,"Unable to unlock journal.");
      // An expired binding must never be reused for a different character.
      if(who) {
        await rpc(admin(),"journal_revoke_device",{uid:who.id});
        const {error}=await client.auth.signOut({scope:"local"});
        if(error) throw new JournalError(503,"Sign out could not be completed.");
      }
      let uid:string|undefined;
      if(!uid) {
        const {error}=await client.auth.signInAnonymously();
        if(error) unauthorized();
        uid=(await user(client))?.id;
      }
      if(!uid || !await rpc<boolean>(admin(),"journal_bind",{uid,slug:character,verified_hash:encoded,network_bucket:networkBucket(req)}))
        throw new JournalError(401,"Unable to unlock journal.");
      return finish({session:{role:"player",character}});
    }
    if(write && route==="logout") {
      if(who) {
        await rpc(admin(),"journal_revoke_device",{uid:who.id});
        const {error}=await client.auth.signOut({scope:"local"});
        if(error) throw new JournalError(503,"Sign out could not be completed.");
      }
      const res=apply(json({ok:true})); res.cookies.set("warden_verified","",{...cookieOptions(),maxAge:0}); return res;
    }
    if(write && route==="dm/login") {
      if(who) throw new JournalError(409,"Sign out before signing in.");
      if(typeof body.email!=="string" || typeof body.password!=="string" || body.email.length>254 || body.password.length>1024) bad();
      const {error}=await client.auth.signInWithPassword({email:body.email as string,password:body.password as string});
      if(error || !await rpc<boolean>(client,"journal_dm_candidate")) {
        await client.auth.signOut({scope:"local"});
        unauthorized();
      }
      const {data}=await client.auth.mfa.listFactors();
      return finish({factors:data?.totp.filter(f=>f.status==="verified").map(f=>({id:f.id})) ?? []});
    }
    if(!write && route==="dm/factors") {
      await requireUser();
      if(!await rpc<boolean>(client,"journal_dm_candidate")) unauthorized();
      const {data}=await client.auth.mfa.listFactors();
      return finish({factors:data?.totp.filter(f=>f.status==="verified").map(f=>({id:f.id})) ?? []});
    }
    if(write && route==="dm/mfa/enroll") {
      await requireUser();
      if(!await rpc<boolean>(client,"journal_dm_candidate")) unauthorized();
      const {data,error}=await client.auth.mfa.enroll({factorType:"totp",friendlyName:"Journal authenticator"});
      if(error || !data || data.type!=="totp") throw new JournalError(400,"Authenticator setup unavailable.");
      return finish({id:data.id,qr:data.totp.qr_code,secret:data.totp.secret});
    }
    if(write && route==="dm/mfa/verify") {
      const u=await requireUser();
      if(!await rpc<boolean>(client,"journal_dm_candidate")) unauthorized();
      const factorId=uuid(body.factorId);
      if(typeof body.code!=="string" || !/^\d{6}$/.test(body.code)) bad();
      const {error}=await client.auth.mfa.challengeAndVerify({factorId,code:body.code as string});
      if(error || !await rpc<boolean>(client,"journal_dm_status")) unauthorized();
      const res=apply(json({ok:true})); res.cookies.set("warden_verified",verificationCookie(u.id),cookieOptions()); return res;
    }
    if(!write && route==="journal") return finish(await feed());
    if(write && route==="search") {
      if(typeof body.query!=="string" || body.query.length>200) bad();
      const {searchEntries}=await import("@/lib/journal");
      return finish({entries:searchEntries((await feed()).entries,body.query as string)});
    }
    if(path.length===3 && path[0]==="items") {
      const id=uuid(path[1]);
      if(!write && path[2]==="file") {
        await requireUser();
        const file=await rpc<{key:string;mime:string}>(client,"journal_file",{item:id});
        if(!["image/png","image/jpeg","image/webp","application/pdf"].includes(file.mime)) throw new JournalError(404,"This entry is unavailable.");
        return apply(await streamAsset(file.key,file.mime,req.headers.get("range")));
      }
      // Read and share requests carry the visible revision, validated in the database.
      if(write && path[2]==="read") {
        await rpc(client,"journal_read",{item:id,expected:rev(body.revision)}); return finish({ok:true});
      }
      if(write && path[2]==="share") {
        await rpc(client,"journal_submit",{req:uuid(body.requestId ?? randomUUID()),op:"share",item:id,
          expected:rev(body.revision),scope:"party",slugs:[]}); return finish({ok:true});
      }
    }
    if(!write && path.length===5 && path[0]==="dm" && path[1]==="preview" && path[4]==="file") {
      await dm();
      const file=await rpc<{key:string;mime:string}>(client,"journal_file",{item:uuid(path[3]),preview_slug:slug(path[2])});
      if(!["image/png","image/jpeg","image/webp","application/pdf"].includes(file.mime)) throw new JournalError(404,"This entry is unavailable.");
      return apply(await streamAsset(file.key,file.mime,req.headers.get("range")));
    }
    if(!write && route==="dm/desk") { await dm(); return finish(await rpc(client,"journal_desk")); }
    if(!write && path.length===3 && path[0]==="dm" && path[1]==="preview") {
      await dm(); return finish(await rpc(client,"journal_preview",{slug:slug(path[2])}));
    }
    if(write && route==="dm/changes") {
      await dm();
      const requestId=uuid(body.requestId);
      if(body.action==="undo") {
        if(typeof body.changeId!=="string" || !/^\d+$/.test(body.changeId)) bad();
        await rpc(client,"journal_submit",{req:requestId,op:"undo",item:null,expected:null,scope:null,slugs:[],reverse_id:body.changeId});
      } else if(body.action==="reveal") {
        const a=body.audience as Audience;
        if(!a || !["dm","selected","party"].includes(a.scope) || !Array.isArray(a.to)) bad();
        const slugs=a.to.map(slug);
        await rpc(client,"journal_submit",{req:requestId,op:"reveal",item:uuid(body.id),expected:rev(body.revision),scope:a.scope,slugs});
      } else bad();
      return finish(await rpc(client,"journal_desk"));
    }
    if(write && path.length===4 && path[0]==="dm" && path[1]==="characters" && path[3]==="rotate") {
      const u=await dm();
      if(!recentlyVerified(req.cookies.get("warden_verified")?.value,u.id))
        throw new JournalError(403,"Verify your authenticator again before rotating a PIN.");
      if(!validPin(body.pin)) bad();
      await rpc(admin(),"journal_rotate",{cid:uuid(path[2]),encoded:await hashPin(body.pin as string),actor:u.id});
      return finish({ok:true});
    }
    if(!write && route==="dm/characters") {
      await dm();
      return finish(await rpc(client,"journal_characters"));
    }
    return apply(json({error:"Unavailable."},404));
  } catch(e) {
    return apply(json({error:e instanceof JournalError ? e.message : "Request could not be completed."},
      e instanceof JournalError ? e.status : 500));
  }
}
