
import { existsSync } from "node:fs"
import { castPath, type Film } from "./film/film.ts"
import { render } from "./film/render.ts"
import { take } from "./film/take.ts"
import { autoRouting, prepareAutoRouting } from "./films/auto-routing.ts"
import { contribEngine } from "./films/contrib-engine.ts"
import { helloEvents } from "./films/hello-events.ts"
import { kanban } from "./films/kanban.ts"
import { multirepo } from "./films/multirepo.ts"
import { routines } from "./films/routines.ts"
import { settingsDemo } from "./films/settings-demo.ts"
import { taskBoard } from "./films/task-board.ts"
import { turnNotify } from "./films/turn-notify.ts"

const FILMS: Record<string, Film> = {
  kanban,
  routines,
  "task-board": taskBoard,
  "contrib-engine": contribEngine,
  "settings-demo": settingsDemo,
  "hello-events": helloEvents,
  "turn-notify": turnNotify,
  "auto-routing": autoRouting,
  multirepo,
}

const PREPARE: Record<string, () => Promise<void>> = { "auto-routing": prepareAutoRouting }

const [command, ...names] = process.argv.slice(2)
const pick = (name: string): Film => {
  const film = FILMS[name]
  if (!film) throw new Error(`unknown film ${JSON.stringify(name)} — one of: ${Object.keys(FILMS).join(", ")}`)
  return film
}

if (command === "setup" && names.length === 1) {
  const film = pick(names[0] as string)
  if (!film.setup) throw new Error(`${film.name} uses the shared hero fixture (hero-fixture.ts)`)
  await film.setup()
} else if (command === "take" && names.length === 1) {
  const film = pick(names[0] as string)
  await PREPARE[film.name]?.()
  console.log(await take(film))
} else if (command === "render") {
  for (const film of names.length > 0 ? names.map(pick) : Object.values(FILMS)) {
    if (names.length === 0 && !existsSync(castPath(film.name))) {
      console.log(`[film:${film.name}] skipped — no cast (bun e2e/film.ts take ${film.name})`)
      continue
    }
    await render(film)
  }
} else {
  throw new Error("usage: bun e2e/film.ts setup <name> | take <name> | render [name…]")
}
