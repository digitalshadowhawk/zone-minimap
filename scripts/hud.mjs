import { MODULE_ID } from "./constants.mjs";

const ANCHOR_GAP = 8;

export class MinimapHUD {
    element = null;
    #frame = null;
    #label = null;
    #mapId = null;
    #segment = null;
    #map = null;
    #placement = null;
    #navObserver = null;
    #observedNav = null;
    #onWindowResize = () => this.#position();

    get mounted() {
        return !!this.element;
    }

    mount() {
        if (this.element) return;

        const el = document.createElement("section");
        el.id = `${MODULE_ID}-hud`;
        el.className = "zone-minimap";
        el.setAttribute("aria-live", "polite");

        this.#frame = document.createElement("div");
        this.#frame.className = "zone-minimap__frame";
        this.#label = document.createElement("div");
        this.#label.className = "zone-minimap__label";

        el.append(this.#frame, this.#label);
        this.element = el;

        this.#navObserver = new ResizeObserver(() => this.#position());
        window.addEventListener("resize", this.#onWindowResize);
        Hooks.on("renderSceneNavigation", () => this.#position());
        Hooks.on("collapseSceneNavigation", () => this.#position());

        this.applySettings();
    }

    applySettings() {
        if (!this.element) return;
        const get = (key) => game.settings.get(MODULE_ID, key);
        this.#placement = get("corner");
        this.element.dataset.corner = this.#placement;
        this.element.style.setProperty("--zone-minimap-size", `${get("size")}px`);
        this.element.style.setProperty("--zone-minimap-opacity", String(get("opacity")));
        this.element.classList.toggle("zone-minimap--no-label", !get("showLabel"));
        this.#reparent();
        this.#position();
        this.#resize();
    }

    load(map) {
        if (!this.element || this.#mapId === map.id) return;
        this.#mapId = map.id;
        this.#map = map;
        this.#segment = null;
        this.#frame.replaceChildren(
            ...Object.values(map.segments).map((seg) => {
                const img = document.createElement("img");
                img.src = seg.src;
                img.alt = seg.label;
                img.dataset.segment = seg.id;
                img.draggable = false;
                img.decoding = "async";
                img.addEventListener("load", () => {
                    if (img.dataset.segment === this.#segment) this.#resize();
                });
                return img;
            }),
        );
    }

    show(segmentId) {
        if (!this.element || !this.#map) return;
        if (segmentId !== this.#segment) {
            this.#segment = segmentId;
            for (const img of this.#frame.children) {
                img.classList.toggle("active", img.dataset.segment === segmentId);
            }
            this.#label.textContent = this.#map.segments[segmentId]?.label ?? "";
            this.#resize();
        }
        this.element.classList.add("visible");
        this.#position();
    }

    hide() {
        this.element?.classList.remove("visible");
    }

    /* -------------------------------------------- */
    /*  Sizing                                      */
    /* -------------------------------------------- */

    #resize() {
        const img = this.#activeImage();
        if (!img?.naturalWidth || !img?.naturalHeight) return;
        const size = game.settings.get(MODULE_ID, "size");
        const ratio = img.naturalWidth / img.naturalHeight;
        const width = ratio >= 1 ? size : Math.round(size * ratio);
        const height = ratio >= 1 ? Math.round(size / ratio) : size;
        this.element.style.setProperty("--zone-minimap-width", `${width}px`);
        this.element.style.setProperty("--zone-minimap-height", `${height}px`);
    }

    #activeImage() {
        if (!this.#segment) return null;
        return [...this.#frame.children].find((img) => img.dataset.segment === this.#segment) ?? null;
    }

    /* -------------------------------------------- */
    /*  Placement                                   */
    /* -------------------------------------------- */

    #reparent() {
        const anchored = this.#placement === "scene-nav";
        const parent = anchored
            ? (document.getElementById("interface") ?? document.body)
            : (document.getElementById("ui-middle") ?? document.getElementById("interface") ?? document.body);
        if (this.element.parentElement !== parent) parent.append(this.element);
        if (!anchored) {
            this.element.style.removeProperty("left");
            this.element.style.removeProperty("top");
            this.#observeNav(null);
        }
    }

    #position() {
        if (!this.element || this.#placement !== "scene-nav") return;
        const nav = ui.nav?.element ?? document.getElementById("scene-navigation");
        this.#observeNav(nav);

        const rect = nav?.isConnected ? nav.getBoundingClientRect() : null;
        const fallback = document.getElementById("ui-middle")?.getBoundingClientRect();
        let left;
        let top;
        if (rect && rect.width > 0 && rect.height > 0) {
            left = rect.right + ANCHOR_GAP;
            top = rect.top;
        } else {
            left = (fallback?.left ?? 0) + ANCHOR_GAP;
            top = (fallback?.top ?? 0) + ANCHOR_GAP;
        }
        this.element.style.left = `${Math.round(left)}px`;
        this.element.style.top = `${Math.round(top)}px`;
    }

    #observeNav(nav) {
        if (this.#observedNav === nav) return;
        if (this.#observedNav) this.#navObserver?.unobserve(this.#observedNav);
        this.#observedNav = nav ?? null;
        if (nav) this.#navObserver?.observe(nav);
    }
}
