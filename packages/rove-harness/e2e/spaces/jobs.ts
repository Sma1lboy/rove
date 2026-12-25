export const JOB = "Cut release"
export const promptOf = (version: string) => `Cut release ${version} by the book.`

export const jobManifest = (repo: string) => `
[[spaces.jobs]]
id = "cut"
label = "${JOB}"
repo = ${JSON.stringify(repo)}
session = "own"
prompt = "${promptOf("{version}")}"
params = { version = { type = "text", pattern = "[0-9.]+" } }
`

export const jobPage = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width"><title>Release</title><style>
body { font: 14px system-ui; margin: 12px } button, input { font: inherit; min-height: 44px }
</style></head><body><input id="version" aria-label="Version"> <button id="cut">${JOB}</button>
<p id="note"></p><ul id="runs"></ul><script>
const note = document.getElementById("note"), list = document.getElementById("runs")
document.getElementById("cut").onclick = async () => {
  note.textContent = "asking"
  try {
    const said = await rove.run("cut", { version: document.getElementById("version").value })
    note.textContent = said.state
  } catch (err) { note.textContent = "refused " + err.code }
}
rove.runs.on((runs) => list.replaceChildren(...runs.map(({ by, state }) => {
  const line = document.createElement("li")
  line.textContent = by.name + ": " + state
  return line
})))
</script></body></html>`
