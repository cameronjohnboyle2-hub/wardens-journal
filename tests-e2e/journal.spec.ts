import { mkdirSync } from "node:fs";
import { test, expect, type BrowserContext, type Page } from "@playwright/test";
const screenshotDir = process.env.JOURNAL_SCREENSHOTS || "test-results/screenshots";
mkdirSync(screenshotDir, { recursive: true });
const origin = "http://127.0.0.1:3210";
async function post(context: BrowserContext, path: string, data: object) {
  return context.request.post(origin+"/api/"+path, { data, headers: { Origin: origin } });
}
async function choose(page: Page, name: string) {
  await page.goto("/");
  await page.getByRole("button",{name:new RegExp(name)}).click();
  await expect(page.getByRole("heading",{name:name+"’s Journal"})).toBeVisible();
}
test("two players and the DM can reveal, inspect and withdraw", async ({ browser }) => {
  const leaf = await browser.newContext({viewport:{width:390,height:844}});
  const grug = await browser.newContext({viewport:{width:390,height:844}});
  const dm = await browser.newContext({viewport:{width:1150,height:900}});
  const lp=await leaf.newPage(), gp=await grug.newPage(), dp=await dm.newPage();
  try {
    await choose(lp,"Leafland"); await choose(gp,"Grug");
    await lp.screenshot({path:screenshotDir+"/home.png"});
    await lp.getByRole("link",{name:"Threads",exact:true}).click();
    await gp.getByRole("link",{name:"Threads",exact:true}).click();
    await expect(lp.getByRole("heading",{name:"Threads",exact:true})).toBeVisible();
    await lp.screenshot({path:screenshotDir+"/threads.png"});
    await lp.getByRole("link",{name:/The Lost Expedition/}).click();
    await gp.getByRole("link",{name:/The Lost Expedition/}).click();
    await expect(lp.getByText("Leafland noticed a silver fern by the spring.")).toBeVisible();
    await expect(gp.getByText("Two sets of tracks crossed the snow.")).toBeVisible();
    await expect(gp.getByText(/silver fern/)).toHaveCount(0);
    await lp.screenshot({path:screenshotDir+"/detail.png"});
    for (const p of [lp,gp]) {
      await p.getByRole("button",{name:"Search journal"}).click();
      await p.getByRole("searchbox").fill(" Boston ");
      await expect(p.getByRole("link",{name:/Boris/}).first()).toBeVisible();
      await p.getByRole("link",{name:/Boris/}).first().click();
      await expect(p.getByRole("heading",{name:"Boris"})).toBeVisible();
      await p.getByRole("button",{name:"Back"}).click();
      await expect(p.getByRole("searchbox")).toHaveValue(" Boston ");
      await p.getByRole("button",{name:"Back"}).click();
      await expect(p.getByRole("heading",{name:"The Lost Expedition"})).toBeVisible();
    }
    await dp.goto("/dm"); await dp.getByRole("button",{name:"Open local DM session"}).click();
    await expect(dp.getByRole("heading",{name:"Reveal or withdraw"})).toBeVisible();
    await expect(dp.getByRole("heading",{name:"Leafland’s Journal"})).toBeVisible();
    await dp.screenshot({path:screenshotDir+"/dm-preview.png",fullPage:true});
    const gBefore=await (await grug.request.get(origin+"/api/journal")).json();
    const lBefore=await (await leaf.request.get(origin+"/api/journal")).json();
    await dp.getByRole("button",{name:"Review change"}).click();
    await expect(dp.getByText("Recipients",{exact:true})).toBeVisible();
    await dp.getByRole("button",{name:"Confirm change"}).click();
    await expect(lp.getByRole("link",{name:"Yarrack’s Map",exact:true})).toBeVisible({timeout:10000});
    await expect(gp.getByRole("link",{name:/Yarrack’s Map/})).toHaveCount(0);
    const gAfter=await (await grug.request.get(origin+"/api/journal")).json();
    const lAfter=await (await leaf.request.get(origin+"/api/journal")).json();
    expect(gAfter.version).toBe(gBefore.version);
    expect(lAfter.version).toBeGreaterThan(lBefore.version);
    expect(JSON.stringify(gAfter)).not.toMatch(/Yarrack|North door|silver fern/i);
    await lp.getByRole("link",{name:"Yarrack’s Map",exact:true}).click();
    await expect(lp.getByRole("heading",{name:"Yarrack’s Map"})).toBeVisible();
    await expect(dp.locator(".delivery dd").last()).toHaveText("Leafland", {timeout:10000});
    await lp.getByRole("button",{name:"Zoom in"}).click();
    await expect(lp.getByRole("listitem").filter({hasText:"North door"})).toBeVisible();
    await dp.getByRole("button",{name:"Undo change"}).first().click();
    await expect(lp.getByText("This entry is unavailable.")).toBeVisible({timeout:10000});
    await lp.getByRole("button",{name:"Search journal"}).click();
    await lp.getByRole("searchbox").fill("Yarrack");
    await expect(lp.getByText("No matches in your journal.")).toBeVisible();
    const lWithdrawn=await (await leaf.request.get(origin+"/api/journal")).json();
    expect(JSON.stringify(lWithdrawn)).not.toMatch(/Yarrack|North door/i);
  } finally { await Promise.all([leaf.close(),grug.close(),dm.close()]); }
});
test("HTTP boundary, preview, sharing and conflicts", async ({ browser }) => {
  const p=await browser.newContext(), d=await browser.newContext(), g=await browser.newContext();
  try {
    expect((await p.request.get(origin+"/api/journal")).status()).toBe(401);
    expect((await post(p,"unlock",{role:"player",character:"leafland"})).ok()).toBeTruthy();
    expect((await post(g,"unlock",{role:"player",character:"grug"})).ok()).toBeTruthy();
    expect((await p.request.get(origin+"/api/dm/preview/grug")).status()).toBe(401);
    expect((await p.request.post(origin+"/api/items/note/share",{data:{revision:1},headers:{Origin:"http://example.com"}})).status()).toBe(403);
    const hidden=await post(g,"items/note/read",{revision:1});
    const unknown=await post(g,"items/unknown/read",{revision:1});
    expect(hidden.status()).toBe(404); expect(await hidden.json()).toEqual(await unknown.json());
    expect((await post(g,"items/note/share",{revision:1})).status()).toBe(404);
    const search=await (await post(g,"search",{query:" Boston "})).json();
    expect(search.entries[0].title).toBe("Boris");
    expect((await post(d,"unlock",{role:"dm"})).ok()).toBeTruthy();
    const before=await (await p.request.get(origin+"/api/journal")).json();
    const preview=await (await d.request.get(origin+"/api/dm/preview/leafland")).json();
    expect(preview).toEqual(before);
    expect((await post(p,"items/note/share",{revision:1})).ok()).toBeTruthy();
    const shared=await (await g.request.get(origin+"/api/journal")).json();
    expect(shared.entries.some((e:{id:string})=>e.id==="note")).toBeTruthy();
    expect(shared.entries.some((e:{id:string})=>e.id==="pair")).toBeTruthy();
    expect((await post(p,"items/note/share",{revision:1})).status()).toBe(409);
    const desk=await (await d.request.get(origin+"/api/dm/desk")).json();
    expect((await post(d,"dm/changes",{action:"undo",changeId:desk.changes[0].id})).ok()).toBeTruthy();
    expect((await post(d,"dm/changes",{action:"undo",changeId:desk.changes[0].id})).status()).toBe(409);
    await post(p,"logout",{});
    expect((await p.request.get(origin+"/api/journal")).status()).toBe(401);
  } finally { await Promise.all([p.close(),d.close(),g.close()]); }
});
test("mobile tabs fit and switching clears the journal", async ({ browser }) => {
  const context=await browser.newContext({viewport:{width:320,height:720}});
  const page=await context.newPage();
  try {
    await choose(page,"Galador");
    await expect(page.getByRole("link",{name:/The Bank Receipt/})).toHaveCount(0);
    for (const width of [320,390,430]) {
      await page.setViewportSize({width,height:760});
      for (const tab of ["Home","Threads","World","Journal","Library"]) {
        await page.getByRole("link",{name:tab,exact:true}).click();
        await expect(page.getByRole("link",{name:tab,exact:true})).toHaveAttribute("aria-current","page");
        expect(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
      }
    }
    await page.evaluate(()=>{document.documentElement.style.fontSize="200%";});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
    await page.evaluate(()=>{document.documentElement.style.fontSize="";});
    await page.getByRole("button",{name:"Switch character"}).click();
    await expect(page.getByRole("heading",{name:"The Warden’s Journal"})).toBeVisible();
    await page.getByRole("button",{name:/Grug/}).click();
    await expect(page.getByRole("heading",{name:"Grug’s Journal"})).toBeVisible();
  } finally { await context.close(); }
});
test("reconnect, character switch and sharing preserve separate knowledge", async ({ browser }) => {
  const leaf=await browser.newContext(), other=await browser.newContext(), dm=await browser.newContext();
  const lp=await leaf.newPage(), op=await other.newPage(), dp=await dm.newPage();
  try {
    await choose(lp,"Leafland"); await choose(op,"Grug");
    await dp.goto("/dm"); await dp.getByRole("button",{name:"Open local DM session"}).click();
    await expect(dp.getByRole("heading",{name:"Reveal or withdraw"})).toBeVisible();
    await lp.getByRole("link",{name:"The Lost Expedition",exact:true}).click();
    await expect(lp.getByText("Leafland noticed a silver fern by the spring.")).toBeVisible();
    await leaf.setOffline(true);
    await dp.getByRole("button",{name:"Review change"}).click();
    await dp.getByRole("button",{name:"Confirm change"}).click();
    await leaf.setOffline(false);
    await expect(lp.getByRole("link",{name:"Yarrack’s Map",exact:true})).toBeVisible({timeout:10000});
    await dp.getByRole("button",{name:"Undo change"}).first().click();
    await expect(lp.getByRole("link",{name:"Yarrack’s Map",exact:true})).toHaveCount(0,{timeout:10000});
    await op.getByRole("button",{name:"Switch character"}).click();
    await op.getByRole("button",{name:/Galador/}).click();
    await expect(op.getByRole("heading",{name:"Galador’s Journal"})).toBeVisible();
    await op.getByRole("link",{name:"Threads",exact:true}).click();
    await op.getByRole("link",{name:/The Lost Expedition/}).click();
    await expect(op.getByText(/silver fern/)).toHaveCount(0);
    await lp.getByRole("button",{name:"Share with party"}).click();
    await lp.getByRole("button",{name:"Confirm share"}).click();
    await expect(op.getByText("Leafland noticed a silver fern by the spring.")).toBeVisible({timeout:10000});
    await expect(op.getByText("Two sets of tracks crossed the snow.")).toHaveCount(0);
    await dp.reload();
    await dp.getByRole("button",{name:"Undo change"}).first().click();
    await expect(op.getByText(/silver fern/)).toHaveCount(0,{timeout:10000});
  } finally { await Promise.all([leaf.close(),other.close(),dm.close()]); }
});
