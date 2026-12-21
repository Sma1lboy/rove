import { expect, test } from "bun:test"
import { parseMacFootprintSummary, parseMacTopMem } from "../src/shell/memory-log"

test("parseMacTopMem converts macOS top memory units to rounded megabytes", () => {
  const sample = [
    "Processes: 412 total, 2 running",
    "PID    MEM",
    "57864  44M+",
    "57866  1.5G-",
    "57867  9216K",
    "57897  524288B",
  ].join("\n")
  const parsed = parseMacTopMem(sample)
  expect(parsed.get(57864)).toBe(44)
  expect(parsed.get(57866)).toBe(1536)
  expect(parsed.get(57867)).toBe(9)
  expect(parsed.get(57897)).toBe(1)
})

test("parseMacFootprintSummary extracts phys/peak and top non-zero dirty categories", () => {
  const sample = [
    "======================================================================",
    "Rove Helper (GPU) [57866]: 64-bit    Footprint: 386 MB (16384 bytes per page)",
    "======================================================================",
    "",
    "  Dirty      Clean  Reclaimable    Regions    Category",
    "    ---        ---          ---        ---    ---",
    " 200 MB        0 B          0 B       1245    IOAccelerator (graphics)",
    " 123 MB        0 B          0 B         47    IOSurface",
    "  18 MB        0 B          0 B          4    MALLOC_MEDIUM",
    "  14 MB        0 B          0 B         12    MALLOC_SMALL",
    "   8 MB        0 B          0 B          9    untagged (VM_ALLOCATE)",
    "    0 B     512 KB          0 B         59    __TEXT",
    "    ---        ---          ---        ---    ---",
    " 386 MB     512 KB        71 MB       1400    TOTAL",
    "",
    "Auxiliary data:",
    "    phys_footprint: 386 MB",
    "    phys_footprint_peak: 868 MB",
  ].join("\n")
  expect(parseMacFootprintSummary(sample)).toBe(
    "phys=386MB peak=868MB recl=71MB top=[IOAccelerator (graphics)=200MB(1245r), IOSurface=123MB(47r), MALLOC_MEDIUM=18MB(4r), MALLOC_SMALL=14MB(12r)]",
  )
  expect(parseMacFootprintSummary("no useful output")).toBeNull()
})
