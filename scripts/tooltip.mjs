/** Native D&D 5e tooltip adapter. The item/activity must belong to the live token actor. */
export const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g,
  c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

const nonempty = value => value != null && String(value).trim() !== "";
const display = value => {
  if (Array.isArray(value)) return value.map(v => display(v)).filter(Boolean).join(", ");
  if (typeof value === "object" && value) return display(value.label ?? value.formula ?? value.value);
  return nonempty(value) ? String(value) : "";
};
const activityName = (item,activity) => activity?.name && item.name !== activity.name
  ? item.name+" — "+activity.name : item.name;

/** Weapon activities often inherit range. Use the prepared system's own label, or the
 * item's unmodified range data rather than the activity's derived maximum range. */
export function rangeDisplay(item, activity) {
  const inherited = item.type === "weapon" && activity?.range?.override !== true;
  const labels = inherited ? item.labels : activity?.labels ?? item.labels;
  const label = display(labels?.range || labels?.reach);
  if (label) return label;
  const range = inherited ? item.system?.range : activity?.range ?? item.system?.range;
  if (!range) return "";
  const normal = range.value || range.reach;
  const long = range.long;
  if (normal) return [String(normal)+(long && Number(long)!==Number(normal) ? " / "+long : ""),range.units].filter(Boolean).join(" ");
  return display(range.units);
}

export function summary(item,activity,resources=[]) {
  const labels=activity?.labels ?? item.labels ?? {};
  const activation=activity?.activation ?? item.system?.activation;
  const kind=display(labels.activation) || [activation?.value,activation?.type].filter(Boolean).join(" ");
  const range=rangeDisplay(item,activity);
  const lines=[activityName(item,activity),kind,range && "Range: "+range,
    display(labels.toHit) && "Attack: "+display(labels.toHit),
    display(labels.damage) && "Damage: "+display(labels.damage),
    display(labels.save) && "Save: "+display(labels.save),
    ...resources.map(r=>r.description)].filter(Boolean);
  return lines;
}

function meaningful(html) {
  return Boolean(String(html ?? "").replace(/<[^>]*>/g,"").replace(/&nbsp;|&#160;/gi,"").trim())
    || /<(img|video|table)\b/i.test(String(html ?? ""));
}

/**
 * Native richTooltip resolves system enrichers, rules version, activity data and actor effects.
 * If a pinned activity has no own description, the item rich tooltip is deliberately preferred
 * so that monster statblock descriptions (often stored on the item) are not lost.
 */
export async function buildTooltip(item,activity,resources=[],TextEditor) {
  const lines=summary(item,activity,resources);
  const extras=lines.map(escapeHTML).join(" · ");
  const own=activity?.description?.value;
  const itemDescription=item.system?.description?.value ?? "";
  const rollData=activity?.getRollData?.() ?? item.getRollData?.() ?? item.actor?.getRollData?.();
  const options={extras,relativeTo:item,...(rollData ? {rollData}:{}),secrets:true};
  const candidates=activity && (meaningful(own) || !meaningful(itemDescription)) ? [activity,item] : [item,activity];
  for (const doc of candidates) {
    if (typeof doc?.richTooltip!=="function") continue;
    try {
      const result=await doc.richTooltip(options);
      if (result?.content) return {html:result.content,cssClass:Array.isArray(result.classes)?result.classes.join(" "):String(result.classes??"")};
    } catch (e) { console.debug("npc-combat-hud: rich tooltip unavailable", e); }
  }
  // Older system versions or non-standard documents: use Foundry's own enrichment pipeline.
  // Never pass raw unevaluated descriptions through a browser title attribute.
  const description=meaningful(own) ? own : itemDescription;
  let enriched="";
  if (meaningful(description) && typeof TextEditor?.enrichHTML==="function") {
    try { enriched=await TextEditor.enrichHTML(description,options); }
    catch(e) { console.debug("npc-combat-hud: description enrichment unavailable",e); }
  }
  return {html:'<section class="nch-rich-tooltip"><strong>'+escapeHTML(lines[0])+'</strong>'+
    lines.slice(1).map(line=>"<div>"+escapeHTML(line)+"</div>").join("")+
    (enriched?'<div class="nch-rich-description">'+enriched+'</div>':"")+"</section>",cssClass:"nch-tooltip"};
}
