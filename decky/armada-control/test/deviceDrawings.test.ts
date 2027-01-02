import assert from "node:assert/strict";
import test from "node:test";
import { loadModule } from "./helpers/loadModule.ts";

// Stand-ins for Steam's minified components, found by the strings they contain.
const component = (body: string) => new Function(`return function C(){return ${JSON.stringify(body)}}`)();
const chooser = component("touchpadLeftTouchPressure highlightL4Grip eControllerType");
const testDrawing = component("touchpadLeftTouchPressure highlightL4Grip viewBox");
const launchDrawing = component("ThumbstickMoveAnimation highlightAButton viewBox");

const callOriginal = Symbol("callOriginal");
const svg = '<svg viewBox="0 0 1 1"><g id="top-edge"/></svg>';

function popup() {
  const styles = new Map<string, any>();
  const document = {
    getElementById: (id: string) => styles.get(id) ?? null,
    createElement: () => ({ id: "", textContent: "", remove() { styles.delete(this.id); } }),
    head: { append: (style: any) => styles.set(style.id, style) },
  };
  return { styles, window: { document } };
}

async function register(deviceId: string) {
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
  const trampolines = new Map<unknown, { component: (props: any) => any }>();
  const globals = {
    window,
    document: {
      styleSheets: [{ cssRules: [{
        selectorText: ".controller_steamos_handheld .outline",
        style: { backgroundImage: "url(controller_config.svg)" },
      }] }],
    },
    console: { warn: () => {} },
    encodeURIComponent,
  };
  const exported = [chooser, testDrawing, launchDrawing];
  const ui = {
    callOriginal,
    findModuleExport: (filter: (value: any) => boolean) => exported.find(filter),
    injectFCTrampoline: (target: any) => {
      const trampoline = { component: target };
      trampolines.set(target, trampoline);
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
  const drawing = { DeviceDrawing: "DeviceDrawing", frontViewBox: "1 2 3 4" };
  const steamStyles = loadModule("lib/steamStyles.ts", {}, globals);
  const outline = loadModule("glyphs/outline.ts", {
    "../lib/steamStyles": steamStyles,
    "./DeviceDrawing": drawing,
  }, globals);
  const unregister = loadModule("glyphs/register.tsx", {
    "@decky/ui": ui,
    "../backend": { getDeviceId: async () => deviceId },
    "./DeviceDrawing": drawing,
    "./devices": { deviceDrawings: { "ayn-odin-3": svg } },
    "./outline": outline,
  }, globals).registerDeviceDrawings();
  await new Promise((resolve) => setImmediate(resolve));
  const render = (target: unknown, props: object) => trampolines.get(target)?.component(props);
  return { trampolines, render, open, addPopup, unregister };
}

test("hooks only the two drawing components", async () => {
  const { trampolines } = await register("ayn-odin-3");
  assert.deepEqual([...trampolines.keys()], [testDrawing, launchDrawing]);
});

test("replaces the input test and launch drawings", async () => {
  const { render } = await register("ayn-odin-3");
  assert.equal(render(testDrawing, {}).props.variant, "test");
  assert.equal(render(launchDrawing, { animationName: "TouchscreenAnimation" }).props.animation, "TouchscreenAnimation");
  assert.equal(render(launchDrawing, { highlightAButton: true }), launchDrawing());
});

test("adds the outline to open and new Steam windows", async () => {
  const { open, addPopup } = await register("ayn-odin-3");
  const css = open.styles.get("armada-device-outline").textContent;
  assert.match(css, /\.controller_steamos_handheld \.outline/);
  assert.match(decodeURIComponent(css), /viewBox="1 2 3 4"/);
  assert.equal(addPopup().styles.size, 1);
});

test("devices without a drawing leave Steam untouched", async () => {
  const { trampolines, open } = await register("ayn-thor");
  assert.equal(trampolines.size, 0);
  assert.equal(open.styles.size, 0);
});

test("unregistering restores Steam's drawings", async () => {
  const { render, open, addPopup, unregister } = await register("ayn-odin-3");
  unregister();
  assert.equal(render(testDrawing, {}), testDrawing());
  assert.equal(open.styles.size, 0);
  assert.equal(addPopup().styles.size, 0);
});
