import { demoTransport } from "./transport.ts"

if (new URLSearchParams(location.search).has("recap")) {
  localStorage.setItem("rove.web.sessions.recap.v1:/work/payments-api", "[]")
}
Reflect.set(globalThis, "__roveRelay", demoTransport)
void import("../main.tsx")
