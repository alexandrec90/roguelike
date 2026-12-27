import "./style.css";
import { isSkinKey } from "./game/keybindings";
import { readSceneOptions } from "./game/scene-options";
import { attachOptionsPanel } from "./options-panel";
import { nextSkin, parseSkin, skinHref, type SkinId, type SkinModule } from "./skins/skin";

// Which look to draw the world in (`src/skins/skin.ts`): `?skin=pixel`,
// `?skin=lowpoly` or `?skin=stylized`. The simulation underneath is the same either way.
const query = new URLSearchParams(window.location.search);
const skin = parseSkin(query.get("skin"));

/**
 * Each skin is its own chunk, imported only when chosen, so a load downloads
 * and compiles one renderer rather than all of them.
 */
const SKIN_MODULES: Readonly<Record<SkinId, () => Promise<SkinModule>>> = {
  pixel: () => import("./skins/pixel"),
  lowpoly: () => import("./skins/lowpoly"),
  stylized: () => import("./skins/stylized"),
};

const host = gameHost();

function gameHost(): HTMLElement {
  const element = document.getElementById("game");
  if (element === null) {
    throw new Error("The page has no #game element to draw into");
  }
  return element;
}

// The switch key reloads the page under the next skin, every other knob kept.
window.addEventListener("keydown", (event) => {
  if (isSkinKey(event.code)) {
    event.preventDefault();
    window.location.assign(skinHref(window.location.href, nextSkin(skin)));
  }
});

// The effect switches (`effects.ts`): one object for the whole page, which the
// panel flips and the skin reads every frame, so a switch takes effect at once.
const effects = readSceneOptions(query).effects;

// Every knob above and in `scene-options.ts`, as controls in the corner (`knobs.ts`).
attachOptionsPanel(host, skin, window.location, effects);

void SKIN_MODULES[skin]().then((module) => module.mount(host, query, effects));
