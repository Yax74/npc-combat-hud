import {ID, FLAG, LIMIT, acts, getActivity, normalize, resolvePin, pinKey, insertPin, copyPins,
  resourceState, chooseToken, activationType} from "./model.mjs";
import {buildTooltip} from "./tooltip.mjs";

const MIME = "application/x-npc-combat-hud";
let hud;
const settings = {
  enabled: ["Enable NPC Combat HUD", Boolean, true],
  selection: ["Show on selected NPC", Boolean, true],
  active: ["Show on current combatant when none selected", Boolean, false],
  outsideCombat: ["Show outside combat", Boolean, true],
  labels: ["Show abbreviated item names", Boolean, false],
  counters: ["Show resource counters", Boolean, true],
  size: ["Icon size (pixels)", Number, 40, {min:24,max:64,step:2}],
  columns: ["Maximum icons per row", Number, 8, {min:3,max:12,step:1}],
  offset: ["Gap below token (pixels)", Number, 12, {min:4,max:48,step:2}]
};
const setting = key => game.settings.get(ID,key);
const eligible = t => !!(game.user.isGM && t?.actor?.type === "npc");
const baseActor = t => game.actors.get(t.document.actorId) ?? t.actor;
const stored = t => normalize(baseActor(t)?.getFlag(ID,FLAG));
const text = v => String(v ?? "");
const warn = message => ui.notifications.warn("NPC Combat HUD: "+message);
const info = message => ui.notifications.info("NPC Combat HUD: "+message);
const escape = v => text(v).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function el(tag, cls, parent) {
  const n = document.createElement(tag); if(cls) n.className=cls; parent?.append(n); return n;
}
function button(parent, cls, title, icon, fn) {
  const b=el("button",cls,parent); b.type="button"; b.title=title; b.setAttribute("aria-label",title);
  if(icon) { const i=el("i","fa-solid fa-"+icon,b); i.setAttribute("aria-hidden","true"); }
  if(fn) b.addEventListener("click",ev => {ev.stopPropagation(); void Promise.resolve().then(()=>fn(ev)).catch(error);});
  return b;
}
function error(e) { console.error(ID,e); warn(e?.message ?? "Unexpected error. See console for details."); }
async function select(title, choices, label = "Select") {
  if (!choices.length) return null;
  const result = await foundry.applications.api.DialogV2.wait({
    window:{title}, content:'<div class="form-group"><select name="choice">'+choices.map((c,i)=>
      '<option value="'+i+'">'+escape(c.label)+'</option>').join("")+'</select></div>',
    buttons:[{action:"ok",label,default:true,callback:(_e,b)=>Number(b.form.elements.choice.value)},
      {action:"cancel",label:"Cancel",callback:()=>null}], rejectClose:false, modal:true
  });
  return Number.isInteger(result) ? choices[result]?.value ?? null : null;
}

