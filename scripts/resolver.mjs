import { MODULE_ID, warn } from "./constants.mjs";

const maps = new Map();

const SHAPE_TYPES = new Set(["any", "rect", "polygon", "ellipse", "multipolygon"]);

const DEFAULT_SCENE_KEY = "default";

/* -------------------------------------------- */
/*  Registration                                */
/* -------------------------------------------- */

/**
 * @param {object} config
 * @returns {object|null}
 */
export function registerMap(config) {
    const map = buildMap(config);
    if (map) maps.set(map.id, map);
    return map;
}

/**
 * @param {object} config
 * @returns {object|null}
 */
export function buildMap(config) {
    if (!config || typeof config.id !== "string" || !config.id) {
        warn("registerMap: config needs a string id", config);
        return null;
    }
    if (!config.segments || typeof config.segments !== "object") {
        warn(`registerMap(${config.id}): config needs a segments object`);
        return null;
    }

    const segments = {};
    for (const [id, seg] of Object.entries(config.segments)) {
        if (!seg?.image && !seg?.src) {
            warn(`registerMap(${config.id}): segment "${id}" has no image; skipped`);
            continue;
        }
        segments[id] = { id, label: seg.label ?? id, src: seg.src ?? resolveAssetPath(seg.image) };
    }

    const scenes = normalizeScenes(config, segments);
    if (!scenes) return null;

    const zones = (config.zones ?? [])
        .map((zone, index) => normalizeZone(config.id, zone, index, segments, scenes))
        .filter(Boolean)
        .sort((a, b) => b.priority - a.priority || a.area - b.area || a.index - b.index);

    return {
        id: config.id,
        label: config.label ?? config.id,
        scenes,
        segments,
        zones,
    };
}

export function getMap(id) {
    return maps.get(id) ?? null;
}

export function listMaps() {
    return [...maps.values()];
}

function normalizeScenes(config, segments) {
    const raw = config.scenes ?? (config.scene ? { [DEFAULT_SCENE_KEY]: config.scene } : null);
    if (!raw || typeof raw !== "object" || !Object.keys(raw).length) {
        warn(`registerMap(${config.id}): config needs a scene or scenes entry`);
        return null;
    }
    const scenes = {};
    for (const [key, entry] of Object.entries(raw)) {
        if (!entry?.uuid && !entry?.compendiumSource && !entry?.name) {
            warn(`registerMap(${config.id}): scene "${key}" needs a uuid, compendiumSource or name; skipped`);
            continue;
        }
        let segment = entry.segment ?? null;
        if (segment && !segments[segment]) {
            warn(`registerMap(${config.id}): scene "${key}" names unknown segment "${segment}"; ignored`);
            segment = null;
        }
        scenes[key] = {
            key,
            uuid: entry.uuid ?? null,
            compendiumSource: entry.compendiumSource ?? null,
            name: entry.name ?? null,
            segment,
        };
    }
    return Object.keys(scenes).length ? scenes : null;
}

function normalizeZone(mapId, zone, index, segments, scenes) {
    const where = `registerMap(${mapId}) zone #${index}`;
    if (!zone || !segments[zone.segment]) {
        warn(`${where}: unknown segment "${zone?.segment}"; skipped`);
        return null;
    }
    const shape = zone.shape;
    const problem = validateShape(shape);
    if (problem) {
        warn(`${where}: ${problem}; skipped`, shape);
        return null;
    }
    const zoneScenes = zone.scene == null ? null : [].concat(zone.scene).map(String);
    const unknown = zoneScenes?.filter((key) => !scenes[key]) ?? [];
    if (unknown.length) {
        warn(`${where}: unknown scene key(s) ${unknown.join(", ")}; skipped`);
        return null;
    }
    const levels = zone.levels == null ? null : [].concat(zone.levels).map(String);
    return {
        segment: zone.segment,
        scenes: zoneScenes?.length ? zoneScenes : null,
        levels: levels?.length ? levels : null,
        priority: Number(zone.priority) || 0,
        shape,
        area: shapeArea(shape),
        index,
    };
}

function resolveAssetPath(path) {
    if (/^(https?:|data:|\/|modules\/|worlds\/|systems\/)/.test(path)) return path;
    return `modules/${MODULE_ID}/${path}`;
}

/* -------------------------------------------- */
/*  Scene matching                              */
/* -------------------------------------------- */

/**
 * @type {((scene: object) => object|null)|null}
 */
let sceneMapProvider = null;

export function setSceneMapProvider(fn) {
    sceneMapProvider = fn;
}

/**
 * @returns {{ map: object, sceneKey: string }|null}
 */
export function matchScene(scene) {
    if (!scene) return null;
    const own = sceneMapProvider?.(scene) ?? null;
    const base = matchBundled(scene);
    if (!own) return base;
    if (!base) return { map: own, sceneKey: Object.keys(own.scenes)[0] };
    return { map: layerMaps(own, base.map), sceneKey: base.sceneKey };
}

function matchBundled(scene) {
    const flagged = scene.getFlag?.(MODULE_ID, "map") ?? scene.flags?.[MODULE_ID]?.map;
    if (typeof flagged === "string" && flagged) {
        const [mapId, key] = flagged.split("/");
        const map = maps.get(mapId);
        if (map) {
            const sceneKey = key && map.scenes[key] ? key : Object.keys(map.scenes)[0];
            return { map, sceneKey };
        }
    }

    const source = scene._stats?.compendiumSource ?? null;
    for (const map of maps.values()) {
        for (const entry of Object.values(map.scenes)) {
            if (entry.uuid && entry.uuid === scene.uuid) return { map, sceneKey: entry.key };
            if (entry.compendiumSource && source && entry.compendiumSource === source) return { map, sceneKey: entry.key };
        }
    }
    for (const map of maps.values()) {
        for (const entry of Object.values(map.scenes)) {
            if (entry.name && entry.name === scene.name) return { map, sceneKey: entry.key };
        }
    }
    return null;
}

