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
    const stale=await dm.request.post("/api/dm/documents",{headers:{Origin:origin},data:{
      requestId:randomUUID(),id:entry.id,revision:entry.revision,doc:entry.doc}});
    expect(stale.status()).toBe(409);
    await d.getByRole("button",{name:"Imports",exact:true}).click();
    await expect(d.getByRole("heading",{name:"Reviewed imports"})).toBeVisible();
    const example=await (await dm.request.get("/examples/copper-crossing.json")).text();
    await d.getByLabel("Batch JSON").fill(example);
    await d.getByRole("button",{name:"Validate and stage"}).click();
    await expect(d.getByRole("heading",{name:"Review differences"})).toBeVisible();
    await shot(d,"dm-imports",true);
    await d.getByRole("checkbox").first().check();
    // Select the full synthetic batch, including linked entries.
    for(const checkbox of await d.locator(".diff-list input[type=checkbox]").all()) await checkbox.check();
    await d.getByLabel("Publish selected entries immediately").check();
    await d.getByLabel("Audience",{exact:true}).selectOption("party");
    await d.getByRole("button",{name:"Review import"}).click();
    await d.getByRole("button",{name:"Confirm import"}).click();
    await expect(d.getByText("Selected entries applied.")).toBeVisible();
    await a.getByRole("link",{name:"Threads",exact:true}).click();
    await expect(a.getByRole("link",{name:/The Copper Crossing/})).toBeVisible({timeout:30000});
    await b.getByRole("link",{name:"Threads",exact:true}).click();
    await expect(b.getByRole("link",{name:/The Copper Crossing/})).toBeVisible({timeout:30000});
    await d.getByRole("button",{name:"Validate and stage"}).click();
    await expect(d.getByText(/duplicate/).first()).toBeVisible();
    d.once("dialog",dialog=>dialog.accept());
    await d.getByRole("button",{name:"Roll back batch"}).click();
    await expect(d.getByText("Batch rolled back.")).toBeVisible();
    await expect(a.getByRole("link",{name:/The Copper Crossing/})).toHaveCount(0,{timeout:30000});
    await d.getByRole("button",{name:"Live desk"}).click();
    await d.getByLabel("Read-only player preview").selectOption("balasar");
    await expect(d.locator(".preview-window").getByRole("heading",{name:"Balasar’s Journal"})).toBeVisible();
    await shot(d,"dm-preview");
  } finally {await Promise.allSettled([dm.close(),one.close(),two.close(),second.close()]);}
});
