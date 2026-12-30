const assert=require("node:assert/strict");
const {chromium}=require("playwright");
const http=require("node:http");
const fs=require("node:fs");
const path=require("node:path");
const root=path.resolve(__dirname,"..");
const server=http.createServer((req,res)=>{
  const file=path.resolve(root,"."+req.url);
  if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return res.writeHead(404).end();
  res.setHeader("Content-Type",file.endsWith(".mjs")?"text/javascript":file.endsWith(".css")?"text/css":"text/html");
  res.end(fs.readFileSync(file));
});
(async()=>{
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium",headless:true,args:["--no-sandbox"]});
  try{
    const page=await browser.newPage({viewport:{width:1000,height:720}});
    const errors=[];page.on("pageerror",e=>errors.push(e.message));
    await page.goto("http://127.0.0.1:"+server.address().port+"/tests/smoke.html");await page.waitForFunction(()=>window.ready);
    const hud=page.locator("#npc-combat-hud");assert.equal(await hud.count(),0);
    await page.evaluate(()=>testState.bindings.editHUD.onDown());
    await hud.waitFor({state:"visible"});
    assert.equal(await page.locator(".nch-add").count(),1);
    const drop=async(id,target=".nch-add")=>page.evaluate(({id,target})=>{
      const dt=new DataTransfer();dt.setData("text/plain",JSON.stringify({type:"Item",uuid:testState.synthetic.items.get(id).uuid}));
      document.querySelector(target).dispatchEvent(new DragEvent("drop",{dataTransfer:dt,bubbles:true,cancelable:true}));
    },{id,target});
    await drop("i1");await page.waitForFunction(()=>testState.base.flags.pins?.length===1);
    await drop("i2");await page.waitForFunction(()=>testState.base.flags.pins?.length===2);
    // Drag the second pin before the first.
    await page.evaluate(()=>{
      const slots=document.querySelectorAll(".nch-slot");
      const dt=new DataTransfer();
      slots[1].querySelector("button").dispatchEvent(new DragEvent("dragstart",{dataTransfer:dt,bubbles:true,cancelable:true}));
      slots[0].dispatchEvent(new DragEvent("drop",{dataTransfer:dt,bubbles:true,cancelable:true}));
    });
    await page.waitForFunction(()=>testState.base.flags.pins[0].itemId==="i2");
    await page.getByRole("button",{name:"Finish configuration"}).click();
    assert.equal(await page.locator(".nch-add").count(),0);
    await page.getByRole("button",{name:"Strike",exact:true}).click();
    await page.waitForFunction(()=>used.length===1);
    assert.deepEqual(await page.evaluate(()=>used),[["Scene.s.Token.t.Actor.base","i1","ai1"]]);
    await page.waitForFunction(()=>document.querySelector('[aria-label="Strike"] .nch-counter')?.textContent==="1/3");
    const first=await hud.boundingBox();
    await page.evaluate(()=>{testState.t.center.x+=60;Hooks.fire("canvasPan")});
    await page.waitForTimeout(100);
    const second=await hud.boundingBox();assert.ok(Math.abs(second.x-first.x-60)<2);
    await page.evaluate(()=>{canvas.tokens.controlled=[testState.p];Hooks.fire("controlToken")});
    await hud.waitFor({state:"hidden"});
    await page.evaluate(()=>{canvas.tokens.controlled=[testState.t,testState.p];Hooks.fire("controlToken")});
    assert.equal(await hud.isVisible(),false);
    await page.evaluate(()=>{canvas.tokens.controlled=[testState.t];Hooks.fire("controlToken")});
    await hud.waitFor({state:"visible"});
    await page.getByRole("button",{name:"Edit NPC Combat HUD"}).click();
    await page.getByRole("button",{name:"Remove Command"}).click();
    await page.waitForFunction(()=>testState.base.flags.pins.length===1);
    await page.getByRole("button",{name:"Remove Strike"}).click();
    await page.waitForFunction(()=>testState.base.flags.pins.length===0);
    await page.getByRole("button",{name:"Finish configuration"}).click();
    await hud.waitFor({state:"hidden"});
    assert.deepEqual(errors,[]);
    console.log("PASS browser smoke: empty default, edit mode, native drag payload, reorder, synthetic activity execution, resource update, position tracking, PC and multi-select exclusion, remove pins, empty hide.");
  }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1});
