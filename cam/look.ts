// look.ts <take dir> <out dir>: how many frames a second each clip got while things moved, and small pictures of its moments
const [dir, out] = process.argv.slice(2)
const marks = await Bun.file(`${dir}/marks.json`).json()
const small = (from: string, to: string, width: number) => Bun.spawnSync(["sips", "-Z", String(width), "-s", "format", "jpeg", "-s", "formatOptions", "55", from, "--out", to])
for (const [id, s] of Object.entries(marks.shots) as [string, any][]) {
  const frames: [number, string][] = await Bun.file(`${dir}/${id}/frames.json`).json()
  const rate = (from: number, to: number) => Math.round(frames.filter(([t]) => t >= from && t < to).length / (to - from))
  console.log(`clip ${id}: ${frames.length} frames in ${s.duration} s; in the second after each click: ${s.clicks.map((c: any) => `${c.mark ?? "?"} ${rate(c.down, c.down + 1)}/s`).join(", ")}; views ${JSON.stringify(s.views)}`)
  console.log(`  marks ${Object.entries(s.marks).map(([name, list]: [string, any]) => `${name}@${[list.at(-1).x, list.at(-1).y, list.at(-1).w, list.at(-1).h].map(Math.round).join(",")}`).join(" ")}`)
  const times = [...new Set((Object.entries(s.events) as [string, number][]).filter(([name]) => name !== "end").flatMap(([, t]) => [t + 0.12, t + 0.7]).map((t) => t.toFixed(2)))].slice(0, 12)
  for (const t of times) {
    const frame = frames.findLast(([at]) => at <= Number(t)) ?? frames[0]!
    small(`${dir}/${id}/${frame[1]}`, `${out}/${marks.take}-${id}-${t.padStart(6, "0")}.jpg`, 1280)
  }
  for (const name of Object.keys(s.events).filter((one) => one.startsWith("screen-"))) small(`${dir}/${id}/${name}.png`, `${out}/${marks.take}-${id}-${name}.jpg`, 1920)
  if (s.rates?.length) console.log(`  slow ${JSON.stringify(s.rates)}; events ${JSON.stringify(s.events)}`)
  for (const [name, plate] of Object.entries(s.plates) as [string, any][]) for (const tile of plate.tiles ?? [plate]) small(`${dir}/${id}/${tile.file}`, `${out}/${marks.take}-${id}-${tile.file.replace(".png", "")}.jpg`, plate.tiles ? 960 : 1920)
}
