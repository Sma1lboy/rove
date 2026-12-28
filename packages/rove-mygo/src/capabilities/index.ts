import * as animationCss from "./animation-css.ts"
import * as animation from "./animation.ts"
import * as attachments from "./attachments.ts"
import * as canvasColor from "./canvas-color.ts"
import * as clipboard from "./clipboard.ts"
import * as focus from "./focus.ts"
import * as keyboard from "./keyboard.ts"
import * as layout from "./layout.ts"
import * as media from "./media.ts"
import * as mic from "./mic.ts"
import * as pointer from "./pointer.ts"
import * as selection from "./selection.ts"
import * as terminal from "./terminal.ts"
import * as textInput from "./text-input.ts"
import * as windowState from "./window-state.ts"
import * as worker from "./worker.ts"

const capabilities = [
  layout,
  windowState,
  pointer,
  keyboard,
  textInput,
  focus,
  selection,
  clipboard,
  attachments,
  animation,
  animationCss,
  terminal,
  media,
  worker,
  canvasColor,
  mic,
]

for (const capability of capabilities) capability.install()
