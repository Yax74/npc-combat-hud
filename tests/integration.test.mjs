/** Simulated DOM + Foundry hook integration; no real Foundry/PIXI runtime. */
import {test} from "node:test";
import assert from "node:assert/strict";
class Element {
  constructor(tag){this.tagName=tag;this.children=[];this.events={};this.hidden=false;this.attributes={};this.dataset={};this.className="";
    this.style={setProperty(k,v){this[k]=v}};this.offsetWidth=140;this.offsetHeight=60;
    this.classList={add:c=>{if(!this.className.split(" ").includes(c))this.className+=" "+c},remove:c=>{this.className=this.className.split(" ").filter(x=>x!==c).join(" ")}};}
  append(n){n.parent=this;this.children.push(n);}
  replaceChildren(){this.children=[];}
  remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);}
  setAttribute(k,v){this.attributes[k]=v;}
  removeAttribute(k){delete this.attributes[k]; if(k==="title") delete this.title;}
  get isConnected(){return [...root.walk()].includes(this);}
  addEventListener(k,f){(this.events[k]??=[]).push(f);}
  dispatch(k,extra={}){const ev={preventDefault(){},stopPropagation(){},...extra};for(const f of this.events[k]??[])f(ev);}
  *walk(){yield this;for(const n of this.children)yield* n.walk();}
}
const has=(n,c)=>n.className.split(" ").includes(c);
const root=new Element("body");
globalThis.document={body:root,createElement:tag=>new Element(tag)};
globalThis.HTMLElement=Element;
globalThis.DOMParser=class{parseFromString(s){return{body:{textContent:s.replace(/<[^>]*>/g,"")}}}};
globalThis.window={innerWidth:1000,innerHeight:720,addEventListener(){}};
let frameId=0;const frames=new Map();
globalThis.requestAnimationFrame=f=>{frames.set(++frameId,f);return frameId};
globalThis.cancelAnimationFrame=id=>frames.delete(id);
const flush=async()=>{for(let i=0;i<5;i++) await new Promise(r=>setImmediate(r));const batch=[...frames];for(const [id,f]of batch){if(frames.delete(id))f();}for(let i=0;i<5;i++) await new Promise(r=>setImmediate(r));};
const events=new Map();globalThis.Hooks={on:(k,f)=>{const arr=events.get(k)||[];arr.push(f);events.set(k,arr)},once:(k,f)=>Hooks.on(k,f),fire:(k,...a)=>events.get(k)?.forEach(f=>f(...a))};
const vals=new Map(),bindings={},warnings=[],used=[],tips=[];
function actor(id,uuid,type="npc"){
  const a={id,uuid,type,flags:{},items:new Map(),getFlag(_m,k){return this.flags[k]},async setFlag(_m,k,v){this.flags[k]=v;Hooks.fire("updateActor")},sheet:{render(){}}};
  for(const [id,name]of [["i1","Strike"],["i2","Command"]]){
    const activity={id:"a"+id,name,type:"attack",activation:{type:id==="i1"?"action":"bonus"},img:"generic-activity.svg",description:{value:"<p>[[/attack extended]]</p>"},getRollData(){return {bonus:a.bonus??6}},async richTooltip(options){tips.push([a.uuid,options.relativeTo.uuid,options.rollData.bonus]);return {content:"<p>Attack +"+options.rollData.bonus+"</p>",classes:["dnd5e-tooltip"]}},uses:{max:3,spent:1},async use(){used.push([a.uuid,id,this.id]);this.uses.spent++;Hooks.fire("updateItem")}};
    const item={id,name,img:id+".webp",actor:a,documentName:"Item",type:"feat",uuid:a.uuid+".Item."+id,system:{activities:new Map([[activity.id,activity]])},sheet:{render(){}}};
    a.items.set(id,item);
  }return a;
}
const base=actor("base","Actor.base"),synthetic=actor("base","Scene.s.Token.t.Actor.base"),pc=actor("pc","Actor.pc","character");
const t={id:"t",actor:synthetic,document:{actorId:"base",uuid:"Scene.s.Token.t"},center:{x:400,y:230},h:100,get controlled(){return canvas.tokens.controlled.includes(this)},control(){canvas.tokens.controlled=[this];Hooks.fire("controlToken")}};
const p={id:"p",actor:pc,document:{actorId:"pc",uuid:"Scene.s.Token.p"},center:{x:600,y:230},h:100};
globalThis.canvas={ready:true,scene:{id:"s"},tokens:{active:true,controlled:[t],get:id=>id==="t"?t:p},clientCoordinatesFromCanvas:p=>p};
globalThis.game={system:{id:"dnd5e"},user:{isGM:true},actors:new Map([["base",base],["pc",pc]]),combat:null,
  tooltip:{element:null,last:null,activate(button,options){this.element=button;this.last=options},deactivate(){this.element=null}},settings:{register(_m,k,c){vals.set(k,c.default)},get(_m,k){return vals.get(k)}},keybindings:{register(_m,k,c){bindings[k]=c}}};
