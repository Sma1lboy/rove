import type { SpaceRequestName } from "@sma1lboy/rove-daemon/daemon/spaces/contract.ts"
import { BridgeError, str } from "../../transport/protocol.ts"
import type { OpContext, OpSpec, OpTable } from "../types.ts"

function seatOf({ space }: OpContext) {
  if (!space) throw new BridgeError("UNAVAILABLE", "this connection opens no spaces")
  return space
}

const asked = (name: SpaceRequestName, kind: OpSpec["kind"], destructive = false): OpTable => ({
  [name]: { kind, destructive, wraps: name, run: (args, ctx) => seatOf(ctx).request(name, args) },
})

export const spaceOps: OpTable = {
  ...asked("space.list", "read"),
  ...asked("space.open", "read"),
  ...asked("space.file", "read"),
  ...asked("space.write", "write"),
  ...asked("space.run", "write"),
  ...asked("space.allow", "write"),
  ...asked("space.report", "write"),
  ...asked("space.versions", "read"),
  ...asked("space.restore", "write"),
  ...asked("space.clearShared", "write", true),
  ...asked("space.links.list", "read"),
  ...asked("space.share", "write"),
  ...asked("space.unshare", "write"),
  "space.close": {
    kind: "read",
    destructive: false,
    wraps: "space.open",
    async run(args, ctx) {
      seatOf(ctx).close(str(args, "space"))
      return {}
    },
  },
}
