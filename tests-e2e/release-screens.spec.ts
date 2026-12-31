import { test, expect } from "@playwright/test";
import { mkdirSync, readFileSync } from "node:fs";

const out=process.env.JOURNAL_RELEASE_SCREENSHOTS??"test-results/release-screens";
mkdirSync(out,{recursive:true});
const example=JSON.parse(readFileSync("public/examples/copper-crossing.json","utf8"));
const id="11111111-1111-4111-8111-111111111111";
const doc={parentId:null,kind:"thread",title:"The Copper Crossing",body:"The party crossed the bridge above the old quarry.",
  aliases:["Copper Bridge"],session:21,links:[],audience:{scope:"party",to:[]},published:true,archived:false,
  shareable:false,citation:"Synthetic session 21",note:"Review the bridge account."};
const catalog={items:[{id,revision:3,sourceKey:"copper-21.crossing",doc,hasAsset:false,assetAlt:null}],operations:{}};
const feed={character:"leafland",name:"Leafland",version:1,entries:[{
  id,parentId:null,kind:"thread",title:doc.title,body:doc.body,aliases:doc.aliases,session:21,links:[],
  revision:3,unread:false,canShare:false,assetAlt:null
}]};
const desk={items:[{id,revision:3,kind:"thread",title:doc.title,body:doc.body,audience:doc.audience,
  published:true,delivered:["leafland"],read:[]}],changes:[]};
const batch={id:"22222222-2222-4222-8222-222222222222",applied:false,rolledBack:false,
  diff:example.entries.map((e:{sourceKey:string;title:string})=>({key:e.sourceKey,title:e.title,id:null,revision:null,status:"pending"}))};

test("synthetic player screens, media and offline shell",async({browser})=>{
  const context=await browser.newContext({viewport:{width:390,height:844}});
  const page=await context.newPage();
  try {
    await page.goto("/");
    await page.getByRole("button",{name:/Leafland/}).click();
    await expect(page.getByRole("heading",{name:"Leafland’s Journal"})).toBeVisible();
    for(const width of [320,390,430,768,1280]) {
      await page.setViewportSize({width,height:844});
      for(const tab of ["Home","Threads","World","Journal","Library"]) {
        await page.getByRole("link",{name:tab,exact:true}).click();
        await expect(page.getByRole("link",{name:tab,exact:true})).toHaveAttribute("aria-current","page");
        expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
        if(width===390) await page.screenshot({path:out+"/player-"+tab.toLowerCase()+".png"});
      }
    }
    await page.setViewportSize({width:390,height:844});
    await page.getByRole("link",{name:"Threads",exact:true}).click();
    await page.getByRole("link",{name:/The Lost Expedition/}).click();
    await page.getByRole("button",{name:"View fullscreen"}).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.getByRole("dialog").getByRole("button",{name:"Zoom in"}).click();
    await page.screenshot({path:out+"/player-media.png"});
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const manifest=await (await context.request.get("/manifest.webmanifest")).json();
    expect(manifest.display).toBe("standalone");
    await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
    const cached=await page.evaluate(async()=>{
      const keys=await caches.keys();
      return (await Promise.all(keys.map(async k=>(await (await caches.open(k)).keys()).map(r=>new URL(r.url).pathname)))).flat();
    });
    expect(cached.every(p=>p==="/offline.html"||p.startsWith("/icons/"))).toBeTruthy();
    await context.setOffline(true);
    await page.goto("/");
    await expect(page.getByRole("heading",{name:"Connection unavailable"})).toBeVisible();
    await context.setOffline(false);
  } finally {await context.close();}
});

test("synthetic DM studio screen review with isolated API stubs",async({browser})=>{
  const context=await browser.newContext({viewport:{width:1440,height:1000}});
  const page=await context.newPage();
  try {
    // UI-only screenshots. The separate live suite exercises these routes on Supabase.
    let staged=false;
    await page.route("**/api/**",async route=>{
      const path=new URL(route.request().url()).pathname.slice(5);
      const response:Record<string,unknown>={
        session:{session:{role:"dm"},mode:"supabase"},"dm/desk":desk,"dm/catalog":catalog,
        "dm/preview/leafland":feed,"dm/characters":[],"dm/imports":staged?[batch]:[],
        "dm/imports/stage":batch,
        "dm/imports/details":example.entries.map((e:{sourceKey:string;title:string})=>({key:e.sourceKey,current:null,
          proposed:{...e,session:21,audience:{scope:"dm",to:[]},published:false,archived:false},dependencies:[]}))
      };
      if(path==="dm/imports/stage") staged=true;
      await route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(response[path]??{})});
    });
    await page.goto("/dm");
    await expect(page.getByRole("heading",{name:"Reveal or withdraw"})).toBeVisible();
    await expect(page.locator(".preview-window").getByRole("heading",{name:"Leafland’s Journal"})).toBeVisible();
    await page.screenshot({path:out+"/dm-live.png"});
    await page.getByRole("button",{name:"Entries",exact:true}).click();
    await page.getByRole("button",{name:/The Copper Crossing/}).click();
    await expect(page.getByLabel("Player text")).toHaveValue(doc.body);
    await page.screenshot({path:out+"/dm-editor.png"});
    await page.getByRole("button",{name:"Imports",exact:true}).click();
    await page.getByLabel("Batch JSON").fill(JSON.stringify(example));
    await page.getByRole("button",{name:"Validate and stage"}).click();
    await expect(page.getByRole("heading",{name:"Review differences"})).toBeVisible();
    await page.screenshot({path:out+"/dm-imports.png"});
    await page.setViewportSize({width:390,height:844});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
  } finally {await context.close();}
});

test("DM editor reviews a character-specific observation before saving",async({browser})=>{
  const context=await browser.newContext({viewport:{width:1440,height:1000}});
  context.setDefaultTimeout(10000);
  const page=await context.newPage();
  let saved:unknown=null;
  try {
    await page.route("**/api/**",async route=>{
      const path=new URL(route.request().url()).pathname.slice(5);
      let data:unknown=undefined;
      if(path==="dm/documents") {saved=route.request().postDataJSON();data={id};}
      else if(path==="dm/catalog") data=saved?{items:[{id,revision:1,sourceKey:"manual:test",
        doc:(saved as {doc:unknown}).doc,hasAsset:false,assetAlt:null}],operations:{}}:catalog;
      else data=({session:{session:{role:"dm"},mode:"supabase"},"dm/desk":desk,
        "dm/preview/leafland":feed,"dm/characters":[]})[path]??{};
      await route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(data)});
    });
    await page.goto("/dm");
    await page.getByRole("button",{name:"Entries",exact:true}).click();
    await page.getByRole("button",{name:"New entry"}).click();
    await page.getByLabel("Title",{exact:true}).fill("Synthetic private letter");
    await page.getByLabel("Player text").fill("A copper seal.");
    await page.getByLabel("Audience",{exact:true}).selectOption("selected");
    await page.getByLabel("Balasar",{exact:true}).check();
    await page.getByLabel("Published",{exact:true}).check();
    await page.getByRole("button",{name:"Review save"}).click();
    await page.getByRole("button",{name:"Confirm save"}).click();
    await expect(page.getByText("Entry saved.")).toBeVisible();
    expect(saved).toMatchObject({doc:{title:"Synthetic private letter",audience:{scope:"selected",to:["balasar"]},published:true}});
  } finally {await context.close();}
});
