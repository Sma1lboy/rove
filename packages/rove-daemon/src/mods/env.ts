import { modConfigDir, modStateDir } from "./mod-paths.ts"

export interface ModEnvOptions {
  readonly homeDir?: string
  readonly socketPath: string
  readonly binPath: string
  readonly modId: string
  readonly modRoot: string
  readonly extra?: Record<string, string>
}

export function buildModEnv(opts: ModEnvOptions): NodeJS.ProcessEnv {
  const configDir = modConfigDir(opts.modId, opts.homeDir)
  const stateDir = modStateDir(opts.modId, opts.homeDir)
  const extra = withModEnvAliases(opts.extra ?? {})
  return {
    ...process.env,
    ...(opts.homeDir ? { ROVE_HOME_DIR: opts.homeDir } : {}),
    ROVE_SOCKET_PATH: opts.socketPath,
    ROVE_BIN_PATH: opts.binPath,
    ROVE_MOD_ID: opts.modId,
    ROVE_MOD_ROOT: opts.modRoot,
    ROVE_MOD_CONFIG_DIR: configDir,
    ROVE_MOD_STATE_DIR: stateDir,
    ...extra,
  }
}

function withModEnvAliases(values: Record<string, string>): Record<string, string> {
  const aliases: Record<string, string> = {}
  for (const [key, value] of Object.entries(values)) {
    if (key.startsWith("ROVE_")) aliases[`ROVE_${key.slice("ROVE_".length)}`] = value
    else if (key.startsWith("ROVE_")) aliases[`ROVE_${key.slice("ROVE_".length)}`] = value
  }
  return { ...aliases, ...values }
}