const layered = new WeakMap();

function layerMaps(own, base) {
    let byBase = layered.get(own);
    if (!byBase) layered.set(own, (byBase = new WeakMap()));
    let map = byBase.get(base);
    if (!map) {
        map = {
            id: `${own.id}+${base.id}`,
            label: base.label,
            scenes: base.scenes,
            segments: { ...base.segments, ...own.segments },
            zones: [...own.zones, ...base.zones],
        };
        byBase.set(base, map);
    }
    return map;
}

export function getMapForScene(scene) {
    return matchScene(scene)?.map ?? null;
}

/* -------------------------------------------- */
/*  Resolution                                  */
/* -------------------------------------------- */

/**
 * @param {object} map
 * @param {Scene} scene
 * @param {TokenDocument} token
 * @param {object} [position]
 * @param {string} [sceneKey]
 * @returns {string|null}
 */
export function resolveSegment(map, scene, token, position, sceneKey) {
    if (!map || !token) return null;
    const { x, y } = token.getCenterPoint(position);
    return resolvePoint(map, scene, x, y, position?.level ?? token.level ?? null, sceneKey);
}

export function resolvePoint(map, scene, x, y, levelId, sceneKey) {
    sceneKey ??= sceneKeyFor(map, scene);
    for (const zone of map.zones) {
        if (!sceneMatches(zone, sceneKey)) continue;
        if (!levelMatches(zone, scene, levelId)) continue;
        if (shapeContains(zone.shape, x, y)) return zone.segment;
    }
    return map.scenes[sceneKey]?.segment ?? null;
}

function sceneKeyFor(map, scene) {
    const match = matchScene(scene);
    if (match?.map === map) return match.sceneKey;
    return Object.keys(map.scenes)[0];
}

export function sceneMatches(zone, sceneKey) {
    return !zone.scenes || zone.scenes.includes(sceneKey);
}

export function levelMatches(zone, scene, levelId) {
    if (!zone.levels) return true;
    if (!levelId) return false;
    if (zone.levels.includes(levelId)) return true;
    const name = scene?.levels?.get?.(levelId)?.name;
    return !!name && zone.levels.includes(name);
}

/* -------------------------------------------- */
/*  Geometry                                    */
/* -------------------------------------------- */

function validateShape(shape) {
    if (!shape || !SHAPE_TYPES.has(shape.type)) return `shape.type must be one of ${[...SHAPE_TYPES].join(", ")}`;
    const finite = (...v) => v.every(Number.isFinite);
    switch (shape.type) {
        case "rect":
            return finite(shape.x, shape.y, shape.w, shape.h) && shape.w > 0 && shape.h > 0
                ? null
                : "rect needs numeric x, y and positive w, h";
        case "ellipse":
            return finite(shape.x, shape.y, shape.rx, shape.ry) && shape.rx > 0 && shape.ry > 0
                ? null
                : "ellipse needs numeric center x, y and positive rx, ry";
        case "polygon": {
            const p = shape.points;
            return Array.isArray(p) && p.length >= 6 && p.length % 2 === 0 && p.every(Number.isFinite)
                ? null
                : "polygon needs a flat [x0, y0, x1, y1, ...] array of at least 3 points";
        }
        case "multipolygon": {
            const r = shape.rings;
            return Array.isArray(r) && r.length && r.every((p) => Array.isArray(p) && p.length >= 6 && p.length % 2 === 0 && p.every(Number.isFinite))
                ? null
                : "multipolygon needs rings: an array of flat [x0, y0, x1, y1, ...] arrays of at least 3 points each";
        }
        default:
            return null;
    }
}

export function shapeContains(shape, x, y) {
    switch (shape.type) {
        case "any":
            return true;
        case "rect":
            return x >= shape.x && x <= shape.x + shape.w && y >= shape.y && y <= shape.y + shape.h;
        case "ellipse": {
            const dx = (x - shape.x) / shape.rx;
            const dy = (y - shape.y) / shape.ry;
            return dx * dx + dy * dy <= 1;
        }
        case "polygon":
            return pointInPolygon(shape.points, x, y);
        case "multipolygon": {
            let inside = false;
            for (const ring of shape.rings) if (pointInPolygon(ring, x, y)) inside = !inside;
            return inside;
        }
        default:
            return false;
    }
}

export function shapeArea(shape) {
    switch (shape.type) {
        case "rect":
            return shape.w * shape.h;
        case "ellipse":
            return Math.PI * shape.rx * shape.ry;
        case "polygon":
            return polygonArea(shape.points);
        case "multipolygon":
            return shape.rings.reduce((total, ring, i) => {
                const depth = shape.rings.filter((other, j) => j !== i && pointInPolygon(other, ring[0], ring[1])).length;
                return total + (depth % 2 ? -1 : 1) * polygonArea(ring);
            }, 0);
        default:
            return Infinity;
    }
}

function polygonArea(p) {
    let sum = 0;
    for (let i = 0; i < p.length; i += 2) {
        const j = (i + 2) % p.length;
        sum += p[i] * p[j + 1] - p[j] * p[i + 1];
    }
    return Math.abs(sum) / 2;
}

function pointInPolygon(points, x, y) {
    let inside = false;
    const n = points.length;
    for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
        const xi = points[i];
        const yi = points[i + 1];
        const xj = points[j];
        const yj = points[j + 1];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
}
