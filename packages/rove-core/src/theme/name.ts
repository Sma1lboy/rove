/**
 * A name safe to turn into `<userThemesDir()>/<name>.json` or `<name>/`. `join()` resolves `..`, so without this
 * `remove '../tui/x/notes'` would unlink a file outside the themes dir.
 */
export function isThemeName(name: string | undefined): name is string {
  return !!name && /^[a-zA-Z0-9._-]+$/.test(name) && name !== "." && name !== ".."
}
