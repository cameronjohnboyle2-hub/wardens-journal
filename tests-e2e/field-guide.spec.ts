import { expect, test } from "@playwright/test";

test("a player can follow a known lead to evidence and retain private context", async ({page}, info) => {
  await page.route("**/api/journal", async route => {
    const response=await route.fetch();
    if (!response.ok()) return route.fulfill({response});
    const feed=await response.json();
    const base={...feed.entries[0],parentId:null,session:17,sessionTitle:null,aliases:[],links:[],unread:false,hasFile:false,canShare:false};
    feed.entries=[
      {...base,id:"ferry",kind:"handout",title:"The ferry manifest",aliases:["Available lead","Register"],body:"The cargo went to the south quay. The duplicate is held at Oak Mill.",links:["wax","lost","absent"]},
      {...base,id:"lost",kind:"thread",title:"Missing cargo",aliases:["Investigation"],body:"Three crates never reached the mill."},
      {...base,id:"wax",kind:"fact",title:"Broken seal",body:"One crate carried blue wax.",session:4},
      {...base,id:"past",kind:"memory",title:"The crossing",body:"The ferry bell rang twice.",aliases:["Personal history"]},
      {...base,id:"old",kind:"thread",title:"A closed account",body:"The merchant was paid."},
      {...base,id:"summary",kind:"session",title:"At the ford",body:"The ford was flooded."}
    ];
    return route.fulfill({response,json:feed});
  });
  await page.goto("/");
  await page.getByRole("button",{name:/Leafland/}).click();
  await expect(page.getByRole("heading",{name:/Available leads/i})).toBeVisible();
  await expect(page.getByText(/duplicate is held at Oak Mill/).first()).toBeVisible();
  await expect(page.getByText("The crossing",{exact:true}).first()).toBeVisible();
  await expect(page.getByText("A closed account")).not.toBeVisible();
  for (const width of [390,1366]) {
    await page.setViewportSize({width,height:800});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
    if(process.env.JOURNAL_PLAYER_SCREENSHOTS) await page.screenshot({path:process.env.JOURNAL_PLAYER_SCREENSHOTS+"/guide-"+width+".png",fullPage:true});
    await info.attach("field-guide-"+width,{body:await page.screenshot({fullPage:true}),contentType:"image/png"});
  }
  await page.getByRole("link",{name:/The ferry manifest/}).first().click();
  await expect(page.getByRole("heading",{name:"The ferry manifest"})).toBeVisible();
  await expect(page.getByText(/Also known as Register/)).toBeVisible();
  await expect(page.getByText(/absent/)).toHaveCount(0);
  await page.getByRole("link",{name:/Broken seal/}).first().click();
  await expect(page.getByRole("heading",{name:"Broken seal"})).toBeVisible();
  await page.getByRole("link",{name:"Threads",exact:true}).click();
  await expect(page.getByRole("link",{name:/The ferry manifest/}).first()).toBeVisible();
  await expect(page.getByRole("link",{name:/Missing cargo/}).first()).toBeVisible();
});
