import { mkdirSync } from "node:fs";
import { test, expect, type Page, type Locator } from "@playwright/test";

const screenshotDir = process.env.JOURNAL_SCREENSHOTS || "test-results/screenshots";
mkdirSync(screenshotDir, { recursive: true });
const people = ["Leafland", "Grug", "Galador", "Balasar"] as const;
async function choose(page: Page, name: string) {
  await page.goto("/");
  await page.getByRole("button", {name: new RegExp(name)}).click();
  await expect(page.getByRole("heading", {name: name+"’s Journal"})).toBeVisible();
}
async function checkToolbar(toolbar: Locator, heading: Locator) {
  const back=toolbar.getByRole("button",{name:"Back"});
  const search=toolbar.getByRole("button",{name:"Search journal"});
  const [t,b,s,h] = await Promise.all([toolbar.boundingBox(),back.boundingBox(),search.boundingBox(),heading.boundingBox()]);
  expect(t && b && s && h).toBeTruthy();
  if (!t || !b || !s || !h) throw new Error("Missing layout bounds");
  expect(await toolbar.evaluate(el=>getComputedStyle(el).display)).toBe("flex");
  expect(b.width).toBeGreaterThanOrEqual(44);
  expect(b.height).toBeGreaterThanOrEqual(44);
  expect(s.width).toBeGreaterThanOrEqual(44);
  expect(s.height).toBeGreaterThanOrEqual(44);
  expect(b.x).toBeGreaterThanOrEqual(t.x);
  expect(s.x+s.width).toBeLessThanOrEqual(t.x+t.width+1);
  expect(s.x).toBeGreaterThan(b.x+b.width);
  expect(h.y).toBeGreaterThanOrEqual(t.y+t.height+8);
}
async function noDmControls(page: Page) {
  const controls=await page.locator("a[href], button, input, select, [tabindex]").evaluateAll(elements=>
    elements.filter(e=>e instanceof HTMLElement && e.tabIndex>=0 && !e.hasAttribute("disabled") && e.getClientRects().length)
      .map(e=>({text:e.getAttribute("aria-label") || e.textContent || "", href:e.getAttribute("href") || ""})));
  expect(controls.filter(c=>/\/dm(?:\/|$)|\bDM\b|dungeon master/i.test(c.href+" "+c.text))).toEqual([]);
  for (let i=0; i<controls.length+2; i++) {
    await page.keyboard.press("Tab");
    const active=await page.evaluate(()=>{
      const e=document.activeElement;
      return (e?.getAttribute("href") || "")+" "+(e?.getAttribute("aria-label") || e?.textContent || "");
    });
    expect(active).not.toMatch(/\/dm(?:\/|$)|\bDM\b|dungeon master/i);
  }
}
test("toolbar stays clear at phone widths and enlarged text", async ({browser})=>{
  const context=await browser.newContext({viewport:{width:390,height:844}});
  const page=await context.newPage();
  try {
    await choose(page,"Leafland");
    await page.getByRole("link",{name:"Threads",exact:true}).click();
    await page.getByRole("link",{name:/The Lost Expedition/}).click();
    const heading=page.getByRole("heading",{name:"The Lost Expedition"});
    await expect(heading).toBeVisible();
    for (const width of [320,390,430]) {
      await page.setViewportSize({width,height:844});
      for (const fontSize of ["100%","200%"]) {
        await page.evaluate(size=>{document.documentElement.style.fontSize=size;},fontSize);
        await checkToolbar(page.locator(".toolbar"),heading);
        // Stress wrapping with a long synthetic heading without changing the fixture.
        await heading.evaluate(el=>{el.textContent="The Lost Expedition Beyond the Northern Mountain Pass";});
        await checkToolbar(page.locator(".toolbar"),page.getByRole("heading",{name:/Beyond the Northern/}));
        expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
        await page.getByRole("heading",{name:/Beyond the Northern/}).evaluate(el=>{el.textContent="The Lost Expedition";});
      }
    }
    await page.evaluate(()=>{document.documentElement.style.fontSize="";});
    const search=page.getByRole("button",{name:"Search journal"});
    await page.getByRole("button",{name:"Back"}).focus();
    await page.keyboard.press("Tab");
    await expect(search).toBeFocused();
    expect(await search.evaluate(el=>getComputedStyle(el).outlineStyle)).not.toBe("none");
    await search.click();
    await page.getByRole("searchbox").fill(" Boston ");
    await expect(page.getByRole("link",{name:/Boris/}).first()).toBeVisible();
    await page.getByRole("link",{name:/Boris/}).first().click();
    await expect(page.getByRole("heading",{name:"Boris"})).toBeVisible();
    await page.getByRole("button",{name:"Back"}).click();
    await expect(page.getByRole("searchbox")).toHaveValue(" Boston ");
    await page.getByRole("button",{name:"Back"}).click();
    await expect(page.getByRole("heading",{name:"The Lost Expedition"})).toBeVisible();
  } finally { await context.close(); }
});
test("Back restores the thread list scroll and focus", async ({browser})=>{
  const context=await browser.newContext({viewport:{width:390,height:400}});
  const page=await context.newPage();
  try {
    await choose(page,"Leafland");
    await page.getByRole("link",{name:"Threads",exact:true}).click();
    const row=page.getByRole("link",{name:/The Lantern Maker/});
    await row.scrollIntoViewIfNeeded();
    await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
    const y=await page.evaluate(()=>scrollY);
    expect(y).toBeGreaterThan(0);
    await row.click();
    await expect(page.getByRole("heading",{name:"The Lantern Maker"})).toBeVisible();
    await page.getByRole("button",{name:"Back"}).click();
    await expect(row).toBeFocused();
    await expect.poll(()=>page.evaluate(()=>scrollY)).toBeGreaterThanOrEqual(y-2);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
  } finally { await context.close(); }
});
test("chooser and player keyboard navigation omit DM controls", async ({browser})=>{
  const context=await browser.newContext();
  const page=await context.newPage();
  try {
    await page.goto("/");
    await expect(page.getByText(/Synthetic content/)).toBeVisible();
    await noDmControls(page);
    await page.getByRole("button",{name:/Leafland/}).click();
    await expect(page.getByRole("heading",{name:"Leafland’s Journal"})).toBeVisible();
    for (const tab of ["Home","Threads","World","Journal","Library"]) {
      await page.getByRole("link",{name:tab,exact:true}).click();
      await expect(page.getByRole("link",{name:tab,exact:true})).toHaveAttribute("aria-current","page");
      await noDmControls(page);
    }
    await page.getByRole("link",{name:"Threads",exact:true}).click();
    await page.getByRole("link",{name:/The Lost Expedition/}).click();
    await expect(page.getByRole("button",{name:"Share with party"}).first()).toBeVisible();
    await noDmControls(page);
    expect((await context.request.get("/api/dm/desk")).status()).toBe(401);
    expect((await context.request.get("/api/dm/preview/leafland")).status()).toBe(401);
    const denied=await context.request.post("/api/dm/changes",{data:{action:"undo",changeId:"none"},headers:{Origin:"http://127.0.0.1:3210"}});
    expect(denied.status()).toBe(401);
    await page.getByRole("button",{name:"Switch character"}).click();
    await expect(page.getByRole("heading",{name:"The Warden’s Journal"})).toBeVisible();
    await noDmControls(page);
  } finally { await context.close(); }
});
test("DM preview shares layout and never reads or shares", async ({browser})=>{
  const context=await browser.newContext({viewport:{width:390,height:844}});
  const page=await context.newPage();
  const mutations: string[]=[];
  page.on("request",r=>{if (/\/api\/items\/.*\/(read|share)$/.test(r.url())) mutations.push(r.url());});
  try {
    await page.goto("/dm");
    await page.getByRole("button",{name:"Open local DM session"}).click();
    const preview=page.locator(".preview-window");
    await expect(preview.getByRole("heading",{name:"Leafland’s Journal"})).toBeVisible();
    const before=await (await context.request.get("/api/dm/desk")).json();
    await preview.getByRole("link",{name:"Threads",exact:true}).click();
    await preview.getByRole("link",{name:/The Lost Expedition/}).click();
    await checkToolbar(preview.locator(".toolbar"),preview.getByRole("heading",{name:"The Lost Expedition"}));
    await expect(preview.getByRole("button",{name:"Share with party"})).toHaveCount(0);
    await preview.getByRole("button",{name:"Search journal"}).click();
    await preview.getByRole("searchbox").fill("Boston");
    await preview.getByRole("link",{name:/Boris/}).first().click();
    await expect(preview.getByRole("heading",{name:"Boris"})).toBeVisible();
    await preview.getByRole("button",{name:"Back"}).click();
    await expect(preview.getByRole("searchbox")).toHaveValue("Boston");
    const after=await (await context.request.get("/api/dm/desk")).json();
    expect(after).toEqual(before);
    expect(mutations).toEqual([]);
  } finally { await context.close(); }
});
test("portraits follow the selected character and handle a missing image", async ({browser})=>{
  const context=await browser.newContext({viewport:{width:390,height:844}});
  const page=await context.newPage();
  try {
    for (const name of people) {
      if (name===people[0]) await choose(page,name);
      else {
        await page.getByRole("button",{name:"Switch character"}).click();
        await page.getByRole("button",{name:new RegExp(name)}).click();
        await expect(page.getByRole("heading",{name:name+"’s Journal"})).toBeVisible();
      }
      await expect(page.locator(".journal-frame")).toHaveClass(new RegExp("theme-"+name.toLowerCase()));
      const img=page.locator(".painted-hero");
      await expect(img).toHaveAttribute("src",new RegExp(name.toLowerCase()+"-field\\.webp"));
      await img.evaluate((el: HTMLImageElement)=>el.decode());
      await page.getByRole("link",{name:"Threads",exact:true}).click();
      await page.getByRole("link",{name:/The Lost Expedition/}).click();
      if (name==="Leafland") await expect(page.getByText(/silver fern/)).toBeVisible();
      if (name==="Grug") await expect(page.getByText(/Two sets of tracks/)).toBeVisible();
      await page.getByRole("link",{name:"Home",exact:true}).click();
    }
    await page.route("**/art/grug-field.webp",r=>r.abort());
    await page.getByRole("button",{name:"Switch character"}).click();
    await page.getByRole("button",{name:/Grug/}).click();
    await expect(page.getByRole("img",{name:/Provisional watercolor portrait of Grug/})).toBeVisible();
    await expect(page.getByText("Portrait unavailable")).toBeVisible();
  } finally { await context.close(); }
});
for (const name of people) {
  test("capture "+name+" journal screens", async ({browser})=>{
    const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:1});
    const page=await context.newPage();
    try {
      await page.goto("/");
      await expect(page.getByRole("button",{name:/Leafland/})).toBeVisible();
      if(name==="Leafland") await page.screenshot({path:screenshotDir+"/chooser.png"});
      await page.getByRole("button",{name:new RegExp(name)}).click();
      await expect(page.getByRole("heading",{name:name+"’s Journal"})).toBeVisible();
      await page.locator(".painted-hero").evaluate((el: HTMLImageElement)=>el.decode());
      await page.screenshot({path:screenshotDir+"/"+name.toLowerCase()+"-home.png"});
      await page.getByRole("link",{name:"Threads",exact:true}).click();
      await expect(page.getByRole("heading",{name:"Threads",exact:true})).toBeVisible();
      await page.screenshot({path:screenshotDir+"/"+name.toLowerCase()+"-threads.png"});
      await page.getByRole("link",{name:/The Lost Expedition/}).click();
      await expect(page.getByRole("heading",{name:"The Lost Expedition"})).toBeVisible();
      await page.screenshot({path:screenshotDir+"/"+name.toLowerCase()+"-detail.png"});
    } finally { await context.close(); }
  });
}
test("binding stays decorative on short and long pages and in preview", async ({browser})=>{
  const context=await browser.newContext({viewport:{width:390,height:844}});
  const page=await context.newPage();
  try {
    await choose(page,"Leafland");
    for (const width of [320,390,430]) {
      await page.setViewportSize({width,height:844});
      const spine=page.locator(".spine");
      await expect(spine).toHaveAttribute("aria-hidden","true");
      const style=await spine.evaluate(el=>{
        const s=getComputedStyle(el);
        return {width:el.getBoundingClientRect().width, pointer:s.pointerEvents, repeat:s.backgroundRepeat};
      });
      expect(style.width).toBe(width===320 ? 21 : 27);
      expect(style.pointer).toBe("none");
      expect(style.repeat).toContain("repeat-y");
      await page.getByRole("link",{name:"Library",exact:true}).click();
      await page.getByRole("link",{name:/A long road/i}).click();
      const chapter=page.locator(".chapter-body");
      await expect(chapter).toBeVisible();
      await chapter.evaluate(el=>{el.textContent=(el.textContent+" ").repeat(100);});
      await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
      const footer=await page.locator(".journal-footer").boundingBox();
      const bar=await page.locator(".tab-bar").boundingBox();
      expect(footer && bar).toBeTruthy();
      if (footer && bar) expect(footer.y+footer.height).toBeLessThanOrEqual(bar.y+1);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
      await page.getByRole("link",{name:"Home",exact:true}).click();
    }
    await page.goto("/dm");
    await page.getByRole("button",{name:"Open local DM session"}).click();
    const preview=page.locator(".preview-window");
    await expect(preview.getByRole("heading",{name:"Leafland’s Journal"})).toBeVisible();
    await expect(preview.locator(".spine")).toHaveAttribute("aria-hidden","true");
    expect(await preview.locator(".spine").evaluate(el=>getComputedStyle(el).pointerEvents)).toBe("none");
    expect(await preview.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBeTruthy();
  } finally { await context.close(); }
});
