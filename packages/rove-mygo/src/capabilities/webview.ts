import * as browser from "./webview-browser.ts"
import * as source from "./webview-document.ts"
import * as frame from "./webview-frame.ts"

export function install() {
  source.install()
  frame.install()
  browser.install()
}
