# Zone Minimap

A Foundry VTT v14 module that shows a small minimap in the corner of the screen, telling players which section of a large, multi-level map their token is in.

Sections are defined in code as **zones**: areas in scene coordinates, each valid on one or more scene levels. The GM doesn't draw or configure anything; if a scene has a minimap configured, the HUD just appears.

Ships with a configuration for **Arudora Isle** (*Bastion of Blasphemies*).

## How it works

- A **map** covers one or more scenes and has a set of **segments**. Each segment is one image the HUD can show (for example "Haunted Shore" or "Castle Grounds").
- Each scene the map covers is an entry in `scenes`. An entry can show one segment for the whole scene, or leave it to zones.
- A **zone** is a rectangle, ellipse, polygon, multipolygon (pieces and holes) or `any` (catch-all), plus the scenes and levels it applies to and a priority. A segment can have any number of zones.
- When the tracked token moves, the module takes the zones for the current scene and the token's level, finds the ones containing the token's center, and shows the segment of the highest-priority one. Ties go to the smaller zone. If no zone matches, the scene entry's own segment (if it has one) is shown.
- If the token is in a gap (a wall or doorway) that nothing covers, the previous segment stays up.
- On a scene that also has a bundled configuration, your Regions are layered on top of it: they're checked first, and the bundled configuration applies anywhere none of them does. To replace a bundled setup entirely, add one big low-priority Region covering the whole map.

This handles the awkward cases:

- **A dungeon split across several scenes**: one map with a scene entry per scene. Scenes that are a single section just name their segment; scenes split into sections use zones.
- **A segment spanning several levels**: give it zones on each level, or one zone listing several levels.
- **Overlapping areas**: a room that exists on two levels at the same x/y is separated by the level filter. Zones overlapping on the *same* level are settled by `priority`.
- **Ring-shaped areas**: use a low-priority `any` zone as the background segment and put higher-priority zones on top, so there's no need to trace holes.

### Which token is tracked

- **Players**: an owned token they control, otherwise their assigned character's token on the scene.
- **GM**: the controlled token. With nothing controlled, the GM sees no minimap.

## Settings (per client)

