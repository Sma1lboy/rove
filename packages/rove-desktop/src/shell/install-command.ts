const URL = "https://rove.run/install.sh"
const FAILED = "Could not download the Rove installer, so nothing was installed. Check your connection, then try again."

export function installCommand(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): { readonly run: string; readonly shown: string } {
  const own = env.ROVE_DESKTOP_INSTALL_CMD?.trim() || (platform === "win32" && "npm install -g bun @sma1lboy/rove")
  if (own) return { run: own, shown: own }
  return {
    run: `script=$(curl -fsSL ${URL}) && [ -n "$script" ] || { echo '${FAILED}' >&2; exit 1; }; printf '%s\\n' "$script" | sh`,
    shown: `curl -fsSL ${URL} | sh`,
  }
}