class CombatHUD {
  constructor() {
    this.root=null; this.token=null; this.editToken=null; this.clipboard=null; this.busy=false;
    this.pending=0; this.frame=0; this.dragging=false; this.signature=""; this.editLocked=false; this.dimensions=null; this.tip=null; this.tipRequest=0;
  }
  currentToken() {
    if(!canvas?.ready || !setting("enabled") || !game.user.isGM || canvas.tokens?.active === false) return null;
    const selected=canvas.tokens.controlled ?? [];
    // Editing remains tied to one selected token. Never silently shift an open bar onto another NPC.
    if(this.editToken && selected.length===1 && selected[0]===this.editToken && eligible(this.editToken)) return this.editToken;
    if(!setting("outsideCombat") && !game.combat?.started) return null;
    const activeId=game.combat?.started ? game.combat.combatant?.tokenId : null;
    const current=activeId ? canvas.tokens.get(activeId) : null;
    if(game.combat?.scene?.id && game.combat.scene.id !== canvas.scene?.id && selected.length===0) return null;
    return chooseToken(selected,current,{selection:setting("selection"),active:setting("active")});
  }
  queue() {
    if(this.pending) return;
    this.pending=requestAnimationFrame(()=>{this.pending=0;this.refresh();});
  }
  refresh(force=false) {
    if(this.dragging && !force) return;
    const t=this.currentToken();
    if(!eligible(t) || t.destroyed || t.visible===false || t.renderable===false) {this.hide();return;}
    if(t!==this.token) {
      if(this.editToken!==t) this.editToken=null;
      this.token=t;this.signature="";
    }
    const editing=this.editToken===t;
    const all=stored(t);
    const pins=all.filter(p=>editing || !resolvePin(t.actor,p).missing);
    if(!editing && !pins.length) {this.hide(false);return;}
    const sig=JSON.stringify([t.document.uuid,editing,pins,setting("size"),setting("columns"),
      setting("labels"),setting("counters"),this.clipboard?.actorId,
      pins.map(p=>{const {item,activity}=resolvePin(t.actor,p);return [
        item?.name,item?.img,activity?.name,activity?.img,activationType(item,activity),
        resourceState(item,activity,t.actor), item?.system?.description?.value,activity?.description?.value,
        activity?.range,activity?.labels?.damage,activity?.labels?.save,activity?.labels?.toHit];})]);
    if(!this.root) this.mount();
    if(force || sig!==this.signature) {this.signature=sig;this.render(t,pins,editing);}
    else if(this.tooltipDirty && this.tip) {const {button,t,p}=this.tip;void this.showTooltip(button,t,p);}
    this.tooltipDirty=false;
    this.root.hidden=false;this.position();
    if(!this.frame) this.animate();
  }
  mount() {
    this.root=el("div","",document.body);this.root.id=ID;this.root.setAttribute("role","toolbar");this.root.setAttribute("aria-label","NPC Combat HUD");
    for(const name of ["pointerdown","pointerup","mousedown","mouseup","click","dblclick","contextmenu","wheel"]) {
      this.root.addEventListener(name,e=>{e.stopPropagation(); if(name==="contextmenu") e.preventDefault();});
    }
  }
  clearTooltip(button=null) {
    if(button && this.tip?.button!==button) return;
    const previous=this.tip;
    this.tip=null; this.tipRequest++;
    if(previous && game.tooltip?.element===previous.button) game.tooltip.deactivate();
  }
  async showTooltip(button,t,p) {
    if(this.token!==t || this.currentToken()!==t || this.dragging || this.root?.hidden) return;
    const {item,activity,missing}=resolvePin(t.actor,p);
    if(missing || !game.tooltip?.activate) return;
    this.tip={button,t,p};
    const request=++this.tipRequest;
    const resources=resourceState(item,activity,t.actor);
    const editor=foundry.applications?.ux?.TextEditor?.implementation ?? globalThis.TextEditor;
    try {
      const tip=await buildTooltip(item,activity,resources,editor);
      if(request!==this.tipRequest || this.tip?.button!==button || this.token!==t ||
          this.currentToken()!==t || this.root?.hidden || this.dragging || !button.isConnected) return;
      game.tooltip.activate(button,{...tip,direction:"UP"});
    } catch(e) { console.debug(ID,"Unable to show ability tooltip",e); }
  }
  render(t,pins,editing) {
    this.clearTooltip();
    this.root.replaceChildren();this.dimensions=null;
    this.root.style.setProperty("--nch-size",setting("size")+"px");
    this.root.style.setProperty("--nch-cols",Math.min(setting("columns"),Math.max(1,pins.length+(editing?1:0)))+"");
    const row=el("div","nch-combat-row",this.root);
    const bar=el("div","nch-bar",row);
    const dropOn=(node,before)=>{
      if(!editing) return;
      node.addEventListener("dragover",e=>{e.preventDefault();e.stopPropagation();node.classList.add("nch-drop-target");});
      node.addEventListener("dragleave",()=>node.classList.remove("nch-drop-target"));
      node.addEventListener("drop",e=>{e.preventDefault();e.stopPropagation();node.classList.remove("nch-drop-target");
        void this.drop(e,t,before).catch(error);});
    };
    for(const p of pins) {
      const {item,activity,missing}=resolvePin(t.actor,p);
      const slot=el("div","nch-slot",bar);
      const resources=resourceState(item,activity,t.actor);
      const label=missing ? "Missing item / activity" : activity?.name || item.name;
      const b=button(slot,"nch-button",label,missing ? "triangle-exclamation" : null,
        ev=>editing ? (item?.sheet?.render({force:true})) : this.use(t,p,ev));
      b.dataset.kind=activationType(item,activity);
      b.setAttribute("aria-label",label);
      if(!missing) {
        b.removeAttribute("title");
        b.addEventListener("pointerenter",()=>void this.showTooltip(b,t,p));
        b.addEventListener("focus",()=>void this.showTooltip(b,t,p));
        for(const event of ["pointerleave","blur","click","contextmenu","dragstart"]) b.addEventListener(event,()=>this.clearTooltip(b));
      }
      if(missing) b.classList.add("nch-missing");
      else {
        const img=el("img","",b);img.src=item.img || activity?.img || "icons/svg/item-bag.svg";
        img.alt="";img.draggable=false;img.addEventListener("error",()=>{if(!img.src.endsWith("/icons/svg/item-bag.svg"))img.src="icons/svg/item-bag.svg";},{once:true});
        if(resources.some(r=>r.depleted)) b.classList.add("nch-depleted");
        if(setting("counters") && resources.length) {
          const primary=resources.find(r=>r.depleted) ?? resources[0];
          el("span","nch-counter",b).textContent=primary.text;
        }
      }
      if(setting("labels")) el("span","nch-label",slot).textContent=label;
      b.addEventListener("contextmenu",e=>{e.preventDefault();e.stopPropagation();
        if(editing) void this.editMenu(t,p).catch(error);
        else item?.sheet?.render({force:true});
      });
      if(editing) {
        b.draggable=true;
        b.addEventListener("dragstart",e=>{
          e.stopPropagation();this.dragging=true;e.dataTransfer.effectAllowed="move";
          e.dataTransfer.setData(MIME,JSON.stringify({token:t.document.uuid,key:pinKey(p)}));
          e.dataTransfer.setData("text/plain",JSON.stringify({type:ID,token:t.document.uuid,key:pinKey(p)}));
        });
        b.addEventListener("dragend",()=>{this.dragging=false;this.queue();});
        button(slot,"nch-tool nch-remove","Remove "+label,"xmark",()=>this.change(t,pins=>pins.filter(x=>pinKey(x)!==pinKey(p))));
        dropOn(slot,pinKey(p));
      }
    }
    if(editing) {
      const slot=el("div","nch-slot",bar);
      button(slot,"nch-button nch-add","Drag an owned item here, or click to choose an ability","plus",()=>this.pick(t));
      dropOn(slot,null);dropOn(bar,null);
      const hint=el("div","nch-hint",this.root);
      hint.textContent=pins.length ? "Drag to reorder • Drag items here" : "Drag items here from the NPC sheet";
      const tools=el("div","nch-tools",this.root);
      button(tools,"nch-tool","Open NPC sheet","book-open",()=>t.actor.sheet.render({force:true}));
      button(tools,"nch-tool","Copy HUD layout","copy",()=>{this.clipboard={actorId:baseActor(t).id,pins:stored(t)};info("HUD copied. Select a compatible NPC and open its editor to paste.");this.refresh(true);});
      if(this.clipboard) button(tools,"nch-tool","Paste compatible layout","paste",()=>this.paste(t));
      button(tools,"nch-tool","Clear all pins","trash",async()=>{
        if(await foundry.applications.api.DialogV2.confirm({window:{title:"Clear NPC HUD?"},content:"Remove every pin from this actor? Items are not deleted.",rejectClose:false,modal:true})) await this.change(t,()=>[]);
      });
      button(tools,"nch-tool","Finish configuration","check",()=>this.toggleEdit(t));
    } else {
      // Small gear when actions exist; empty bars are opened from native token HUD or the shortcut.
      const tools=el("div","nch-inline-tools",row);
      button(tools,"nch-tool nch-gear","Edit NPC Combat HUD","gear",()=>this.toggleEdit(t));
    }
  }
  position() {
    if(!this.root || !this.token || this.root.hidden) return;
    const t=this.token;
    const center=t.center;
    const bottom=canvas.clientCoordinatesFromCanvas({x:center.x,y:center.y+t.h/2});
    const top=canvas.clientCoordinatesFromCanvas({x:center.x,y:center.y-t.h/2});
    const pad=6;
    if(!Number.isFinite(bottom.x)||!Number.isFinite(bottom.y)||bottom.x<0||bottom.x>window.innerWidth||bottom.y<0||top.y>window.innerHeight) {
      this.root.style.visibility="hidden";return;
    }
    this.root.style.visibility="visible";
    const {width,height}=this.dimensions ??= {width:this.root.offsetWidth,height:this.root.offsetHeight};
    const left=Math.min(window.innerWidth-width/2-pad,Math.max(width/2+pad,bottom.x));
    let y=bottom.y+setting("offset");
    if(y+height>window.innerHeight-pad) y=top.y-height-setting("offset");
    y=Math.max(pad,Math.min(y,window.innerHeight-height-pad));
    const l=Math.round(left)+"px", yy=Math.round(y)+"px";
    if(this.root.style.left!==l) this.root.style.left=l;
    if(this.root.style.top!==yy) this.root.style.top=yy;
  }
  animate() {
    this.frame=requestAnimationFrame(()=>{
      this.frame=0;
      if(!this.root || this.root.hidden || !this.token) return;
      if(this.token.destroyed || this.token.visible===false || this.token.renderable===false || !canvas.ready) {this.hide();return;}
      this.position();this.animate();
    });
  }
  hide(clearToken=true) {
    this.clearTooltip();
    if(this.root) this.root.hidden=true;
    if(this.frame) cancelAnimationFrame(this.frame);
    this.frame=0;this.signature="";
    if(clearToken) {this.token=null;this.editToken=null;this.dragging=false;}
  }
  destroy() {
    this.hide();if(this.pending) cancelAnimationFrame(this.pending);this.pending=0;
    this.root?.remove();this.root=null;this.dimensions=null;
  }
  toggleEdit(token) {
    if(!eligible(token) || !setting("enabled")) return false;
    if((canvas.tokens.controlled ?? []).length!==1 || canvas.tokens.controlled[0]!==token) token.control({releaseOthers:true});
    this.editToken=this.editToken===token ? null : token;
    this.refresh(true);
    return true;
  }
  async use(t,p,ev) {
    if(this.busy || this.token!==t || !eligible(t) || this.editToken===t || this.currentToken()!==t) return;
    const {item,activity,missing}=resolvePin(t.actor,p);
    if(missing) return warn("That item or activity no longer exists.");
    this.busy=true;
    try {
      // The controlled token and the token's actual (possibly synthetic) actor are essential for MIDI.
      // Retain existing target selections and do not perform any independent combat calculations.
      if(canvas.tokens.controlled.length!==1 || canvas.tokens.controlled[0]!==t) {
        t.control({releaseOthers:true});
        if(!t.controlled) return warn("Could not control the source NPC.");
      }
      const context={event:ev};
      if(activity) {
        if(typeof activity.use!=="function") return warn("This activity does not expose a use method.");
        await activity.use(context);
      } else if(typeof item.use==="function") await item.use(context);
      else warn("That item does not expose a use method.");
    } finally {this.busy=false;this.queue();}
  }
  async change(t,fn) {
    if(!eligible(t) || this.editToken!==t || this.currentToken()!==t) return;
    if(this.editLocked) return warn("A layout change is still saving.");
    this.editLocked=true;
    try {await baseActor(t).setFlag(ID,FLAG,normalize(fn(stored(t))));}
    finally {this.editLocked=false;this.refresh(true);}
  }
  async editMenu(t,p) {
    const {item}=resolvePin(t.actor,p);
    const action=await select("HUD ability",[
      ...(item?[{label:"Open item sheet",value:"open"}]:[]),
      {label:"Remove pin",value:"remove"}]);
    if(action==="remove") await this.change(t,pins=>pins.filter(x=>pinKey(x)!==pinKey(p)));
    if(action==="open") item?.sheet?.render({force:true});
  }
  async pick(t) {
    const list=Array.from(t.actor.items.values()).filter(i=>typeof i.use==="function" && baseActor(t).items.has(i.id));
    const itemId=await select("Pin an existing NPC item",list.sort((a,b)=>a.name.localeCompare(b.name)).map(i=>({label:i.name,value:i.id})),"Choose");
    if(itemId) await this.pinItem(t,t.actor.items.get(itemId),null,null);
  }
  async pinItem(t,item,activityId,before) {
    if(!eligible(t) || this.editToken!==t || this.currentToken()!==t || !item) return;
    // Dragging from another actor/compendium must not create or consume an item.
    const live=t.actor.items.get(item.id), base=baseActor(t).items.get(item.id);
    if(!live || !base || (item.actor?.uuid!==t.actor.uuid && item.actor?.uuid!==baseActor(t).uuid)) {
      return warn("Drag an owned item from this NPC. Token-only items cannot be saved to the shared actor layout.");
    }
    const choices=acts(live);
    if(activityId && !getActivity(live,activityId)) return warn("That activity is no longer available.");
    if(!activityId && choices.length) {
      if(choices.length===1) activityId=choices[0].id ?? choices[0]._id;
      else {
        const selected=await select("Pin "+live.name,[
          ...choices.map(a=>({label:(a.name || a.type)+" · "+a.type,value:a.id ?? a._id})),
          {label:"Whole item (choose activity on use)",value:"whole"}],"Pin");
        if(selected===null) return;
        activityId=selected==="whole"?null:selected;
      }
    }
    if(activityId && !getActivity(base,activityId)) return warn("Activity exists only on this token; edit the world actor to share it.");
    if(stored(t).length>=LIMIT && !stored(t).some(p=>pinKey(p)===pinKey({itemId:live.id,activityId}))) return warn("Maximum "+LIMIT+" pins.");
    await this.change(t,pins=>insertPin(pins,{itemId:live.id,activityId},before));
  }
  async drop(ev,t,before) {
    this.dragging=false;
    let data;
    try {data=JSON.parse(ev.dataTransfer.getData(MIME) || ev.dataTransfer.getData("text/plain"));}
    catch {return warn("Drop an item or activity dragged from the NPC sheet.");}
    if(data.type===ID || (data.token && data.key && !data.uuid)) {
      if(data.token!==t.document.uuid) return;
      const p=stored(t).find(x=>pinKey(x)===data.key);
      if(p) await this.change(t,pins=>insertPin(pins,p,before));
      return;
    }
    if(typeof data.uuid!=="string") return warn("Unsupported drop data. Use the + button to choose an ability.");
    let uuid=data.uuid, activityId=data.activityId ?? (typeof data.activity==="string" ? data.activity : data.activity?.id);
    const marker=uuid.lastIndexOf(".Activity.");
    if(marker>=0) {activityId=uuid.slice(marker+10);uuid=uuid.slice(0,marker);}
    const resolver=foundry.utils?.fromUuid ?? globalThis.fromUuid;
    let item=await resolver(uuid).catch(()=>null);
    if(item?.item && item.documentName!=="Item") {activityId=item.id;item=item.item;}
    if(item?.documentName!=="Item") return warn("Only an owned NPC item or activity can be pinned.");
    await this.pinItem(t,item,activityId ?? null,before);
  }
  async paste(t) {
    if(!this.clipboard) return;
    const source=game.actors.get(this.clipboard.actorId);
    if(!source) return warn("The original actor no longer exists.");
    const {copied,skipped}=copyPins(source,baseActor(t),this.clipboard.pins);
    if(!copied.length) return warn("No unique matching items/activities found on this actor.");
    const ok=await foundry.applications.api.DialogV2.confirm({window:{title:"Replace HUD layout?"},
      content:"Replace this actor’s layout with "+copied.length+" matched pin(s)?"+(skipped.length?
        "<p>Skipped: "+escape(skipped.join(", "))+"</p>":""),rejectClose:false,modal:true});
    if(ok) await this.change(t,()=>copied);
  }
}

