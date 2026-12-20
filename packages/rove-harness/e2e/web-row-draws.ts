import type { Page } from "@playwright/test"

type Fiber = { child: Fiber | null; sibling: Fiber | null; alternate: Fiber | null; flags: number; tag: number; type: unknown }
export function countRowDraws(): void {
  const drawn = { rows: 0 }
  const isRow = (type: unknown) =>
    typeof type === "function" && (type.name === "RailRowInner" || type.name === "PhoneRailRowInner")
  const walk = (fiber: Fiber): void => {
    for (let c = fiber.child; c; c = c.sibling) {
      if (c.flags & 1 && c.tag === 0 && isRow(c.type)) drawn.rows++
      if (!c.alternate || c.child !== c.alternate.child) walk(c)
    }
  }
  Reflect.set(window, "__rowDraws", drawn)
  Reflect.set(window, "__REACT_DEVTOOLS_GLOBAL_HOOK__", {
    supportsFiber: true,
    renderers: new Map(),
    inject: () => 1,
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
    checkDCE() {},
    onCommitFiberRoot: (_: unknown, root: { current: Fiber }) => walk(root.current),
  })
}


export async function checkRowDraws(
  page: Page,
  opts: {
    open: string
    other: string
    lift: (id: string) => Promise<void>
    expect: (name: string, ok: boolean, detail: unknown) => void
  },
): Promise<void> {
  const { open, other, lift, expect } = opts
  const row = (id: string) => page.locator(`[data-rail-body] [data-row='${id}']`)
  const draws = () => page.evaluate(() => (Reflect.get(window, "__rowDraws") as { rows: number }).rows)
  const listed = await page.locator("[data-rail-body] [data-row]").count()
  await row(open).click()
  await page.waitForTimeout(400)
  const box = await row(open).boundingBox()
  if (!box) throw new Error(`no ${open}`)
  let drawn = await draws()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 2)
  await page.mouse.up()
  await page.waitForTimeout(300)
  expect("pressing and releasing the open row draws no row", (await draws()) === drawn, { drawn: (await draws()) - drawn })
  drawn = await draws()
  await row(other).click()
  await page.waitForTimeout(400)
  expect("opening another session draws only the rows that changed", (await draws()) - drawn <= 8, {
    drawn: (await draws()) - drawn,
    listed,
  })
  drawn = await draws()
  await lift(open)
  for (let i = 1; i <= 8; i++) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 20 - i)
  await page.waitForTimeout(200)
  expect("a drag draws only the rows it moves", (await draws()) - drawn < listed, { drawn: (await draws()) - drawn, listed })
  await page.keyboard.press("Escape")
  await page.mouse.up()
  await page.waitForTimeout(300)
}
