# NPC Combat HUD — 0.1.1 (preview)

A lightweight, GM-only manually curated combat bar for Foundry VTT **v14** and the D&D 5e system. It does not replace or require Token Action HUD, Argon, Bakana's Action Display or any other HUD.

## Install from Foundry

In **Setup → Add-on Modules → Install Module**, paste this Manifest URL:

`https://raw.githubusercontent.com/Yax74/npc-combat-hud/main/module.json`

The repository hosts a versioned install archive and a stable manifest for updates.

## Install manually

1. Stop the Foundry server or log out of any active world.
2. Extract the archive into the Foundry User Data **Data/modules** directory. The path must be `Data/modules/npc-combat-hud/module.json`.
3. Restart Foundry, open your D&D 5e world, enable **NPC Combat HUD** under Manage Modules and reload.
4. Select one NPC token. The bar is empty and invisible initially.
5. Press **Ctrl+Shift+H** (rebindable under Configure Controls) or right-click the token and choose the swords icon in the native HUD when available.
6. Drag an existing item or activity from the NPC's sheet into the plus slot. Alternatively, click plus and choose an existing item. If an item has multiple activities, pick one, or choose the whole item to let D&D 5e choose at execution time.
7. Drag pinned buttons to reorder them. Click the red x to remove a pin, or right-click for item-sheet/removal options. Click the checkmark to lock the bar.
8. Left-click a locked button to use it through D&D 5e's normal workflow. Right-click to open the item sheet.

### Other features

- Per-world-actor pin order inherited by linked and unlinked placed tokens.
- Token-local item lookup and execution: the module never rolls from the world actor instead of the placed token's synthetic actor.
- No auto-population, no item creation, no custom attack/damage/target calculations or resource modifications.
- GM only / NPC only. Multiple selections and character actors hide the bar.
- Optional current combatant when no token is controlled, and combat-only visibility.
- Configurable icon size, columns, labels, counters and vertical gap.
- Actual NPC item artwork with colour-coded action shapes (square action, diamond bonus action, circle reaction, hexagon legendary/epic, octagon lair, rounded special); square hit targets, inline gear, wrapped rows, edge handling and dynamic token tracking.
- Native D&D 5e rich item/activity tooltips resolve dynamic enrichers using the live token actor’s roll data; fallback uses Foundry’s TextEditor enrichment. Weapon range uses the system’s inherited weapon label.
- Item/activity uses, recharge and eligible spell-slot pools; configured legendary resource paths where recognisable.
- Copy and paste layout within a GM session. Matches items by unique exact name/type and activities by unique exact name/type. Requires confirmation before replacing pins. Incompatible or ambiguous entries are skipped.
- Clear-all affects pins only, never items.

### Important limitations

- Version 0.1.1 is a preview targeting Foundry v14 and the D&D 5e Activities API (minimum 5.2.0). The initial preview was exercised in the user’s world; this updated build has only been tested with automated simulated integration. Verify the new rich-tooltip behavior against your installed D&D 5e build.
- MIDI-QoL should intercept the native item/activity usage flow. Actual workflows with MIDI-QoL, Ripper's Cover, Better Levels, Dice So Nice and custom macro effects must be tested in-world. The module deliberately does not call MIDI-specific APIs directly or override core HUD classes.
- Resource colours/counters are advisory. Greyed-out buttons still invoke the native workflow, which decides whether the activity is usable (alternate resource choices, upcasting, consumed resources and overrides may matter). Custom Epic Action resource pools and custom flags need explicit integration if not represented by supported standard usage fields.
- The main shared actor layout accepts only items/activities present on the world actor. If a token has a unique item only on that synthetic actor, it is not pinnable in this version; add it to the base actor or use Token Action HUD. Missing items are hidden in combat mode and removable in editing mode.
- Native token HUD button insertion uses Foundry's token HUD render hook; if another module changes that markup, the keyboard shortcut is the supported fallback.
- The bar may change sides near the bottom of the viewport. Keep the NPC sheet positioned so the bar is reachable for drag and drop.
- The repository contains a versioned install archive in `dist/`. The public manifest points directly to that archive; a separate GitHub Release is not required.

## Tests

Run from this directory with Node.js:

```sh
node --test tests/*.test.mjs
```

Fifteen tests pass in the development environment, covering pin normalization/reordering, item/activity resolution, copy mapping, counters, NPC filtering, rich-tooltip selection and fallback, range inheritance, and a simulated DOM/Foundry hook integration flow. That integration exercises dragging, rejecting unrelated actor items, reordering, synthetic actor execution, live counter updates, token position, selection switching, pin removal and scene cleanup, live tooltip refresh, actual item artwork, activation classes, and inline cog.

An optional Chromium + Playwright test is included (install Playwright and Chromium; run `node tests/smoke.cjs` or supply `CHROMIUM_PATH`). The browser binary was unavailable in the development environment, so this test has not been run successfully.

### Live-world acceptance checklist

- Select empty NPC, configure via Ctrl+Shift+H, drag an attack, a spell with multiple activities and a rechargeable feature.
- Confirm other NPCs are empty and PCs never display a bar; clone the same unlinked NPC and verify pin layout inheritance with independent usage counters.
- Roll an attack against a targeted PC with MIDI-QoL, cover and levels enabled. Check the correct source token, target, chat card, effects, costs and dice animation.
- Cast a spell using higher-level slots and verify availability counters; test depleted recharge, reaction, legendary and custom Epic Actions.
- Pan/zoom, move token, switch scenes, select multiple tokens and verify the HUD tracks and cleans up.
- Test saving/reloading layouts, copying to another monster, missing/deleted items, and both Foundry themes.

## Changelog

### 0.1.1
- Replace raw tooltip text with native rich item/activity tooltips and live roll data.
- Correct inherited weapon range and avoid duplicated distances.
- Use item artwork instead of generic activity icons.
- Add distinct activation silhouettes and move the edit cog inline.

## Implementation

This is an independent implementation informed by the documented D&D 5e activity API and the design of Bakana's Action Display. No upstream code or assets are included. Foundry's native token-coordinate conversion positions a small HTML overlay; pin references are stored in actor flags. There are no runtime third-party dependencies.
