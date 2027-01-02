import {
  applyHookStubs, callOriginal, findModuleExport, injectFCTrampoline, removeHookStubs, replacePatch,
} from "@decky/ui";
import { getDeviceId } from "../backend";
import { DeviceDrawing } from "./DeviceDrawing";
import { deviceDrawings } from "./devices";
import { registerOutline } from "./outline";

type Props = Record<string, unknown>;

// Steam minifies its names, so components are found by strings they keep.
function findComponent(markers: string[]): any {
  const component = findModuleExport((value) => typeof value === "function"
    && markers.every((marker) => value.toString().includes(marker)));
  if (!component) throw new Error(`no Steam component with ${markers.join(", ")}`);
  return component;
}

// Decky does not stub useId, which Steam's drawings call.
const extraHooks = { useId: () => "armada-drawing" };

// Decky's trampoline runs the component with hooks and the JSX runtime stubbed,
// and a throw there leaves them stubbed, which breaks all of Steam's UI. A dry
// run under the same hook stubs keeps Steam's drawing instead.
function hookComponent(component: any) {
  applyHookStubs(extraHooks);
  try {
    component({});
  } finally {
    removeHookStubs();
  }
  return injectFCTrampoline(component, extraHooks);
}

// Only this component is hooked. Decky restores its own copy of the JSX runtime
// whenever it draws a toast, which drops hooks placed on the runtime.
function replaceComponent(markers: string[], render: (props: Props) => unknown) {
  const component = findComponent(markers);
  // A second trampoline on the same component breaks it, so it is kept for plugin reloads.
  const trampoline = (component.__armadaTrampoline ??= hookComponent(component));
  const patch = replacePatch(trampoline, "component", ([props]) => render(props));
  return () => patch.unpatch();
}

// "viewBox" keeps this off the component that picks a drawing per controller
// type, which passes the same props on.
function replaceInputTest(svg: string) {
  return replaceComponent(["touchpadLeftTouchPressure", "highlightL4Grip", "viewBox"], (props) => {
    // Steam's handheld drawing only gets the D-pad as a whole, so the directions
    // are read from its controller store.
    const input = window.ControllerStore?.ControllerSupportFlowState;
    return (
      <DeviceDrawing svg={svg} variant="test" state={{
        ...props,
        highlightDPadUp: input?.bDPadUp,
        highlightDPadDown: input?.bDPadDown,
        highlightDPadLeft: input?.bDPadLeft,
        highlightDPadRight: input?.bDPadRight,
      }} />
    );
  });
}

function replaceLaunchScreen(svg: string) {
  return replaceComponent(["ThumbstickMoveAnimation", "highlightAButton"], (props) => {
    // The launch screen is the only place that passes no input state. The
    // trampoline always adds "children".
    const { className, animationName, children, ...input } = props;
    if (Object.keys(input).length) return callOriginal;
    return <DeviceDrawing svg={svg} variant="launch" animation={animationName as string | undefined} />;
  });
}

// A Steam update can break one screen, which must not take the others with it.
function attempt(register: (svg: string) => () => void, svg: string) {
  try {
    return register(svg);
  } catch (error) {
    console.warn("armada: device drawing unavailable", error);
    return () => {};
  }
}

export function registerDeviceDrawings() {
  let cancelled = false;
  let removers: (() => void)[] = [];
  getDeviceId()
    .then((id) => {
      const svg = deviceDrawings[id];
      if (!svg || cancelled) return;
      removers = [replaceInputTest, replaceLaunchScreen, registerOutline]
        .map((register) => attempt(register, svg));
    })
    .catch((error) => console.warn("armada: device drawings unavailable", error));
  return () => {
    cancelled = true;
    removers.forEach((remove) => remove());
  };
}