Hooks.once("init",()=>{
  if(game.system.id!=="dnd5e") return;
  for(const [key,[name,type,defaultValue,range]] of Object.entries(settings)) {
    game.settings.register(ID,key,{name,scope:"client",config:true,type,default:defaultValue,...(range?{range}:{}),onChange:()=>hud?.queue()});
  }
  game.keybindings.register(ID,"editHUD",{
    name:"Configure selected NPC Combat HUD",hint:"Toggle pin-editing for a single selected NPC.",
    editable:[{key:"KeyH",modifiers:["Control","Shift"]}],
    restricted:true,onDown:()=>{const tokens=canvas?.tokens?.controlled??[];return tokens.length===1 && hud?.toggleEdit(tokens[0]) || false;}
  });
});
Hooks.once("ready",()=>{
  if(game.system.id!=="dnd5e" || !game.user.isGM) return;
  hud=new CombatHUD();
  window.addEventListener("resize",()=>{hud.dimensions=null;hud.queue();});
  // Independent DOM overlay: never replaces CONFIG.Token.hudClass or patches core methods.
  for(const h of ["canvasReady","controlToken","updateToken","deleteToken","updateActor",
    "updateActorDelta","createItem","updateItem","deleteItem","createActiveEffect","updateActiveEffect",
    "deleteActiveEffect","updateCombat","createCombat","deleteCombat","updateCombatant","createCombatant",
    "deleteCombatant","activateCanvasLayer","canvasPan","dnd5e.postUseActivity"]) Hooks.on(h,()=>{
    if(["updateActor","updateActorDelta","createItem","updateItem","deleteItem","createActiveEffect","updateActiveEffect","deleteActiveEffect","dnd5e.postUseActivity"].includes(h)) hud.tooltipDirty=true;
    hud.queue();
  });
  Hooks.on("canvasTearDown",()=>hud.destroy());
  Hooks.on("renderTokenHUD",(app,html)=>{
    const t=app.object; if(!eligible(t) || !setting("enabled") || !(html instanceof HTMLElement)) return;
    if(html.querySelector(".npc-hud-launch")) return;
    const col=html.querySelector(".col.right") ?? html.querySelector(".col");
    if(!col) return; // Shortcut remains available regardless of native HUD skin.
    const b=button(col,"control-icon npc-hud-launch","Configure NPC Combat HUD","swords",e=>{
      e.preventDefault();hud.toggleEdit(t);void app.close?.();
    });
    b.dataset.tooltip="Configure NPC Combat HUD";
  });
  hud.queue();
});
