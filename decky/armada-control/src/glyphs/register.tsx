import { callOriginal, findModuleExport, injectFCTrampoline, replacePatch } from "@decky/ui";
import { getDeviceId } from "../backend";
import { DeviceDrawing } from "./DeviceDrawing";
import { deviceDrawings } from "./devices";
import { registerOutline } from "./outline";

// Steam minifies its names, so components are found by strings they keep.
function findComponent(...markers: string[]) {
  return findModuleExport((value) => typeof value === "function"
    && markers.every((marker) => value.toString().includes(marker)));
}

// Only this component is hooked. Decky restores its own copy of the JSX runtime
// whenever it draws a toast, which drops hooks placed on the runtime.
function replaceComponent(markers: string[], render: (props: Record<string, unknown>) => unknown) {
  const component = findComponent(...markers);
  if (!component) return () => {};
  const patch = replacePatch(injectFCTrampoline(component), "component", ([props]) => render(props));
  return () => patch.unpatch();
}

function replaceDrawings(svg: string) {
  // "viewBox" keeps this off the component that picks a drawing per controller
  // type, which passes the same props on.
  const test = replaceComponent(["touchpadLeftTouchPressure", "highlightL4Grip", "viewBox"], (props) => {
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
  const launch = replaceComponent(["ThumbstickMoveAnimation", "highlightAButton"], (props) => {
    // The launch screen is the only place that passes no input state.
    if (!Object.keys(props).every((key) => key === "className" || key === "animationName")) return callOriginal;
    return <DeviceDrawing svg={svg} variant="launch" animation={props.animationName as string | undefined} />;
  });
  const outline = registerOutline(svg);
  return () => [test, launch, outline].forEach((remove) => remove());
}

export function registerDeviceDrawings() {
  let cancelled = false;
  let remove = () => {};
  getDeviceId()
    .then((id) => {
      const svg = deviceDrawings[id];
      if (svg && !cancelled) remove = replaceDrawings(svg);
    })
    .catch((error) => console.warn("armada: device drawings unavailable", error));
  return () => {
    cancelled = true;
    remove();
  };
}
