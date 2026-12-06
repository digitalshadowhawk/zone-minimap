import { log } from "../scripts/constants.mjs";
import { levelMatches, matchScene, sceneMatches } from "../scripts/resolver.mjs";

const STRINGS = {
    copied: "Copied to clipboard (also logged to the console).",
    noDrawings: "Select one or more Drawings first.",
    noRegions: "Select one or more Regions first.",
    emptyRegion: 'Region "{name}" has no shapes; skipped.',
    noMap: "No minimap is configured for this scene.",
    rotationIgnored: "A selected Drawing is rotated; rotation is ignored, so the zone won't match the drawing.",
    unsupportedDrawing: "Text drawings can't be turned into zones; skipped.",
};
const localize = (key, data = {}) => STRINGS[key].replace(/\{(\w+)\}/g, (_, k) => data[k] ?? "");

Hooks.on("canvasReady", () => redrawZoneOverlay());
Hooks.on("canvasTearDown", () => onCanvasTearDown());
Hooks.on("controlToken", () => redrawZoneOverlay());

const PALETTE = [0xe6194b, 0x3cb44b, 0x4363d8, 0xf58231, 0x911eb4, 0x42d4f4, 0xf032e6, 0xbfef45, 0xfabed4, 0xdcbeff];

const round = (n) => Math.round(n);

async function copy(text) {
    try {
        await game.clipboard.copyPlainText(text);
        ui.notifications.info(localize("copied"));
    } catch {}
}

/* -------------------------------------------- */
/*  Scene info                                  */
/* -------------------------------------------- */

export async function sceneInfo() {
    const scene = canvas.scene;
    if (!scene) return null;
    const levels = scene.levels?.map((l) => ({ id: l.id, name: l.name, bottom: l.elevation?.bottom, top: l.elevation?.top })) ?? [];
    const info = {
        name: scene.name,
        uuid: scene.uuid,
        compendiumSource: scene._stats?.compendiumSource ?? null,
        viewedLevel: canvas.level ? { id: canvas.level.id, name: canvas.level.name } : null,
        levels,
    };
    const match = matchScene(scene);
    if (match) info.matched = { map: match.map.id, scene: match.sceneKey };
    log("scene info", info);
    if (levels.length) console.table(levels);

    const block = { uuid: info.uuid };
    if (info.compendiumSource) block.compendiumSource = info.compendiumSource;
    block.name = info.name;
    const text = `"${slugify(info.name)}": ${JSON.stringify(block)},`;
    console.log(text);
    await copy(text);
    return info;
}

/* -------------------------------------------- */
/*  Regions -> zones                            */
/* -------------------------------------------- */

function defaultSceneKey(option) {
    if (option !== undefined) return option;
    const match = matchScene(canvas.scene);
    if (match && Object.keys(match.map.scenes).length > 1) return match.sceneKey;
    return null;
}

function zoneEntry({ scene, segment, levels, priority, shape }) {
    const zone = {};
    if (scene) zone.scene = scene;
    zone.segment = segment;
    if (levels?.length) zone.levels = levels;
    zone.priority = priority;
    zone.shape = shape;
    return zone;
}

/**
 * @param {object} [options]
 * @param {string} [options.segment]
 * @param {number} [options.priority=10]
 * @param {string[]|null} [options.levels]
 * @param {string|null} [options.scene]
 */
export async function dumpRegions({ segment, priority = 10, levels, scene: sceneKey } = {}) {
    const regions = canvas.regions?.controlled ?? [];
    if (!regions.length) {
        ui.notifications.warn(localize("noRegions"));
        return [];
    }

    const scene = canvas.scene;
    const key = defaultSceneKey(sceneKey);
    const zones = [];
    for (const region of regions) {
        const doc = region.document;
        const rings = (doc.polygons ?? []).map((poly) => closeRing(poly.points.map(round))).filter((r) => r.length >= 6);
        if (!rings.length) {
            ui.notifications.warn(localize("emptyRegion", { name: doc.name }));
            continue;
        }

        let zoneLevels = levels;
        if (zoneLevels === undefined) {
            const ids = Array.from(doc.levels ?? []);
            zoneLevels = ids.length ? ids.map((id) => levelRef(scene, scene.levels?.get(id) ?? { id })) : null;
        }

        const shape = rings.length === 1 ? { type: "polygon", points: rings[0] } : { type: "multipolygon", rings };
        zones.push(zoneEntry({ scene: key, segment: segment ?? slugify(doc.name), levels: zoneLevels, priority, shape }));
    }

    const text = zones.map((z) => `${JSON.stringify(z)},`).join("\n");
    console.log(text);
    await copy(text);
    return zones;
}

function closeRing(points) {
    const n = points.length;
    if (n >= 8 && points[0] === points[n - 2] && points[1] === points[n - 1]) points.length = n - 2;
    return points;
}

function slugify(name) {
    return (
        String(name ?? "")
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-+|-+$/g, "") || "TODO"
    );
}

/* -------------------------------------------- */
/*  Drawings -> zones                           */
/* -------------------------------------------- */

/**
 * @param {object} [options]
 * @param {string} [options.segment="TODO"]
 * @param {number} [options.priority=10]
 * @param {string[]|null} [options.levels]
 * @param {string|null} [options.scene] 
 */
