import { roveCliInvocation } from "../../lib/node/process/invocation.ts"
import { CURRENT_VERSION } from "../../version.ts"

export const thisBuild = (): string => `${CURRENT_VERSION} ${roveCliInvocation({ sameInstall: true }).at(-1)}`
