/** @jsxImportSource @opentui/react */

import { afterAll, beforeAll, expect, setSystemTime, test } from "bun:test"
import { setMachineHub } from "@/tui-react/workspace/hub-singleton"
import type { MachineLayerEntry } from "@/tui/panes/sidebar/machine-layer"
import type { MachineFeed } from "@sma1lboy/rove-client/machines/feed.ts"
import { DEFAULT_SPINNER_FRAMES } from "@sma1lboy/rove-core/engine/screen/spinner-frames.ts"
import { currentLang, setLocaleLang } from "@sma1lboy/rove-core/i18n/index.ts"
import { goldenPath, matchGolden } from "../../golden/golden-file"
import { act, renderComponent, settle } from "../harness"
import { SCENES, SCENE_HEIGHT, SCENE_NOW, SCENE_WIDTH, type Scene } from "./sidebar-scenes"

const SETTLE_MS = 90

const SPINNER_GLYPHS = new Set(DEFAULT_SPINNER_FRAMES)

function maskSpinner(frame: string): string {
  let out = ""
  for (const ch of frame) out += SPINNER_GLYPHS.has(ch) || /[\u2800-\u28ff]/.test(ch) ? "~" : ch
  return out
}

function frameDocument(scene: Scene, frame: string): string {
  const lines = frame.replace(/\n$/, "").split("\n")
  const body = lines.map((line) => `|${line}|`)
  return [
    `# sidebar frame: ${scene.name}`,
    `# ${scene.about}`,
    `# ${SCENE_WIDTH}x${SCENE_HEIGHT}${scene.keys ? `, keys: ${scene.keys.join(" ")}` : ""}${
      scene.animated ? ", spinner glyphs masked as ~" : ""
    }`,
    "# GENERATED — do not hand-edit. Regenerate: ROVE_UPDATE_GOLDEN=1 bun run test:render",
    ...body,
  ].join("\n")
}

let restoreLang = "en"
let restorePlatform: NodeJS.Platform = process.platform
function setPlatform(value: NodeJS.Platform): void {
  Object.defineProperty(process, "platform", { value, configurable: true })
}
beforeAll(() => {
  restoreLang = currentLang()
  setLocaleLang("en")
  restorePlatform = process.platform
  setPlatform("linux")
  setSystemTime(SCENE_NOW)
})
function sceneHub(machines: readonly MachineLayerEntry[] | undefined): MachineFeed | null {
  if (!machines) return null
  return { machinesSignal: () => ({ get: () => machines, subscribe: () => () => {} }) } as unknown as MachineFeed
}

async function typeKeys(mockInput: { typeText(text: string): unknown }, keys: readonly string[]): Promise<void> {
  for (const key of keys) {
    await act(async () => {
      await mockInput.typeText(key)
    })
    await settle(SETTLE_MS)
  }
}

afterAll(() => {
  setMachineHub(null)
  setLocaleLang(restoreLang as Parameters<typeof setLocaleLang>[0])
  setPlatform(restorePlatform)
  setSystemTime()
})

for (const scene of SCENES) {
  test(`sidebar frame golden: ${scene.name}`, async () => {
    scene.setup()
    setMachineHub(sceneHub(scene.machines))
    const { frame, mockInput, mockMouse } = await renderComponent(scene.element, {
      width: SCENE_WIDTH,
      height: SCENE_HEIGHT,
    })
    await settle(SETTLE_MS)
    await typeKeys(mockInput, scene.keys ?? [])
    if (scene.hover) {
      const [x, y] = scene.hover
      await act(async () => {
        await mockMouse.moveTo(x, y)
      })
      await settle(SETTLE_MS)
    }
    const captured = scene.animated ? maskSpinner(await frame()) : await frame()
    const document = frameDocument(scene, captured)
    expect(matchGolden(goldenPath(import.meta.url, `${scene.name}.frame.txt`), document)).toBeNull()
  })
}

test("scene names are unique and every scene explains itself", () => {
  const names = SCENES.map((scene) => scene.name)
  expect(new Set(names).size).toBe(names.length)
  expect(SCENES.filter((scene) => scene.about.length <= 20).map((scene) => scene.name)).toEqual([])
})
