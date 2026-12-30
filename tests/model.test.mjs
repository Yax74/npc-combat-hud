import {test} from "node:test";
import assert from "node:assert/strict";
import {normalize,insertPin,pinKey,resolvePin,copyPins,resourceState,chooseToken,activationType} from "../scripts/model.mjs";
const pin=(itemId,activityId=null)=>({itemId,activityId});
const actor=items=>({items:new Map(items.map(i=>[i.id,i]))});
const item=(id,name,activities=[],type="feat",system={})=>({id,name,type,system:{...system,activities:new Map(activities.map(a=>[a.id,a]))}});
test("empty is the default, malformed and duplicate data are ignored",()=>{
  assert.deepEqual(normalize(undefined),[]);
  assert.deepEqual(normalize([null,{},pin("s","a"),pin("s","a"),pin("s","b")]),[pin("s","a"),pin("s","b")]);
});
test("pin reorder, append and duplicate move",()=>{
  const p=[pin("a"),pin("b"),pin("c")];
  assert.deepEqual(insertPin(p,p[2],pinKey(p[0])),[p[2],p[0],p[1]]);
  assert.deepEqual(insertPin(p,p[0]),[p[1],p[2],p[0]]);
  assert.deepEqual(insertPin(p,p[0],pinKey(p[0])),p);
});
test("resolve activity on actual token actor and never fall back to another activity",()=>{
  const a=actor([item("x","Attack",[{id:"a",name:"slash",type:"attack"}])]);
  assert.equal(resolvePin(a,pin("x","a")).activity.name,"slash");
  assert.equal(resolvePin(a,pin("x","bad")).missing,true);
  assert.equal(resolvePin(a,pin("missing")).missing,true);
});
test("copy remaps IDs across actors, skips ambiguous or missing items and activities",()=>{
  const source=actor([item("x","Sword",[{id:"a",name:"Slash",type:"attack"}]),item("y","Shield"),item("z","Unknown")]);
  const dest=actor([item("different","Sword",[{id:"q",name:"Slash",type:"attack"}]),item("s1","Shield"),item("s2","Shield")]);
  assert.deepEqual(copyPins(source,dest,[pin("x","a"),pin("y"),pin("z")]),{copied:[pin("different","q")],skipped:["Shield","Unknown"]});
});
test("resource counters reflect spent uses and recharge; no spending is performed",()=>{
  const a={uses:{max:1,spent:1,recovery:[{period:"recharge"}]}};
  const i=item("x","Breath",[],"feat",{uses:{max:3,value:2}});
  const r=resourceState(i,a,{});
  assert.deepEqual(r.map(x=>[x.text,x.depleted,x.kind]),[["0/1",true,"activity"],["2/3",false,"item"]]);
  assert.equal(a.uses.spent,1);
});
test("pact and ordinary spells report eligible known pools only",()=>{
  const actor={system:{spells:{spell1:{max:2,value:2},spell2:{max:3,value:1},spell3:{max:1,value:1},pact:{level:2,max:2,value:1}}}};
  const activity={consumption:{spellSlot:true}};
  assert.equal(resourceState(item("f","Spell",[],"spell",{level:2}),activity,actor).at(-1).text,"2/4");
  assert.equal(resourceState(item("p","Pact spell",[],"spell",{level:2,preparation:{mode:"pact"}}),activity,actor).at(-1).text,"1/2");
});
test("legendary resource is derived from a configured target",()=>{
  assert.equal(resourceState(item("x","Epic"),{consumption:{targets:[{type:"attribute",target:"resources.legact.value"}]}},{system:{resources:{legact:{value:1,max:3}}}}).at(-1).text,"1/3");
});
test("selection never displays on PCs or multi-select",()=>{
  const npc={actor:{type:"npc"}}, pc={actor:{type:"character"}}, options={selection:true,active:true};
  assert.equal(chooseToken([npc],npc,options),npc);
  assert.equal(chooseToken([pc],npc,options),null);
  assert.equal(chooseToken([npc,pc],npc,options),null);
  assert.equal(chooseToken([],npc,options),npc);
  assert.equal(chooseToken([],npc,{active:false}),null);
  assert.equal(activationType(null,{activation:{type:"legendary"}}),"legendary");
});
