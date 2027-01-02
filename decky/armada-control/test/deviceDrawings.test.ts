import assert from "node:assert/strict";
import test from "node:test";
import { loadModule } from "./helpers/loadModule.ts";

// Stand-ins for Steam's minified components, found by the strings they contain.
const component = (body: string) => new Function(`return function C(){return ${JSON.stringify(body)}}`)();
const chooser = "touchpadLeftTouchPressure highlightL4Grip eControllerType";
const testDrawing = "touchpadLeftTouchPressure highlightL4Grip viewBox";
const launchDrawing = "ThumbstickMoveAnimation highlightAButton viewBox";

const callOriginal = Symbol("callOriginal");
const svg = '<svg viewBox="0 0 1 1"><g id="top-edge"/></svg>';

function steam(bodies = [chooser, testDrawing, launchDrawing]) {
  return bodies.map(component);
}

function popup() {
  const styles = new Map<string, any>();
  const document = {
    getElementById: (id: string) => styles.get(id) ?? null,
    createElement: () => ({ id: "", textContent: "", remove() { styles.delete(this.id); } }),
    head: { append: (style: any) => styles.set(style.id, style) },
  };
  return { styles, window: { document } };
}

async function register({ deviceId = "ayn-odin-3", exported = steam(), broken = "" } = {}) {
  let stubbed = false;
  const open = popup();
  const popups = [open];
  let onCreated: ((created: any) => void) | undefined;
  const window = {
    g_PopupManager: {
      GetPopups: () => popups.values(),
      AddPopupCreatedCallback: (callback: (created: any) => void) => {
        onCreated = callback;
        return { Unregister: () => { onCreated = undefined; } };
      },
    },
  };
  const addPopup = () => {
    const created = popup();
    popups.push(created);
    onCreated?.(created);
    return created;
  };
  const injected: string[] = [];
  const warnings: any[][] = [];
  const globals = {
    window,
    document: {
      styleSheets: [{ cssRules: [{
        selectorText: ".controller_steamos_handheld .outline",
        style: { backgroundImage: "url(controller_config.svg)" },
      }] }],
    },
    console: { warn: (...args: any[]) => warnings.push(args) },
    encodeURIComponent,
  };
  const ui = {
    callOriginal,
    applyHookStubs: () => { stubbed = true; },
    removeHookStubs: () => { stubbed = false; },
    findModuleExport: (filter: (value: any) => boolean) => exported.find(filter),
    injectFCTrampoline: (target: any) => {
      if (target() === broken) throw new Error("cannot hook");
      injected.push(target());
      const trampoline = { component: target };
      // Like Decky, which passes children to createElement even when there are none.
      target.render = (props: object) => trampoline.component({ ...props, children: undefined });
      return trampoline;
    },
    replacePatch: (target: any, name: string, handler: (args: any[]) => any) => {
      const original = target[name];
      target[name] = (...args: any[]) => {
        const result = handler(args);
        return result === callOriginal ? original(...args) : result;
      };
      return { unpatch: () => { target[name] = original; } };
    },
  };
  const styles = loadModule("glyphs/styles.ts", { "@fontsource/inter/files/inter-latin-700-normal.woff2?inline": "" });
  const drawing = { DeviceDrawing: "DeviceDrawing" };
  const outline = loadModule("glyphs/outline.ts", {
    "../lib/steamStyles": loadModule("lib/steamStyles.ts", {}, globals),
    "./styles": styles,
  }, globals);
  const unregister = loadModule("glyphs/register.tsx", {
    "@decky/ui": ui,
    "../backend": { getDeviceId: async () => deviceId },
    "./DeviceDrawing": drawing,
    "./devices": { deviceDrawings: { "ayn-odin-3": svg } },
    "./outline": outline,
  }, globals).registerDeviceDrawings();
  await new Promise((resolve) => setImmediate(resolve));
  const render = (body: string, props: object = {}) => exported.find((value: any) => value.toString().includes(body)).render?.(props);
  return { injected, warnings, render, open, addPopup, unregister, isStubbed: () => stubbed };
}

test("hooks only the two drawing components", async () => {
  const { injected, warnings } = await register();
  assert.deepEqual(injected, [testDrawing, launchDrawing]);
  assert.equal(warnings.length, 0);
});

test("replaces the input test and launch drawings", async () => {
  const { render } = await register();
  assert.equal(render(testDrawing).props.variant, "test");
  assert.equal(render(launchDrawing, { animationName: "TouchscreenAnimation" }).props.animation, "TouchscreenAnimation");
  assert.equal(render(launchDrawing, { highlightAButton: true }), launchDrawing);
});

test("a plugin reload reuses the hooks", async () => {
  const exported = steam();
  (await register({ exported })).unregister();
  const { injected, render } = await register({ exported });
  assert.deepEqual(injected, []);
  assert.equal(render(testDrawing).props.variant, "test");
});

test("a screen that cannot be hooked leaves the others working", async () => {
  const { render, open, warnings, unregister } = await register({ broken: launchDrawing });
  assert.equal(render(testDrawing).props.variant, "test");
  assert.equal(open.styles.size, 1);
  assert.equal(warnings.length, 1);
  unregister();
  assert.equal(render(testDrawing), testDrawing);
});

test("a component that fails under Decky's hook stubs is never hooked", async () => {
  const exported = steam();
  exported[2] = new Function(`return function C(){ if (arguments.length) throw Error(); return ${JSON.stringify(launchDrawing)} }`)();
  const { injected, warnings, isStubbed } = await register({ exported });
  assert.deepEqual(injected, [testDrawing]);
  assert.equal(warnings.length, 1);
  assert.equal(isStubbed(), false);
});

test("warns when Steam has no matching component", async () => {
  const { warnings } = await register({ exported: steam([chooser, testDrawing]) });
  assert.equal(warnings.length, 1);
});

test("adds the outline to open and new Steam windows", async () => {
  const { open, addPopup } = await register();
  const css = open.styles.get("armada-device-outline").textContent;
  assert.match(css, /\.controller_steamos_handheld \.outline/);
  assert.match(decodeURIComponent(css), /viewBox="177 245 670 277"/);
  assert.equal(addPopup().styles.size, 1);
});

test("devices without a drawing leave Steam untouched", async () => {
  const { injected, open } = await register({ deviceId: "ayn-thor" });
  assert.deepEqual(injected, []);
  assert.equal(open.styles.size, 0);
});

test("unregistering restores Steam's drawings", async () => {
  const { render, open, addPopup, unregister } = await register();
  unregister();
  assert.equal(render(testDrawing), testDrawing);
  assert.equal(open.styles.size, 0);
  assert.equal(addPopup().styles.size, 0);
});
