import { expect, test } from "bun:test"
import { createCoreRuntime } from "@gespenst/core/headless"
import { selectFromCellMiddle } from "../src/ghostty/selection-point.ts"

test("a drag takes the letter it starts or ends on from the middle of its cell", async () => {
  const asset = (name: string) => Bun.file(Bun.resolveSync(`@gespenst/core/${name}`, import.meta.dir)).arrayBuffer()
  const runtime = await createCoreRuntime({
    wasm: await asset("ghostty-vt.wasm"),
    callbacksWasm: await WebAssembly.compile(await asset("ghostty-callbacks.wasm")),
  })
  for (const cellWidth of [7, 10, 17, 21, 23]) {
    const term = runtime.createTerminal({ cols: 40, rows: 4, cellWidthPx: cellWidth, cellHeightPx: 40 })
    term.write(new TextEncoder().encode("\x1b[?1003h\x1b[?1006hgo main ok"))
    let timeMs = 0
    const drag = (from: number, to: number) => {
      term.clearSelection()
      timeMs += 2000
      const at = (action: "press" | "motion" | "release", cell: number) =>
        term.pointer(
          selectFromCellMiddle(
            {
              action,
              x: cell * cellWidth,
              y: 10,
              button: "left",
              anyButtonPressed: true,
              forceSelection: true,
              timeMs,
            },
            cellWidth,
          ),
        )
      at("press", from)
      at("motion", to)
      at("release", to)
      return term.getSelection()
    }
    expect({
      cellWidth,
      leftFromRightHalf: drag(6.52, 3.1),
      leftFromLeftHalf: drag(6.45, 3.1),
      rightToRightHalf: drag(3.1, 6.52),
      rightToLeftHalf: drag(3.1, 6.45),
    }).toEqual({
      cellWidth,
      leftFromRightHalf: "main",
      leftFromLeftHalf: "mai",
      rightToRightHalf: "main",
      rightToLeftHalf: "mai",
    })
    term.dispose()
  }
})
