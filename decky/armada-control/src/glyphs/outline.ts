import { injectSteamStyle } from "../lib/steamStyles";
import { drawingColor, frontHidden, frontViewBox } from "./styles";

// The configurator outline is a CSS background, so its class comes from that rule.
function findOutlineClass() {
  for (const sheet of Array.from(document.styleSheets)) {
    // Cross-origin sheets throw on read.
    let rules: CSSRule[] = [];
    try { rules = Array.from(sheet.cssRules); } catch { continue; }
    for (const rule of rules as CSSStyleRule[]) {
      const match = rule.selectorText?.match(/\.controller_steamos_handheld \.([\w-]+)$/);
      if (match && rule.style.backgroundImage.includes("controller_config")) return match[1];
    }
  }
  return undefined;
}

// An image cannot use the page's styles, so they go inside the SVG.
function outlineImage(svg: string) {
  const image = svg
    .replace(/viewBox="[^"]*"/, `viewBox="${frontViewBox}" color="${drawingColor}"`)
    .replace(/<svg[^>]*>/, `$&<style>${frontHidden}, #pointer { display: none; }</style>`);
  return `data:image/svg+xml,${encodeURIComponent(image)}`;
}

export function registerOutline(svg: string) {
  const outlineClass = findOutlineClass();
  if (!outlineClass) throw new Error("no Steam rule for the controller outline");
  // Scoped to Steam's handheld type so external controllers keep their art.
  return injectSteamStyle("armada-device-outline",
    `.controller_steamos_handheld .${outlineClass} {
      background: url("${outlineImage(svg)}") center / contain no-repeat !important;
    }`);
}