globalThis.ui={notifications:{warn:m=>warnings.push(m),info(){}}};
globalThis.foundry={applications:{api:{DialogV2:{wait:async()=>0,confirm:async()=>true}}},utils:{fromUuid:async uuid=>[...synthetic.items.values(),...base.items.values(),...pc.items.values()].find(i=>i.uuid===uuid)}};
function find(pred){return [...root.walk()].find(pred);}
const byClass=c=>find(n=>has(n,c));
const byLabel=l=>find(n=>n.attributes["aria-label"]===l);
function transfer(){const d=new Map();return{setData(k,v){d.set(k,v)},getData(k){return d.get(k)||""}}}
async function drop(itemId){const dt=transfer();dt.setData("text/plain",JSON.stringify({type:"Item",uuid:synthetic.items.get(itemId).uuid}));byClass("nch-add").parent.dispatch("drop",{dataTransfer:dt});await flush();}
test("HUD integration: drag, reorder, live token activity, update, filtering, removal",async()=>{
  await import("../scripts/main.mjs");Hooks.fire("init");Hooks.fire("ready");await flush();
  assert.equal(find(n=>n.id==="npc-combat-hud"),undefined);
  assert.equal(bindings.editHUD.onDown(),true);await flush();
  const overlay=find(n=>n.id==="npc-combat-hud");assert.ok(!overlay.hidden);
  await drop("i1");await drop("i2");assert.equal(base.flags.pins.length,2);
  assert.equal(synthetic.flags.pins,undefined,"layout is stored on base actor, not synthetic");
  const dt=transfer();
  byLabel("Command").dispatch("dragstart",{dataTransfer:dt});
  byLabel("Strike").parent.dispatch("drop",{dataTransfer:dt});await flush();
  assert.deepEqual(base.flags.pins.map(x=>x.itemId),["i2","i1"]);
  byLabel("Finish configuration").dispatch("click");await flush();
  assert.equal(byClass("nch-add"),undefined);
  assert.equal(byLabel("Strike").children.find(n=>n.tagName==="img").src,"i1.webp");
  assert.equal(byLabel("Command").dataset.kind,"bonus");
  assert.ok(has(byLabel("Edit NPC Combat HUD").parent,"nch-inline-tools"));
  byLabel("Strike").dispatch("pointerenter");await flush();
  assert.deepEqual(tips.at(-1),[synthetic.uuid,synthetic.items.get("i1").uuid,6]);
  assert.match(game.tooltip.last.html,/Attack \+6/);
  synthetic.bonus=8;Hooks.fire("updateActor");await flush();
  assert.match(game.tooltip.last.html,/Attack \+8/);
  byLabel("Strike").dispatch("pointerleave");assert.equal(game.tooltip.element,null);
  byLabel("Strike").dispatch("click");await flush();
  assert.deepEqual(used,[["Scene.s.Token.t.Actor.base","i1","ai1"]]);
  assert.equal(byLabel("Strike").children.find(n=>has(n,"nch-counter")).textContent,"1/3");
  const x=Number.parseFloat(overlay.style.left);t.center.x+=40;await flush();assert.equal(Number.parseFloat(overlay.style.left),x+40);
  canvas.tokens.controlled=[p];Hooks.fire("controlToken");await flush();assert.ok(overlay.hidden);
  canvas.tokens.controlled=[t,p];Hooks.fire("controlToken");await flush();assert.ok(overlay.hidden);
  canvas.tokens.controlled=[t];Hooks.fire("controlToken");await flush();assert.ok(!overlay.hidden);
  byLabel("Edit NPC Combat HUD").dispatch("click");await flush();
  // An unrelated actor item must not be accepted.
  const incorrect=transfer();incorrect.setData("text/plain",JSON.stringify({type:"Item",uuid:pc.items.get("i1").uuid}));
  byClass("nch-add").parent.dispatch("drop",{dataTransfer:incorrect});await flush();assert.equal(base.flags.pins.length,2);assert.ok(warnings.length>0);
  byLabel("Remove Command").dispatch("click");await flush();assert.equal(base.flags.pins.length,1);
  byLabel("Remove Strike").dispatch("click");await flush();assert.equal(base.flags.pins.length,0);
  byLabel("Finish configuration").dispatch("click");await flush();assert.ok(overlay.hidden);
  Hooks.fire("canvasTearDown");assert.equal(find(n=>n.id==="npc-combat-hud"),undefined);
});
