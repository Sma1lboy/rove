import { demoTransport } from "./transport.ts"

Reflect.set(globalThis, "__roveRelay", demoTransport)
void import("../main.tsx")
