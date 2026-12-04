export interface ResolveLoginShellOptions {
  /** Shell to use on POSIX when `$SHELL` is unset. Defaults to `/bin/bash`. */
  readonly fallback?: string
  readonly platform?: NodeJS.Platform
  readonly env?: Readonly<Record<string, string | undefined>>
  /** Filesystem probe; injected by tests so a `platform: "win32"` resolution
   *  does not consult the host's real disk. Defaults to `existsSync`. */
  readonly exists?: (path: string) => boolean
}

export declare function resolveLoginShell(options?: ResolveLoginShellOptions): string

export declare const SESSION_SHELL_KEY: "terminal.shell"

/** `configured` stands in for the `terminal.shell` setting; unset, it is read from state.json
 *  unless `env` is injected. A configured shell that is missing falls back to the login shell. */
export declare function resolveSessionShell(
  options?: Omit<ResolveLoginShellOptions, "fallback"> & { readonly configured?: string },
): string

export declare function toPosixPath(filePath: string, platform?: NodeJS.Platform): string
export declare function isPosixShell(shellPath: string): boolean
