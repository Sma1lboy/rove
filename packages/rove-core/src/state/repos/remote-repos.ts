import { type StateSnapshot, getPersistedBool, loadStateFile, readSavedRepos, updateStateFile } from "../store.ts"

export type RemoteAuthConfig =
  | { readonly kind: "key"; readonly keyPath?: string }
  | { readonly kind: "password"; readonly keychainRef: { readonly service: string; readonly account: string } }

export interface RemoteRepoConfig {
  readonly host: string
  readonly user: string
  readonly port?: number
  readonly basePath: string
  readonly auth: RemoteAuthConfig
}

export function isRemoteRepoKey(key: string): boolean {
  return key.startsWith("ssh://")
}

export function isRemoteProjectsEnabled(): boolean {
  return getPersistedBool("experimental.remoteProjects", false)
}

export function remoteRepoKey(host: string, user: string, port?: number, basePath?: string): string {
  const authority = port ? `${user}@${host}:${port}` : `${user}@${host}`
  const base = (basePath ?? "").trim().replace(/\/+$/, "")
  if (!base) return `ssh://${authority}`
  return `ssh://${authority}${base.startsWith("/") ? base : `/${base}`}`
}

export function readRemoteRepos(state: StateSnapshot): Record<string, RemoteRepoConfig> {
  const raw = state.remoteRepos
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {}
  return raw as Record<string, RemoteRepoConfig>
}

export function getRemoteRepoConfig(key: string): RemoteRepoConfig | null {
  return readRemoteRepos(loadStateFile())[key] ?? null
}

export function getRemoteRepos(): Readonly<Record<string, RemoteRepoConfig>> {
  return readRemoteRepos(loadStateFile())
}

export function addRemoteRepo(config: RemoteRepoConfig): { key: string; added: boolean } {
  let key = remoteRepoKey(config.host, config.user, config.port, config.basePath)
  let added = false
  updateStateFile((state) => {
    const repos = { ...readRemoteRepos(state) }
    const legacyKey = remoteRepoKey(config.host, config.user, config.port)
    if (key !== legacyKey && repos[legacyKey]?.basePath === config.basePath) key = legacyKey
    repos[key] = config
    state.remoteRepos = repos
    const saved = readSavedRepos(state)
    added = !saved.includes(key)
    if (added) state.savedRepos = [...saved, key]
    return undefined
  })
  return { key, added }
}
