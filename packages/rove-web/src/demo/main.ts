import { demoLoad, demoTransport } from "./transport.ts"

if (new URLSearchParams(location.search).has("recap")) {
  localStorage.setItem("rove.web.sessions.recap.v1:/work/payments-api", "[]")
}
Reflect.set(globalThis, "__roveRelay", { ...demoTransport, direct: new URLSearchParams(location.search).has("direct") })
if (new URLSearchParams(location.search).has("load") && demoLoad.get() === null) demoLoad.set("live")
void import("../main.tsx")
void import("./load-switch.tsx").then((it) => it.mountLoadSwitch())
if (new URLSearchParams(location.search).has("pose"))
  void import("./pose-switch.tsx").then((it) => it.mountPoseSwitch())
if (new URLSearchParams(location.search).has("react"))
  void import("./react-switch.tsx").then((it) => it.mountReactSwitch())
