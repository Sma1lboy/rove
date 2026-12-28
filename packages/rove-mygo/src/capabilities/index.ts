import * as accessibility from "./accessibility.ts"
import * as animationCss from "./animation-css.ts"
import * as animation from "./animation.ts"
import * as attachments from "./attachments.ts"
import * as canvasColor from "./canvas-color.ts"
import * as clipboard from "./clipboard.ts"
import * as digest from "./digest.ts"
import * as drag from "./drag.ts"
import * as editingPointer from "./editing-pointer.ts"
import * as editing from "./editing.ts"
import * as focus from "./focus.ts"
import * as history from "./history.ts"
import * as keyboard from "./keyboard.ts"
import * as layout from "./layout.ts"
import * as media from "./media.ts"
import * as notification from "./notification.ts"
import * as pointer from "./pointer.ts"
import * as selection from "./selection.ts"
import * as storageCaches from "./storage-caches.ts"
import * as storageDb from "./storage-db.ts"
import * as terminal from "./terminal.ts"
import * as textInput from "./text-input.ts"
import * as visibility from "./visibility.ts"
import * as webview from "./webview.ts"
import * as windowState from "./window-state.ts"
import * as worker from "./worker.ts"

const capabilities = [
  layout,
  windowState,
  visibility,
  history,
  storageDb,
  storageCaches,
  notification,
  digest,
  pointer,
  keyboard,
  textInput,
  editingPointer,
  focus,
  selection,
  clipboard,
  attachments,
  drag,
  animation,
  animationCss,
  terminal,
  webview,
  media,
  worker,
  canvasColor,
  editing,
  accessibility,
]

for (const capability of capabilities) capability.install()