Show minimap, position (next to the scene navigation by default, or any corner of the play area), size (the longer side in pixels; the other side follows the current image's shape), opacity, and whether to show the section name. There's also an unbound **Toggle Minimap** keybinding.

## Map configuration format

### One map, several scenes

```js
export default {
    id: "seven-dooms-pit",
    label: "The Pit",

    // One entry per scene, keyed by a short name you choose.
    scenes: {
        // The whole scene is one section.
        "pit-1": { uuid: "Scene.AbC123...", name: "The Pit: Level 1", segment: "pit-1" },
        "pit-2": { uuid: "Scene.DeF456...", name: "The Pit: Level 2", segment: "pit-2" },
        // Split into sections by zones.
        "pit-3": { uuid: "Scene.GhI789...", name: "The Pit: Level 3" },
    },

    segments: {
        "pit-1":      { label: "Level 1",            image: "assets/minimaps/seven-dooms/pit-1.webp" },
        "pit-2":      { label: "Level 2",            image: "assets/minimaps/seven-dooms/pit-2.webp" },
        "pit-3-west": { label: "Level 3, West Wing", image: "assets/minimaps/seven-dooms/pit-3-west.webp" },
        "pit-3-east": { label: "Level 3, East Wing", image: "assets/minimaps/seven-dooms/pit-3-east.webp" },
    },

    zones: [
        { scene: "pit-3", segment: "pit-3-west", priority: 0,  shape: { type: "any" } },
        { scene: "pit-3", segment: "pit-3-east", priority: 10, shape: { type: "polygon", points: [/* ... */] } },
    ],
};
```

### One scene, several levels

A map with a single scene can use the `scene: {...}` shorthand in place of `scenes`, and its zones don't need a `scene` key:

```js
export default {
    id: "arudora-isle",
    label: "Arudora Isle",
    scene: { uuid: "Scene.z8wkbcziQufR7jWG", name: "Arudora Isle" },
    segments: {
        "haunted-shore":  { label: "Haunted Shore",  image: "assets/minimaps/arudora-isle/haunted-shore.webp" },
        "castle-grounds": { label: "Castle Grounds", image: "assets/minimaps/arudora-isle/castle-grounds.webp" },
    },
    zones: [
        { segment: "haunted-shore",  levels: ["Ground"], priority: 0,  shape: { type: "any" } },
        { segment: "castle-grounds", levels: ["Ground"], priority: 10, shape: { type: "polygon", points: [/* ... */] } },
        { segment: "castle-grounds", levels: ["Cellar"], priority: 10, shape: { type: "rect", x: 1000, y: 6400, w: 2400, h: 2300 } },
    ],
};
```

### Fields

| Field | Notes |
|---|---|
| `scenes.<key>` | How to recognise the scene: any of `uuid`, `compendiumSource`, `name`. Optional `segment`: what the whole scene shows when no zone matches. |
| `scene` | Shorthand for a single scene entry. |
| `segments.<id>.image` | Relative paths are relative to this module's folder. Paths starting with `modules/`, `worlds/`, `systems/`, `/` or `http` are used as-is. |
| `zones[].scene` | Scene key, or an array of them. Leave it out to apply on every scene of the map. |
| `zones[].levels` | Level ids or names. Leave it out to apply on every level. |
| `zones[].priority` | Higher wins. Default `0`. |
| `zones[].shape` | `{ type: "rect", x, y, w, h }`, `{ type: "ellipse", x, y, rx, ry }` (center and radii), `{ type: "polygon", points: [x0, y0, x1, y1, ...] }`, `{ type: "multipolygon", rings: [[...], [...]] }`, or `{ type: "any" }`. Coordinates are canvas coordinates, the same ones tokens and drawings use. |

### How scenes are matched

1. The scene flag `flags.zone-minimap.map`, set to `"map-id"` or `"map-id/scene-key"`: a manual override for scenes nothing else matches.
2. `uuid` or `compendiumSource`. **Prefer `uuid`**: scenes imported from an adventure module keep their ids, so the uuid is the same in every world. Adventure imports often have no `compendiumSource` at all.
3. `name`, as a fallback. It breaks if the GM renames the scene, so keep it alongside `uuid`, not instead of it.

Bundled maps live in `scripts/maps/` and are listed in `scripts/maps/index.mjs`.

### Registering a map from another module

```js
Hooks.once("zone-minimap.ready", (api) => {
    api.registerMap(myMapConfig);
});
```

## Authoring a map

The authoring helpers live in `tools/dev.mjs`. They aren't part of a release, so use a dev install (a git checkout in your `Data/modules` folder). As GM, on the scene you're authoring, load them from the console:

```js
const dev = await import("/modules/zone-minimap/tools/dev.mjs");
```

1. **Scene and levels**: run `dev.sceneInfo()` on each scene. It logs the scene's ids, which map and scene key it already matches (if any), and a table of level ids and names. It copies a ready-made `scenes` entry (`"scene-name": { uuid, name }`) to the clipboard.
2. **Zones from Regions (recommended)**: make a Region per area, building its shape with **Create Shapes from Controlled Walls** from the walls the scene already has, and set its levels. Name each Region after its segment (`castle-grounds`). Select them and run `dev.dumpRegions()`. It copies one zone per Region, using the Region's finished polygons (holes and multiple pieces included) and its levels. Paste them into `zones`. The Regions only exist in your world, so delete them afterwards if you like. Options: `segment` (overrides the Region names), `priority` (default 10), `levels` (an array, or `null` for every level) and `scene`.

   In a multi-scene map, each zone gets the viewed scene's key automatically once that scene is in the config. When you're adding a scene the config doesn't have yet, pass it: `dev.dumpRegions({ scene: "pit-3" })`.

   **Zones from Drawings**: for areas with no walls to build from, draw rectangles, ellipses, polygons or freehand shapes (unrotated), select them, and run `dev.dumpZones({ segment: "castle-grounds" })`. It uses the level you're viewing. Same options.
3. **Check**: reload, import the tools again, and run `dev.toggleZoneOverlay()` to draw the configured zones for the viewed level, tinted by segment. It redraws when the scene changes or you control a token; `dev.redrawZoneOverlay()` forces a redraw.

## Requirements

- Foundry VTT v14

## Installation

In Foundry's **Add-on Modules** tab, choose **Install Module** and paste this manifest URL:

```
https://github.com/digitalshadowhawk/zone-minimap/releases/latest/download/module.json
```

## Map images

The bundled Arudora Isle minimaps are simplified silhouettes hand-traced from the adventure's maps. They contain no Paizo artwork.

## License

MIT. See [LICENSE](LICENSE).
