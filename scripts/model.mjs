/** Pure collection, layout and display helpers. No Foundry dependencies. */
export const ID = "npc-combat-hud";
export const FLAG = "pins";
export const LIMIT = 64;
export const pinKey = p => JSON.stringify([p.itemId, p.activityId ?? null]);
export const acts = item => {
  const collection = item?.system?.activities;
  return collection ? Array.from(collection.values?.() ?? collection) : [];
};
export const getActivity = (item, id) => id ? acts(item).find(a => (a.id ?? a._id) === id) : null;
export function normalize(pins) {
  if (!Array.isArray(pins)) return [];
  const seen = new Set();
  return pins.filter(p => p && typeof p.itemId === "string" && p.itemId
    && (p.activityId == null || typeof p.activityId === "string"))
    .map(p => ({itemId: p.itemId, activityId: p.activityId || null}))
    .filter(p => { const k = pinKey(p); if (seen.has(k)) return false; seen.add(k); return true; })
    .slice(0, LIMIT);
}
export const resolvePin = (actor, pin) => {
  const item = actor?.items?.get(pin.itemId);
  const activity = getActivity(item, pin.activityId);
  return {item, activity, missing: !item || (!!pin.activityId && !activity)};
};
export function insertPin(pins, pin, before = null) {
  const clean = normalize(pins);
  const k = pinKey(pin);
  if (k === before) return clean;
  const next = clean.filter(p => pinKey(p) !== k);
  const index = before ? next.findIndex(p => pinKey(p) === before) : -1;
  next.splice(index < 0 ? next.length : index, 0, pin);
  return normalize(next);
}
export function copyPins(sourceActor, destinationActor, pins) {
  const copied = [], skipped = [];
  for (const pin of normalize(pins)) {
    const {item, activity, missing} = resolvePin(sourceActor, pin);
    if (missing) { skipped.push("Missing source item"); continue; }
    // IDs are document-specific. Require a unique matching name and type on the destination.
    const matches = Array.from(destinationActor.items.values()).filter(i => i.name === item.name && i.type === item.type);
    if (matches.length !== 1) { skipped.push(item.name); continue; }
    const dest = matches[0];
    let activityId = null;
    if (activity) {
      const candidates = acts(dest).filter(a => a.name === activity.name && a.type === activity.type);
      if (candidates.length !== 1) { skipped.push(item.name + " / " + activity.name); continue; }
      activityId = candidates[0].id ?? candidates[0]._id;
    }
    copied.push({itemId:dest.id, activityId});
  }
  return {copied:normalize(copied), skipped};
}
const numeric = v => v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v)) ? Number(v) : null;
export function usesState(uses) {
  const max = numeric(uses?.max);
  if (max === null || max <= 0) return null;
  const spent = numeric(uses?.spent);
  const value = numeric(uses?.value) ?? (spent === null ? null : max-spent);
  if (value === null) return null;
  const recharge = Array.from(uses?.recovery ?? []).find(r => r.period === "recharge");
  return {value:Math.max(0,Math.min(max,value)), max, recharge: !!recharge};
}
const counter = (v, max, label, kind = "uses") => ({text: v+"/"+max, description:label+" "+v+"/"+max, depleted:v <= 0, kind});
export function resourceState(item, activity, actor) {
  if (!item) return [];
  const targets = Array.from(activity?.consumption?.targets ?? []);
  const results = [];
  const itemUses = usesState(item.system?.uses);
  const activityUses = usesState(activity?.uses);
  if (activityUses) results.push(counter(activityUses.value, activityUses.max,
    activityUses.recharge ? "Recharge" : "Activity uses", "activity"));
  if (itemUses) results.push(counter(itemUses.value, itemUses.max,
    itemUses.recharge ? "Recharge" : "Item uses", "item"));
  // Only report definite legendary resource paths from configured consumption.
  for (const t of targets) {
    if (t.type !== "attribute" || !/^resources\.(legact|legres)\.value$/.test(t.target ?? "")) continue;
    const pool = actor?.system?.resources?.[t.target.split(".")[1]];
    const v = numeric(pool?.value), max = numeric(pool?.max);
    if (v !== null && max !== null && max > 0) results.push(counter(v,max,"Legendary resource","legendary"));
  }
  // All usable normal slots >= the spell's base level; separate pact pool when applicable.
  // Informative only: the system adjudicates casting mode, scaling and alternative resources.
  const level = numeric(item.system?.level);
  const mode = item.system?.preparation?.mode ?? item.system?.method;
  if (item.type === "spell" && level > 0 && activity?.consumption?.spellSlot === true && activity?.requiresSpellSlot !== false) {
    const spells = actor?.system?.spells ?? {};
    const pools = mode === "pact" ? [spells.pact].filter(p => (numeric(p?.level) ?? 0) >= level)
      : Array.from({length:10-level},(_,i) => spells["spell"+(level+i)]);
    const valid = pools.filter(p => numeric(p?.max) > 0 && numeric(p?.value) !== null);
    if (valid.length) {
      const sum = k => valid.reduce((n,p) => n+Number(p[k]),0);
      results.push(counter(sum("value"),sum("max"),"Eligible spell slots","slots"));
    }
  }
  return results;
}
export function activationType(item, activity) {
  const value = String(activity?.activation?.type ?? item?.system?.activation?.type ?? "special");
  const key = value.toLowerCase();
  if (key.includes("legend") || key.includes("epic")) return "legendary";
  return ["action","bonus","reaction","lair"].includes(key) ? key : "special";
}
export function chooseToken(controlled, current, options) {
  if (controlled.length > 1) return null;
  const npc = t => t?.actor?.type === "npc";
  if (controlled.length === 1) return options.selection && npc(controlled[0]) ? controlled[0] : null;
  return options.active && npc(current) ? current : null;
}
