import { MODULE_ID } from "./constants.mjs";
import { getMap, getMapForScene, listMaps, matchScene, registerMap, resolvePoint, resolveSegment } from "./resolver.mjs";
import { MinimapHUD } from "./hud.mjs";
import { exportSceneConfig, getSceneMap, invalidateScene, registerBehaviorType } from "./region-zones.mjs";
import bundledMaps from "./maps/index.mjs";

const hud = new MinimapHUD();

let last = { sceneId: null, tokenId: null, segment: null };
let hiddenByKeybind = false;

const POSITION_KEYS = ["x", "y", "level", "width", "height"];

/* -------------------------------------------- */
/*  Registration                                */
/* -------------------------------------------- */

Hooks.once("init", () => {
    registerSettings();
    registerBehaviorType();

    game.keybindings.register(MODULE_ID, "toggle", {
        name: `${MODULE_ID}.keybindings.toggle.name`,
        hint: `${MODULE_ID}.keybindings.toggle.hint`,
        editable: [],
        onDown: () => {
            hiddenByKeybind = !hiddenByKeybind;
            refresh();
            return true;
        },
    });

    for (const config of bundledMaps) registerMap(config);
});

Hooks.once("ready", () => {
    hud.mount();

    const api = {
        registerMap: (config) => {
            const map = registerMap(config);
            refresh();
            return map;
        },
        getMap,
        getMapForScene,
        matchScene,
        listMaps,
        resolveSegment,
        resolvePoint,
        refresh,
        getSceneMap,
        exportSceneConfig,
    };
    const module = game.modules.get(MODULE_ID);
    if (module) module.api = api;

    Hooks.callAll(`${MODULE_ID}.ready`, api);
    refresh();
});

function registerSettings() {
    const onChange = () => {
        hud.applySettings();
        refresh();
    };
    const setting = (key, data) =>
        game.settings.register(MODULE_ID, key, {
            name: `${MODULE_ID}.settings.${key}.name`,
            hint: `${MODULE_ID}.settings.${key}.hint`,
            scope: "client",
            config: true,
            onChange,
            ...data,
        });

    setting("enabled", { type: Boolean, default: true });
    setting("corner", {
        type: String,
        default: "scene-nav",
        choices: Object.fromEntries(
            ["scene-nav", "top-right", "top-left", "bottom-right", "bottom-left"].map((c) => [c, `${MODULE_ID}.settings.corner.choices.${c}`]),
        ),
    });
    setting("size", { type: Number, default: 240, range: { min: 120, max: 480, step: 10 } });
    setting("opacity", { type: Number, default: 0.9, range: { min: 0.2, max: 1, step: 0.05 } });
    setting("showLabel", { type: Boolean, default: true });
}

/* -------------------------------------------- */
/*  Hooks                                       */
/* -------------------------------------------- */

Hooks.on("canvasReady", () => {
    last = { sceneId: null, tokenId: null, segment: null };
    refresh();
});

Hooks.on("canvasTearDown", () => {
    hud.hide();
});

Hooks.on("controlToken", () => {
    refresh();
});

Hooks.on("moveToken", (doc, movement) => {
    if (doc.parent !== canvas.scene) return;
    const destination = movement?.destination;
    const apply = () => {
        if (getTrackedToken()?.id === doc.id) refresh({ tokenId: doc.id, position: destination });
    };
    const ended = movement?.animation?.ended;
    if (ended?.then) ended.then(apply, apply);
    else apply();
});

Hooks.on("updateToken", (doc, changes, options) => {
    if (doc.parent !== canvas.scene) return;
    if (!POSITION_KEYS.some((k) => k in changes)) return;
    if (options?.movement?.[doc.id]) return;
    refresh();
});

Hooks.on("createToken", (doc) => {
    if (doc.parent === canvas.scene) refresh();
});

Hooks.on("deleteToken", (doc) => {
    if (doc.parent === canvas.scene) refresh();
});

function onRegionChange(sceneId) {
    invalidateScene(sceneId);
    if (sceneId === canvas.scene?.id) refresh();
}
for (const action of ["create", "update", "delete"]) {
    Hooks.on(`${action}Region`, (region) => onRegionChange(region.parent?.id));
    Hooks.on(`${action}RegionBehavior`, (behavior) => onRegionChange(behavior.parent?.parent?.id));
}

Hooks.on("updateUser", (user, changes) => {
    if (user.isSelf && "character" in changes) refresh();
});

/* -------------------------------------------- */
/*  Core                                        */
/* -------------------------------------------- */

/**
 * @param {object} [override]
 * @param {string} [override.tokenId]
 * @param {object} [override.position]
 */
function refresh({ tokenId, position } = {}) {
    if (!hud.mounted) return;

    const scene = canvas.ready ? canvas.scene : null;
    const match = scene ? matchScene(scene) : null;
    const map = match?.map ?? null;
    if (!map || hiddenByKeybind || !game.settings.get(MODULE_ID, "enabled")) {
        hud.hide();
        return;
    }
    hud.load(map);

    const token = getTrackedToken();
    if (!token) {
        hud.hide();
        return;
    }

    const useOverride = position && tokenId === token.id;
    let segment = resolveSegment(map, scene, token, useOverride ? position : undefined, match.sceneKey);
    if (!segment && last.sceneId === scene.id && last.tokenId === token.id) segment = last.segment;
    last = { sceneId: scene.id, tokenId: token.id, segment };

    if (segment) hud.show(segment);
    else hud.hide();
}

/**
 * @returns {TokenDocument|null}
 */
function getTrackedToken() {
    const controlled = canvas.tokens?.controlled ?? [];
    const pick = game.user.isGM ? controlled[0] : (controlled.find((t) => t.document.isOwner) ?? null);
    if (pick) return pick.document;

    if (!game.user.isGM && game.user.character) {
        return game.user.character.getActiveTokens(false, true)[0] ?? null;
    }
    return null;
}
