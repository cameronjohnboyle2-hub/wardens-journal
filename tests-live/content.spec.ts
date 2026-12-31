import { test, expect, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import pg from "pg";
import sharp from "sharp";

const origin=process.env.JOURNAL_ORIGIN??"";
const url=process.env.NEXT_PUBLIC_SUPABASE_URL??"";
const dbUrl=process.env.LOCAL_DATABASE_URL??"";
function loopback(value:string,ports:string[]) {
  const u=new URL(value);
  if(!["127.0.0.1","localhost","[::1]"].includes(u.hostname) || !ports.includes(u.port) || u.protocol!=="http:" && u.protocol!=="postgresql:" && u.protocol!=="postgres:")
    throw Error("Live tests require disposable loopback services.");
}
loopback(origin,["3000","3100"]);loopback(url,["54321","54328"]);loopback(dbUrl,["54322","54329"]);
if(process.env.JOURNAL_LOCAL_INTEGRATION!=="1" || !process.env.JOURNAL_PIN_PEPPER || !process.env.SUPABASE_SERVICE_ROLE_KEY)
  throw Error("Explicit disposable local integration configuration required.");
const admin=createClient(url,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{persistSession:false,autoRefreshToken:false}});
const db=new pg.Client({connectionString:dbUrl});
const email="journal-browser-"+randomUUID()+"@example.test";
const password=randomBytes(30).toString("base64url");
const pin=String(100000+Math.floor(Math.random()*900000));
let userId="";
const out=process.env.JOURNAL_LIVE_SCREENSHOTS??"test-results/live-screenshots";
mkdirSync(out,{recursive:true});
function totp(secret:string) {
  let bits=0,value=0;const bytes:number[]=[];
  for(const ch of secret.toUpperCase().replace(/=+$/,"")) {
    value=(value<<5)+"ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(ch);bits+=5;
    if(bits>=8){bytes.push((value>>>(bits-8))&255);bits-=8;}
  }
  const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));
  const h=createHmac("sha1",Buffer.from(bytes)).update(counter).digest(), off=h[19]&15;
  return String((h.readUInt32BE(off)&0x7fffffff)%1000000).padStart(6,"0");
}
async function player(page:Page,name:string) {
  await page.goto("/");
  await page.getByRole("button",{name:new RegExp(name)}).click();
  await page.getByLabel(name+" PIN").fill(pin);
  const responsePromise=page.waitForResponse(r=>r.url().endsWith("/api/unlock") && r.request().method()==="POST");
  await page.getByRole("button",{name:"Open journal"}).click();
  const response=await responsePromise;
  expect(response.status(),"Synthetic player unlock").toBe(200);
  await expect(page.getByRole("heading",{name:name+"’s Journal"})).toBeVisible();
}
async function shot(page:Page,name:string,fullPage=false) {
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.screenshot({path:out+"/"+name+".png",fullPage});
}
test.beforeAll(async()=>{
  await db.connect();
  // The preceding integration suite deliberately exhausts the network throttle.
  // This suite is restricted to the disposable loopback database above.
  await db.query("delete from journal.throttle");
  const created=await admin.auth.admin.createUser({email,password,email_confirm:true});
  if(created.error) throw Error("Could not create synthetic DM.");
  userId=created.data.user.id;
  await db.query("insert into journal.dms(user_id) values($1)",[userId]);
  const {hash}=await import("@node-rs/argon2");
  const pepper=createHmac("sha256",process.env.JOURNAL_PIN_PEPPER!).update(pin).digest("hex");
  const encoded=await hash(pepper,{memoryCost:19456,timeCost:2,parallelism:1});
  await db.query("insert into journal.pins(character_id,encoded_hash) select id,$1 from journal.characters where slug in ('balasar','galador')",[encoded]);
});
test.afterAll(async()=>{
  if(userId) await admin.auth.admin.deleteUser(userId);
  await db.end();
});
test("DM authoring, reviewed import, player isolation and private media on Supabase",async({browser})=>{
  test.setTimeout(360000);
  const dm=await browser.newContext({viewport:{width:1440,height:1000}});
  const one=await browser.newContext({viewport:{width:390,height:844}});
  const two=await browser.newContext({viewport:{width:320,height:760}});
  const second=await browser.newContext({viewport:{width:430,height:850}});
  for(const context of [dm,one,two,second]) {context.setDefaultTimeout(15000);context.setDefaultNavigationTimeout(30000);}
  const d=await dm.newPage(), a=await one.newPage(), b=await two.newPage(), a2=await second.newPage();
  try {
    await d.goto("/dm");
    await d.getByLabel("Email").fill(email);await d.getByLabel("Password").fill(password);
    await d.getByRole("button",{name:"Sign in"}).click();
    await d.getByRole("button",{name:"Set up authenticator"}).click();
    const secret=await d.locator(".auth-form code").innerText();
    await d.getByLabel("Authenticator code").fill(totp(secret));
    await d.getByRole("button",{name:"Verify authenticator"}).click();
    await expect(d.getByRole("heading",{name:"Reveal or withdraw"})).toBeVisible();
    await expect(d.locator(".preview-window").getByRole("heading",{name:"Leafland’s Journal"})).toBeVisible();
    await shot(d,"dm-live");
    await player(a,"Balasar");await player(b,"Galador");await player(a2,"Balasar");
    for(const tab of ["Home","Threads","World","Journal","Library"]) {
      await a.getByRole("link",{name:tab,exact:true}).click();
      await expect(a.getByRole("link",{name:tab,exact:true})).toHaveAttribute("aria-current","page");
      await shot(a,"player-"+tab.toLowerCase());
    }
    console.log("Player screens captured; checking DM access.");
    expect((await one.request.get("/api/dm/catalog")).status()).toBe(401);
    console.log("Opening entry editor.");
    await d.getByRole("button",{name:"Entries",exact:true}).click();
    await d.getByRole("button",{name:"New entry"}).click();
    console.log("Editor opened.");
    console.log("Entering synthetic document.");
    await d.getByLabel("Title",{exact:true}).fill("Synthetic private letter");
    await d.getByLabel("Player text").fill("A copper seal.");
    await d.getByLabel("Audience",{exact:true}).selectOption("selected");
    console.log("Audience selected.");
    await d.getByLabel("Balasar",{exact:true}).check();
    await d.getByLabel("Published",{exact:true}).check();
    console.log("Publication selected.");
    console.log("Reviewing synthetic document.");
    await d.getByRole("button",{name:"Review save"}).click();
    await d.getByRole("button",{name:"Confirm save"}).click();
    console.log("Waiting for document save.");
    await expect(d.getByText("Entry saved.")).toBeVisible();
    await shot(d,"dm-editor",true);
    const catalog=await (await dm.request.get("/api/dm/catalog")).json();
    const entry=catalog.items.find((i:{doc:{title:string}})=>i.doc.title==="Synthetic private letter");
    expect(entry).toBeTruthy();
    await a.goto("/entry/"+entry.id);await expect(a.getByRole("heading",{name:"Synthetic private letter"})).toBeVisible();
    await a2.goto("/entry/"+entry.id);await expect(a2.getByRole("heading",{name:"Synthetic private letter"})).toBeVisible();
    await b.goto("/entry/"+entry.id);await expect(b.getByText("This entry is unavailable.")).toBeVisible();
    const invalid=await dm.request.post("/api/dm/assets/"+entry.id,{headers:{Origin:origin,"x-journal-revision":String(entry.revision)},
      multipart:{alt:"Synthetic invalid image",file:{name:"invalid.png",mimeType:"image/png",buffer:Buffer.from("invalid")}}});
    expect(invalid.status()).toBe(400);
    await d.getByLabel("Alternative text").fill("Synthetic copper seal");
    await d.getByLabel("File",{exact:true}).setInputFiles({name:"seal.png",mimeType:"image/png",
      buffer:await sharp({create:{width:32,height:32,channels:3,background:"#b87333"}}).png().toBuffer()});
    d.once("dialog",dialog=>dialog.accept());
    await d.getByRole("button",{name:"Upload attachment"}).click();
    await expect(d.getByText("Private attachment saved.")).toBeVisible();
    expect((await one.request.get("/api/items/"+entry.id+"/file")).status()).toBe(200);
    expect((await two.request.get("/api/items/"+entry.id+"/file")).status()).toBe(404);
    await a.reload();await a.getByRole("button",{name:"View fullscreen"}).click();
    await expect(a.getByRole("dialog")).toBeVisible();await a.getByRole("button",{name:"Zoom in"}).click();
    await shot(a,"player-media");
    await a.getByRole("button",{name:"Close"}).click();
    // Replacing an attachment must preserve its reference and remain private.
    await d.getByLabel("Alternative text").fill("Synthetic replacement seal");
    await d.getByLabel("File",{exact:true}).setInputFiles({name:"replacement.png",mimeType:"image/png",
      buffer:await sharp({create:{width:32,height:32,channels:3,background:"#805020"}}).png().toBuffer()});
    d.once("dialog",dialog=>dialog.accept());
    await d.getByRole("button",{name:"Upload attachment"}).click();
    await expect(d.getByText("Private attachment saved.")).toBeVisible();
    expect((await one.request.get("/api/items/"+entry.id+"/file")).status()).toBe(200);
    expect((await two.request.get("/api/items/"+entry.id+"/file")).status()).toBe(404);
    const stale=await dm.request.post("/api/dm/documents",{headers:{Origin:origin},data:{
      requestId:randomUUID(),id:entry.id,revision:entry.revision,doc:entry.doc}});
    expect(stale.status()).toBe(409);
    await d.getByRole("button",{name:"Imports",exact:true}).click();
    await expect(d.getByRole("heading",{name:"Reviewed imports"})).toBeVisible();
    const example=await (await dm.request.get("/examples/copper-crossing.json")).text();
    await d.getByLabel("Batch JSON").fill(example);
    await d.getByRole("button",{name:"Validate and stage"}).click();
    await expect(d.getByRole("heading",{name:"Review differences"})).toBeVisible();
    await d.locator(".import-workspace").screenshot({path:out+"/import-desktop-overview.png"});
    const rows=d.locator(".import-list li");
    for(const row of await rows.all()) {
      if(!await row.getByRole("checkbox").isChecked()) await row.getByRole("checkbox").check();
      await row.getByRole("button").click();
      await d.getByLabel("Publish entry").check();
      await d.getByLabel("Audience",{exact:true}).selectOption("party");
    }
    await rows.first().getByRole("button").click();
    await d.locator(".import-workspace").screenshot({path:out+"/import-comparison.png"});
    await rows.filter({hasText:"A brass seal"}).getByRole("button").click();
    await d.getByLabel("Audience",{exact:true}).selectOption("selected");
    await d.getByLabel("Balasar",{exact:true}).check();
    await d.locator(".import-workspace").screenshot({path:out+"/import-audience.png"});
    await d.getByLabel("Audience",{exact:true}).selectOption("party");
    await d.getByRole("button",{name:"Review import"}).click();
    await expect(d.getByRole("heading",{name:"Confirm selected changes"})).toBeVisible();
    await d.locator(".import-confirm").screenshot({path:out+"/import-confirmation.png"});
    await d.getByRole("button",{name:"Confirm import"}).click();
    await expect(d.getByText("Selected entries applied.")).toBeVisible();
    await a.getByRole("link",{name:"Threads",exact:true}).click();
    await expect(a.getByRole("link",{name:/The Copper Crossing/})).toBeVisible({timeout:30000});
    await b.getByRole("link",{name:"Threads",exact:true}).click();
    await expect(b.getByRole("link",{name:/The Copper Crossing/})).toBeVisible({timeout:30000});
    await d.getByRole("button",{name:"Close batch"}).click();
    d.once("dialog",dialog=>dialog.accept());
    await d.getByRole("button",{name:"Roll back batch"}).click();
    await expect(d.getByText("Batch rolled back.")).toBeVisible();
    await expect(a.getByRole("link",{name:/The Copper Crossing/})).toHaveCount(0,{timeout:30000});
    // A persistent, multi-session review using only synthetic material.
    const post=async(path:string,data:unknown)=>{
      const r=await dm.request.post("/api/"+path,{headers:{Origin:origin},data});
      expect(r.status(),path+": "+await r.text()).toBe(200);return r.json();
    };
    const entries=Array.from({length:30},(_,i)=>({sourceKey:"live7.e"+String(i).padStart(2,"0"),
      kind:i===1||i===2?"fact":"thread",...(i===1||i===2?{parentKey:"live7.e00",shareable:true}:{}),
      title:"Survey record "+i,body:"Synthetic survey record "+i,aliases:[],linkKeys:[]}));
    const batch={version:1,session:7,entries};
    const staged=await post("dm/imports/stage",{batch});
    for(const session of ["7.1","7.10",8]) {
      await post("dm/imports/stage",{batch:{version:1,session,entries:[{sourceKey:"live"+String(session).replace(".","p"),
        kind:"session",title:"Session "+session,body:"Synthetic session"}]}});
    }
    await d.reload();
    await d.getByRole("button",{name:"Imports",exact:true}).click();
    await d.getByRole("button",{name:/Survey record 0/}).click();
    await expect(d.getByText(/0 of 30 applied/)).toBeVisible();
    const paste=d.getByLabel("Or paste audience guide JSON");
    await paste.fill(JSON.stringify({version:1,session:7,audiences:{"live7.e01":["balasar"]}}));
    await d.getByRole("button",{name:"Load pasted guide"}).click();
    const selectGuide=d.getByRole("button",{name:"Select suggested audiences"});
    await expect(selectGuide).toBeEnabled();
    const required=d.getByRole("checkbox",{name:"Select Survey record 0",exact:true});
    await expect(required).not.toBeChecked();
    await selectGuide.click();
    await expect(required).toBeChecked();
    await expect(required).toBeDisabled();
    await expect(d.getByRole("button",{name:"Confirm import"})).toHaveCount(0);
    await d.getByRole("button",{name:"Select all new as private drafts"}).click();
    for(const i of Array.from({length:20},(_,i)=>i+10))
      await d.getByRole("checkbox",{name:"Select Survey record "+i,exact:true}).uncheck();
    for(const i of [0,1,2]) {
      await d.locator(".import-list li").filter({has:d.getByRole("checkbox",{name:"Select Survey record "+i,exact:true})}).getByRole("button").click();
      await d.getByLabel("Publish entry").check();
      await d.getByLabel("Audience",{exact:true}).selectOption(i===1?"selected":"party");
      if(i===1) await d.getByLabel("Balasar",{exact:true}).check();
    }
    await d.getByRole("button",{name:"Review import"}).click();
    await d.getByRole("button",{name:"Confirm import"}).click();
    await expect(d.getByText(/10 of 30 applied/)).toBeVisible();
    const catalogAfter=await (await dm.request.get("/api/dm/catalog")).json();
    const root=catalogAfter.items.find((i:{sourceKey:string})=>i.sourceKey==="live7.e00");
    const beforePlayer=await (await two.request.get("/api/journal")).json();
    await post("dm/documents",{requestId:randomUUID(),id:root.id,revision:root.revision,doc:{...root.doc,note:"Private editorial note"}});
    const afterPlayer=await (await two.request.get("/api/journal")).json();
    expect(afterPlayer).toEqual(beforePlayer);
    await d.getByRole("button",{name:"Close batch"}).click();
    await d.getByRole("button",{name:/Survey record 0/}).click();
    for(const i of Array.from({length:10},(_,i)=>i+10)) await d.getByRole("checkbox",{name:"Select Survey record "+i,exact:true}).check();
    await d.getByRole("button",{name:"Review import"}).click();
    await d.getByRole("button",{name:"Confirm import"}).click();
    await expect(d.getByText(/20 of 30 applied/)).toBeVisible();
    await d.locator(".import-workspace").screenshot({path:out+"/import-partial-progress.png"});
    await d.getByRole("button",{name:"Close batch"}).click();
    const history=d.locator(".diff-list li").filter({hasText:"Survey record 0"});
    d.once("dialog",dialog=>dialog.accept());
    await history.getByRole("button",{name:"Roll back application"}).last().click();
    await expect(d.getByText("Application rolled back.")).toBeVisible();
    const change={...entries[0],body:"A competing proposal"};
    const first=await post("dm/imports/stage",{batch:{version:1,session:7,entries:[change]}});
    const other=await post("dm/imports/stage",{batch:{version:1,session:7,entries:[{...change,body:"A newer proposal"}]}});
    await post("dm/imports/compare",{id:other.id,key:change.sourceKey,decision:"refresh"});
    const selection=[{key:change.sourceKey}];
    const plan=await post("dm/imports/plan",{id:other.id,selection});
    await post("dm/imports/apply",{id:other.id,selection,requestId:randomUUID(),confirmation:plan.token});
    const stalePlan=await post("dm/imports/plan",{id:first.id,selection});
    const staleApply=await dm.request.post("/api/dm/imports/apply",{headers:{Origin:origin},data:{
      id:first.id,selection,requestId:randomUUID(),confirmation:stalePlan.token}});
    expect(staleApply.status()).toBe(409);
    // Competing confirmations run concurrently against the same editorial revision.
    const competing=[];
    for(const body of ["Concurrent north","Concurrent south"]) {
      const candidate=await post("dm/imports/stage",{batch:{version:1,session:7,entries:[{...change,body}]}});
      const candidatePlan=await post("dm/imports/plan",{id:candidate.id,selection});
      competing.push({id:candidate.id,selection,requestId:randomUUID(),confirmation:candidatePlan.token});
    }
    const outcomes=await Promise.all(competing.map(data=>dm.request.post("/api/dm/imports/apply",{headers:{Origin:origin},data})));
    expect(outcomes.map(r=>r.status()).sort()).toEqual([200,409]);
    const winner=outcomes.findIndex(r=>r.status()===200);
    const retry=await post("dm/imports/apply",competing[winner]);
    expect(retry.applicationId).toBeTruthy();
    await d.reload();
    await d.getByRole("button",{name:"Imports",exact:true}).click();
    await d.getByRole("button",{name:/Survey record 0/}).filter({hasText:"staged"}).first().click();
    await d.locator(".import-list li").first().getByRole("button").click();
    await d.getByRole("button",{name:"Compare changes"}).click();
    await expect(d.locator("#import-comparison")).toBeFocused();
    await d.locator(".import-workspace").screenshot({path:out+"/import-before-after.png"});
    await d.locator(".import-workspace").screenshot({path:out+"/import-conflict.png"});
    await d.getByRole("button",{name:"Refresh proposal against current version"}).click();
    await expect(d.getByText("Proposal refreshed. Review the new comparison before applying.")).toBeVisible();
    for(const width of [320,390,430,768,1440]) {
      await d.setViewportSize({width,height:900});
      if(width<=760) {
        await d.getByRole("button",{name:"Back to entries"}).click();
        await d.locator(".import-list li").first().getByRole("button").click();
      }
      expect(await d.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
      if(width===390) await d.locator(".import-workspace").screenshot({path:out+"/import-mobile-review.png"});
    }
    expect(staged.id).toBeTruthy();expect(first.id).not.toBe(other.id);
    await d.getByRole("button",{name:"Live desk"}).click();
    await d.getByLabel("Read-only player preview").selectOption("balasar");
    await expect(d.locator(".preview-window").getByRole("heading",{name:"Balasar’s Journal"})).toBeVisible();
    await shot(d,"dm-preview");
    await d.getByRole("button",{name:"Imports",exact:true}).click();
    await d.getByText("Campaign pack import",{exact:true}).click();
    const sessions=[81,82].map(session=>{
      const key="pack."+session;
      return {batch:{version:1,session,entries:[{sourceKey:key,kind:"session",title:"Survey "+session}]},
        guide:{version:1,session,audiences:{[key]:["balasar"]}}};
    });
    await d.getByLabel("Campaign pack JSON").setInputFiles({name:"pack.json",mimeType:"application/json",
      buffer:Buffer.from(JSON.stringify({version:1,sessions}))});
    const previewPack=d.getByRole("button",{name:"Stage privately and preview"});
    await previewPack.click();
    const summary=d.getByRole("region",{name:"Campaign visibility review"});
    await expect(summary.getByText("Balasar · 2 newly visible")).toBeVisible();
    await expect(summary.getByText("Grug · 0 newly visible")).toBeVisible();
    await summary.getByRole("button",{name:"Confirm campaign import"}).click();
    await expect(d.getByText("Applied 2 of 2 batches with pending changes.")).toBeVisible();
    await previewPack.click();
    await expect(summary.getByText("Balasar · 0 newly visible")).toBeVisible();
    await expect(summary.getByRole("button",{name:"Confirm campaign import"})).toBeDisabled();
  } finally {await Promise.allSettled([dm.close(),one.close(),two.close(),second.close()]);}
});
