// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterAll, beforeAll, expect, test, vi } from "vitest"
import { wayBack } from "rove-web/src/shell/back/system-back.ts"
import { useStore } from "rove-web/src/store.ts"
import { ImageGallery } from "rove-web/src/transcript/image-gallery.tsx"
import { dialog } from "rove-web/src/ui.ts"

window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) as never
Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  ResizeObserver: class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
})

const root = createRoot(document.body.appendChild(document.createElement("div")))
const Dialogs = () => <>{useStore(dialog)}</>

beforeAll(() => {
  vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([{}] as never)
  document.elementFromPoint = () => null
})
afterAll(() => act(async () => root.unmount()))

async function open() {
  await act(async () => root.render(<Dialogs />))
  await act(async () => dialog.set(<ImageGallery slides={[{ src: "a.png", alt: "a" }]} index={0} />))
}

async function press(from: readonly [number, number], to: readonly [number, number]) {
  const slide = document.querySelector(".yarl__slide_wrapper") ?? document.querySelector(".yarl__slide")
  if (!slide) throw new Error("missing slide")
  for (const [type, [clientX, clientY]] of [["pointerdown", from], ["pointerup", to]] as const)
    await act(async () => {
      slide.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, clientX, clientY }), { pointerId: 1 }))
    })
}

test("a drag on the blank beside an image keeps it open, and a tap there closes it", async () => {
  await open()
  await press([10, 10], [110, 14])
  await new Promise((done) => setTimeout(done, 400))
  expect(dialog.get()).not.toBeNull()
  await press([10, 10], [10, 10])
  await vi.waitFor(() => expect(dialog.get()).toBeNull())
})

test("going back closes the open image, not what is under it", async () => {
  await open()
  const back = wayBack()
  await act(async () => back?.())
  await vi.waitFor(() => expect(dialog.get()).toBeNull())
})
