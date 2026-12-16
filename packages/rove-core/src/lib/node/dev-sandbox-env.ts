import { assertFixtureIsolation, buildFixtureEnv, fixtureRuntimePaths } from "./fixture-core.ts"

export function sandboxRuntimePaths(home: string) {
  return fixtureRuntimePaths(home)
}

export function sandboxChildEnv(
  home: string,
  parent: NodeJS.ProcessEnv = process.env,
  watch: Record<string, string> = {},
): Record<string, string> {
  const root = home.endsWith("/home") ? home.slice(0, -5) : home
  assertFixtureIsolation(home, root)
  return buildFixtureEnv({
    root,
    home,
    ports: {},
    homePolicy: "keep",
    parentEnv: parent,
    extra: { ROVE_DEV: "1", ...watch },
  })
}
