import { createRequire } from "node:module"
import { dirname, join } from "node:path"

const require = createRequire(import.meta.url)

export const CORE_SRC = join(dirname(require.resolve("@sma1lboy/rove-core/package.json")), "src")

export const CLIENT_SRC = join(dirname(require.resolve("@sma1lboy/rove-client/package.json")), "src")

export const API_SRC = join(dirname(require.resolve("@sma1lboy/rove-api/package.json")), "src")

export const corePath = (subpath: string): string => require.resolve(`@sma1lboy/rove-core/${subpath}`)

export const apiPath = (subpath: string): string => require.resolve(`@sma1lboy/rove-api/${subpath}`)
