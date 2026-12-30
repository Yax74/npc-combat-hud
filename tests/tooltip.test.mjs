import {test} from "node:test";
import assert from "node:assert/strict";
import {rangeDisplay,summary,buildTooltip} from "../scripts/tooltip.mjs";
const weapon={
  name:"Longbow",type:"weapon",system:{range:{value:150,long:600,units:"ft"},description:{value:"<p>[[/attack extended]] [[/damage extended]]</p>"}},
  labels:{range:"150/600 ft"},getRollData(){return {bonus:6}}
};
test("range uses native weapon labels when activity inherits range",()=>{
  assert.equal(rangeDisplay(weapon,{range:{value:600,long:600,units:"ft",override:false}}),"150/600 ft");
  assert.equal(rangeDisplay({...weapon,labels:{}},{range:{value:600,long:600,units:"ft"}}),"150 / 600 ft");
  assert.equal(rangeDisplay(weapon,{range:{value:600,long:600,units:"ft",override:true},labels:{}}),"600 ft");
});
test("summary presents current prepared damage, attack, save and resources",()=>{
  const lines=summary(weapon,{name:"Attack",labels:{toHit:"+6",damage:[{label:"1d8 + 3 piercing"}],save:"DC 14 Dexterity"}},[{description:"Item uses 1/1"}]);
  assert.ok(lines.includes("Damage: 1d8 + 3 piercing"));assert.ok(lines.includes("Attack: +6"));assert.ok(lines.includes("Save: DC 14 Dexterity"));
});
test("native item tooltip is preferred for item-level descriptions",async()=>{
  let options;
  const item={...weapon,richTooltip:async o=>{options=o;return{content:"<p>+6 to hit, 1d8 + 3 piercing</p>",classes:["dnd5e-tooltip"]}}};
  const activity={name:"Attack",description:{value:"<p></p>"},getRollData:()=>({bonus:7}),richTooltip:()=>{throw Error("not expected")}};
  const tip=await buildTooltip(item,activity);
  assert.equal(options.relativeTo,item);
  assert.deepEqual(options.rollData,{bonus:7});
  assert.equal(tip.cssClass,"dnd5e-tooltip");
  assert.doesNotMatch(tip.html,/\[\[/);
});
test("native activity tooltip uses activity description and live token roll data",async()=>{
  let options;
  const activity={name:"Strike",description:{value:"<p>[[/attack extended]]</p>"},getRollData:()=>({bonus:9}),
    richTooltip:async o=>{options=o;return{content:"<p>+9 to hit</p>",classes:["activity-tooltip"]}}};
  const tip=await buildTooltip(weapon,activity);
  assert.equal(options.relativeTo,weapon);assert.equal(options.rollData.bonus,9);assert.match(tip.html,/\+9/);
});
test("older system fallback uses native TextEditor enrichment and preserves HTML",async()=>{
  let options;
  const editor={enrichHTML:async(_html,o)=>{options=o;return "<p><strong>+6 to hit</strong>, 1d8+3 piercing</p>"}};
  const tip=await buildTooltip(weapon,null,[],editor);
  assert.equal(options.relativeTo,weapon);assert.match(tip.html,/<strong>\+6 to hit<\/strong>/);
  assert.doesNotMatch(tip.html,/\[\[/);
});
test("fallback never shows raw enrichers if native API is unavailable",async()=>{
  const tip=await buildTooltip(weapon,null);
  assert.doesNotMatch(tip.html,/\[\[/);
});
