import { MODULE_ID } from "./constants.mjs";
import { buildMap, setSceneMapProvider } from "./resolver.mjs";

export const BEHAVIOR_TYPE = `${MODULE_ID}.zone`;

/* -------------------------------------------- */
/*  Behavior type                               */
/* -------------------------------------------- */

export function defineBehaviorType() {
    const fields = foundry.data.fields;

    return class MinimapZoneBehavior extends foundry.data.regionBehaviors.RegionBehaviorType {
        static LOCALIZATION_PREFIXES = [`${MODULE_ID}.behavior`];

        static defineSchema() {
            return {
                image: new fields.FilePathField({ categories: ["IMAGE"], required: true, nullable: true, initial: null }),
                label: new fields.StringField({ required: true, blank: true, initial: "" }),
                priority: new fields.NumberField({ required: true, nullable: false, integer: true, initial: 10 }),
            };
        }

        static events = {};
    };
}

export function registerBehaviorType() {
    CONFIG.RegionBehavior.dataModels[BEHAVIOR_TYPE] = defineBehaviorType();
    CONFIG.RegionBehavior.typeIcons[BEHAVIOR_TYPE] = "fa-solid fa-map";
    CONFIG.RegionBehavior.typeLabels[BEHAVIOR_TYPE] = `TYPES.RegionBehavior.${BEHAVIOR_TYPE}`;
    setSceneMapProvider(getSceneMap);
}

/* -------------------------------------------- */
/*  Scene maps                                  */
/* -------------------------------------------- */

const cache = new Map();

export function invalidateScene(sceneId) {
    if (sceneId) cache.delete(sceneId);
    else cache.clear();
}

export function getSceneMap(scene) {
    if (!scene?.id) return null;
    if (!cache.has(scene.id)) cache.set(scene.id, buildSceneMap(scene));
    return cache.get(scene.id);
}

export function sceneConfig(scene) {
    const segments = {};
    const fallbackLabels = {};
    const zones = [];

    for (const region of scene.regions ?? []) {
        const behaviors = region.behaviors?.filter((b) => b.type === BEHAVIOR_TYPE && !b.disabled && b.system?.image) ?? [];
        if (!behaviors.length) continue;

        const rings = (region.polygons ?? []).map((poly) => closeRing([...poly.points].map(Math.round))).filter((r) => r.length >= 6);
        if (!rings.length) continue;
        const shape = rings.length === 1 ? { type: "polygon", points: rings[0] } : { type: "multipolygon", rings };
        const levels = Array.from(region.levels ?? []);

        for (const behavior of behaviors) {
            const { image, label, priority } = behavior.system;
            // The image is the segment's identity; the first label given for it wins.
            segments[image] ??= { src: image, label: "" };
            if (!segments[image].label && label) segments[image].label = label;
            fallbackLabels[image] ??= region.name || fileLabel(image);

            const zone = { segment: image, priority, shape };
            if (levels.length) zone.levels = levels;
            zones.push(zone);
        }
    }

    if (!zones.length) return null;
    for (const [image, seg] of Object.entries(segments)) seg.label ||= fallbackLabels[image];
    return {
        id: `scene:${scene.id}`,
        label: scene.name,
        scene: { uuid: scene.uuid, name: scene.name },
        segments,
        zones,
    };
}

function buildSceneMap(scene) {
    const config = sceneConfig(scene);
    return config ? buildMap(config) : null;
}

/* -------------------------------------------- */
/*  Export                                      */
/* -------------------------------------------- */

/**
 * @param {Scene} [scene=canvas.scene]
 * @returns {string|null}
 */
export async function exportSceneConfig(scene = canvas.scene) {
    const config = scene ? sceneConfig(scene) : null;
    if (!config) {
        ui.notifications.warn(game.i18n.localize(`${MODULE_ID}.export.empty`));
        return null;
    }

    const ids = new Map();
    const used = new Set();
    const segments = {};
    for (const [image, seg] of Object.entries(config.segments)) {
        let id = slugify(seg.label) || "segment";
        for (let n = 2; used.has(id); n++) id = `${slugify(seg.label) || "segment"}-${n}`;
        used.add(id);
        ids.set(image, id);
        const rooted = /^(https?:|data:|\/|modules\/|worlds\/|systems\/)/.test(image);
        segments[id] = { label: seg.label, image: rooted ? image : `/${image}` };
    }

    const levelName = (levelId) => {
        const level = scene.levels?.get(levelId);
        if (!level?.name) return levelId;
        const sameName = scene.levels.filter((l) => l.name === level.name);
        return sameName.length === 1 ? level.name : levelId;
    };

    const zoneLines = config.zones.map((z) => {
        const zone = { segment: ids.get(z.segment) };
        if (z.levels) zone.levels = z.levels.map(levelName);
        zone.priority = z.priority;
        zone.shape = z.shape;
        return `        ${JSON.stringify(zone)},`;
    });

    const id = slugify(scene.name) || scene.id;
    const text = [
        `// Exported from "${scene.name}" by Zone Minimap.`,
        `export default {`,
        `    id: ${JSON.stringify(id)},`,
        `    label: ${JSON.stringify(scene.name)},`,
        `    scene: ${JSON.stringify({ uuid: scene.uuid, name: scene.name })},`,
        `    segments: ${JSON.stringify(segments, null, 4).replace(/\n/g, "\n    ")},`,
        `    zones: [`,
        ...zoneLines,
        `    ],`,
        `};`,
        ``,
    ].join("\n");

    console.log(text);
    try {
        await game.clipboard.copyPlainText(text);
        ui.notifications.info(game.i18n.localize(`${MODULE_ID}.export.copied`));
    } catch {}
    return text;
}

/* -------------------------------------------- */
/*  Helpers                                     */
/* -------------------------------------------- */

function closeRing(points) {
    const n = points.length;
    if (n >= 8 && points[0] === points[n - 2] && points[1] === points[n - 1]) points.length = n - 2;
    return points;
}

function slugify(name) {
    return String(name ?? "")
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
}

function fileLabel(path) {
    const file = String(path).split("/").pop() ?? "";
    return decodeURIComponent(file.replace(/\.[^.]+$/, "")).replace(/[-_]+/g, " ");
}