export async function dumpZones({ segment = "TODO", priority = 10, levels } = {}) {
    const drawings = canvas.drawings?.controlled ?? [];
    if (!drawings.length) {
        ui.notifications.warn(localize("noDrawings"));
        return [];
    }

    if (levels === undefined) levels = canvas.level ? [levelRef(canvas.scene, canvas.level)] : null;
    const key = defaultSceneKey(sceneKey);

    const zones = [];
    for (const drawing of drawings) {
        const shape = drawingToShape(drawing.document);
        if (!shape) continue;
        zones.push(zoneEntry({ scene: key, segment, levels, priority, shape }));
    }

    const text = zones.map((z) => `${JSON.stringify(z)},`).join("\n");
    console.log(text);
    await copy(text);
    return zones;
}

function levelRef(scene, level) {
    if (!level.name) return level.id;
    const sameName = scene.levels?.filter((l) => l.name === level.name) ?? [];
    return level.name && sameName.length === 1 ? level.name : level.id;
}

function drawingToShape(doc) {
    const types = CONST.DRAWING_TYPES ?? {};
    const { x, y, rotation, shape } = doc;
    if (rotation) ui.notifications.warn(localize("rotationIgnored"));

    switch (shape.type) {
        case types.RECTANGLE ?? "r":
            return { type: "rect", x: round(x), y: round(y), w: round(shape.width), h: round(shape.height) };
        case types.ELLIPSE ?? "e":
            return {
                type: "ellipse",
                x: round(x + shape.width / 2),
                y: round(y + shape.height / 2),
                rx: round(shape.width / 2),
                ry: round(shape.height / 2),
            };
        case types.POLYGON ?? "p":
        case types.FREEHAND ?? "f": {
            const points = closeRing(shape.points.map((v, i) => round(v + (i % 2 ? y : x))));
            return { type: "polygon", points };
        }
        default:
            ui.notifications.warn(localize("unsupportedDrawing"));
            return null;
    }
}

/* -------------------------------------------- */
/*  Debug overlay                               */
/* -------------------------------------------- */

let overlay = null;
let overlayEnabled = false;

/**
 * @param {boolean} [force]
 * @returns {boolean}
 */
export function toggleZoneOverlay(force) {
    overlayEnabled = force ?? !overlayEnabled;
    redrawZoneOverlay();
    return overlayEnabled;
}

export function redrawZoneOverlay() {
    clearOverlay();
    if (!overlayEnabled || !canvas.ready) return;

    const scene = canvas.scene;
    const match = matchScene(scene);
    const map = match?.map;
    if (!map) {
        ui.notifications.warn(localize("noMap"));
        return;
    }

    const levelId = canvas.level?.id ?? null;
    const segmentIds = Object.keys(map.segments);
    const TextClass = foundry.canvas?.containers?.PreciseText ?? PIXI.Text;

    overlay = new PIXI.Container();
    overlay.eventMode = "none";

    for (const zone of map.zones) {
        if (zone.shape.type === "any" || !sceneMatches(zone, match.sceneKey) || !levelMatches(zone, scene, levelId)) continue;
        const color = PALETTE[segmentIds.indexOf(zone.segment) % PALETTE.length];

        const g = new PIXI.Graphics();
        g.lineStyle(4, color, 0.9);
        g.beginFill(color, 0.15);
        const s = zone.shape;
        if (s.type === "rect") g.drawRect(s.x, s.y, s.w, s.h);
        else if (s.type === "ellipse") g.drawEllipse(s.x, s.y, s.rx, s.ry);
        else if (s.type === "polygon") g.drawPolygon(s.points);
        g.endFill();
        if (s.type === "multipolygon") for (const ring of s.rings) g.drawPolygon(ring);
        overlay.addChild(g);

        const center = shapeCenter(s);
        if (center) {
            const style = new PIXI.TextStyle({ fontSize: 32, fill: color, stroke: 0x000000, strokeThickness: 5, fontWeight: "bold" });
            const label = new TextClass(`${zone.segment} · p${zone.priority}`, style);
            label.anchor.set(0.5);
            label.position.set(center.x, center.y);
            overlay.addChild(label);
        }
    }

    canvas.interface.addChild(overlay);
}

function clearOverlay() {
    if (overlay && !overlay.destroyed) overlay.destroy({ children: true });
    overlay = null;
}

export function onCanvasTearDown() {
    if (overlay && overlay.parent) overlay.parent.removeChild(overlay);
    clearOverlay();
}

/* -------------------------------------------- */
/*  Helpers                                     */
/* -------------------------------------------- */

function shapeCenter(shape) {
    switch (shape.type) {
        case "rect":
            return { x: shape.x + shape.w / 2, y: shape.y + shape.h / 2 };
        case "ellipse":
            return { x: shape.x, y: shape.y };
        case "polygon": {
            const p = shape.points;
            let x = 0;
            let y = 0;
            for (let i = 0; i < p.length; i += 2) {
                x += p[i];
                y += p[i + 1];
            }
            const n = p.length / 2;
            return { x: x / n, y: y / n };
        }
        case "multipolygon": {
            const largest = shape.rings.reduce((a, b) => (ringArea(b) > ringArea(a) ? b : a));
            return shapeCenter({ type: "polygon", points: largest });
        }
        default:
            return null;
    }
}

function ringArea(p) {
    let sum = 0;
    for (let i = 0; i < p.length; i += 2) {
        const j = (i + 2) % p.length;
        sum += p[i] * p[j + 1] - p[j] * p[i + 1];
    }
    return Math.abs(sum) / 2;
}
