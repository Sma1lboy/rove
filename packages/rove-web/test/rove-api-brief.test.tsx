import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import { locale } from "../src/i18n/index.ts"
import { liveToolBrief, ownFileBrief, roveApiBrief } from "../src/mods/rove-api-brief.ts"
import { stepBrief } from "../src/transcript/live/step-brief.ts"
import { labelTool } from "../src/transcript/live/step-brief.ts"
import { InBotChat, InProject } from "../src/transcript/notice-label.ts"
import { ToolRow } from "../src/transcript/transcript-parts.tsx"

const titles = (id: string) => (id === "T1" ? "bot2" : undefined)
const brief = (command: string) => roveApiBrief({ command }, titles)

test("a rove api call reads as what it does, with the session's title and the message behind it", () => {
  expect(brief('rove api send --task-id T1 --tab tab-1 --prompt "hi there"')).toEqual({
    summary: "Passing word to bot2",
    full: "hi there",
  })
  expect(brief("cd /x && rove api send --task-id T1 --prompt-file - <<'EOF'\nline one\nline two\nEOF")).toEqual({
    summary: "Passing word to bot2",
    full: "line one\nline two",
  })
  expect(
    brief("/Users/me/.bun/bin/rove api panel-show --view browser --url https://a.dev/x?token=s3cret")?.summary,
  ).toBe("Opening a.dev in the browser panel")
  expect(brief("rove api panel-show --view browser --path site/index.html")?.summary).toBe(
    brief("rove api panel-show --view files --path site/index.html")?.summary,
  )
  expect(brief("rove api send --task-id T9 --prompt x")?.summary).toBe("Passing word to a session")
  expect(brief("rove api add --repo /r --count 3 --prompt-file b.md")?.summary).toBe("Starting 3 sessions side by side")
  expect(brief('rove api bot-create --name "Morning Scout" --id scout --soul-file drafts/scout.md --gate g-3')).toEqual(
    {
      summary: "Making a bot called Morning Scout",
      bot: { name: "Morning Scout", id: "scout" },
    },
  )
  expect(brief("ls -la")).toBeNull()
})

test("the forms a bot really runs each read as their own action", () => {
  const said = (command: string) => brief(command)?.summary
  expect(said('rove api gate-raise --question "Ship today?" --option yes --option no')).toBe("Asking you: Ship today?")
  expect(said('rove api gate-raise --replaces g-4 --question "Ship tonight?"')).toBe(
    "Let me rephrase that: Ship tonight?",
  )
  expect(said("rove inbox token bind rss-feed alerts --bot self")).toBe("Taking messages from 2 channels")
  expect(said("rove inbox token bind rss-feed --bot self --json")).toBe("Taking messages from this channel")
  expect(said("rove inbox token bind rss-feed --bot alfred")).toBe("Passing a channel to alfred")
  expect(said("rove inbox token unbind a b c")).toBe("Setting 3 channels back to notify-only")
  expect(said('rove api bot-rename --name "Yuzu"')).toBe("Changing my name to Yuzu")
  expect(said("rove mod widget weather.today")).toBe("Trying out the widget")
  expect(said("rove api archive --task-id T1")).toBe("Archiving bot2")
  expect(said("rove api unarchive --task-ids T1,T2")).toBe("Bringing a few sessions back")
  expect(said('rove api page-publish --file r.html --title "Weekly"')).toBe("Putting a page up: Weekly")
  expect(said('rove api notify --push --title "Deploy is out"')).toBe("Sending a heads-up to your phone: Deploy is out")
  expect(said("bun --conditions=browser /src/cli/rove.ts api read-output --task-id T1 --tab tab-1")).toBe(
    "Seeing what bot2 said",
  )
  expect(said("ROVE_HOME=/tmp/h rove api list")).toBe("Looking over the sessions")
  expect(said("rove api deliveries --task-id T1")).toBe("Checking which reports bot2 still owes")
  expect(said("rove api deliveries --since-days 1")).toBe("Checking the reports of every session")
})

test("real launchers, quoted paths and live labels are read; message text and odd addresses stay out of the row", () => {
  const said = (command: string) => brief(command)?.summary
  expect(said("/Users/demo/.bun/bin/bun --conditions=browser /src/cli/rove.ts api get-task --task-id T1")).toBe(
    "Checking on bot2",
  )
  expect(said('"/Users/de mo/.bun/bin/bun" --conditions=browser "/Users/de mo/rove/src/cli/rove.ts" api list')).toBe(
    "Looking over the sessions",
  )
  expect(
    liveToolBrief(
      "Bash /Users/demo/.bun/bin/bun --conditions=browser /src/cli/rove.ts api read-output --task-id T1",
      titles,
    ),
  ).toBe("Seeing what bot2 said")
  expect(said('rove api send --task-id T1 --prompt "rename with --title Nope and bind --bot self"')).toBe(
    "Passing word to bot2",
  )
  expect(said("rove api add --prompt-file - <<'EOF'\n--title Nope --count 9\nEOF")).toBe("Starting a new session")
  expect(said(`rove api batch --json '[{"verb":"update","--title":"Nope"}]'`)).toBe("Doing a few things at once")
  expect(said("rove inbox token bind rss --bot self --json")).toBe("Taking messages from this channel")
  expect(said("rove api spawn-task --title Draft")).toBe("Starting a session: Draft")
  for (const url of ["file:///Users/me/secret.html", "data:text/html,hi", "not a url", "/x?token=abc"])
    expect(said(`rove api panel-show --view browser --url '${url}'`)).toBe("Opening the browser panel")
})

test("text that only mentions a rove command is not read as running it", () => {
  expect(brief('echo "next: rove api send --task-id T1 --prompt hi"')).toBeNull()
  expect(brief("echo rove api archive --task-id T1")).toBeNull()
  expect(brief("cat <<'EOF' > notes.md\nrove api delete --task-id T1\nEOF")).toBeNull()
  expect(brief("grep -n 'rove api notify' docs/*.md")).toBeNull()
  expect(brief("rove api no-such-verb --x 1")).toBeNull()
  expect(brief("rove inbox token frobnicate")).toBeNull()
})

test("a channel's token or a page's path never lands in the row", () => {
  const summary = brief("rove inbox token add --name rss --bot self --rate 2/s")?.summary ?? ""
  expect(summary).toBe("Opening an outside channel straight to me: rss")
  expect(brief("rove api worktree-file --task-id T1 --path /Users/me/secret/plan.md")?.summary).toBe("Reading plan.md")
})

test("a bot writing its own soul or memory reads as that, and nothing else does", () => {
  const edit = (file_path: string, name = "Edit") => ({ name, callId: "c1", input: { file_path } })
  expect(ownFileBrief(edit("/Users/x/.rove/bots/alfred/SOUL.md"), true)?.name).toBe("Purpose")
  expect(ownFileBrief(edit("/Users/x/.rove/bots/alfred/MEMORY.md", "Write"), false)?.summary).toBe("Remembered")
  expect(ownFileBrief(edit("/Users/x/.rove/bots/alfred/SOUL.md", "Read"), true)).toBeNull()
  expect(ownFileBrief(edit("/Users/x/code/app/SOUL.md"), true)).toBeNull()
  expect(ownFileBrief(edit("/Users/x/.rove/bots/alfred/memory/trip.md"), true)).toBeNull()
})

test("live headless tool labels resolve rove api and own-file actions to plain words", () => {
  expect(liveToolBrief('Bash rove api send --task-id T1 --prompt "hi"', titles)).toBe("Passing word to bot2")
  expect(liveToolBrief("Edit /Users/x/.rove/bots/alfred/SOUL.md", titles)).toMatch(/what it is for/i)
  expect(liveToolBrief("Read /Users/x/code/app/README.md", titles)).toBeNull()
})

test("a rove call that failed keeps its name and its failure; the error shows once, opened", () => {
  const row = (command: string, output: string, showOutput: boolean) =>
    renderToStaticMarkup(
      <ToolRow
        tool={{ name: "bash", callId: "c9", summary: command, input: { command } }}
        failed
        output={output}
        show={{ output: showOutput }}
      />,
    )
  const error = "TASK_NOT_FOUND: no task T9 (token=abc123)"
  for (const showOutput of [true, false]) {
    const send = row(
      "/Users/demo/.bun/bin/bun --conditions=browser /src/cli/rove.ts api send --task-id T9 --prompt hi",
      error,
      showOutput,
    )
    expect(send).toContain("Passing word to a session")
    expect(send).toContain("didn’t work")
    expect(send.split("TASK_NOT_FOUND").length - 1).toBe(1)
    expect(send).not.toContain("/Users/demo")
  }
  const made = row('rove api bot-create --name "Scout" --id scout', "BAD_ENGINE", true)
  expect(made).toContain("Making a bot called Scout")
  expect(made).not.toContain("Open Scout")
})

test("a row names the session by its title, also when the command holds its id in a variable", () => {
  const said = (command: string) => brief(command)?.summary
  const stop = 'id=T1\nrove api interrupt --task-id "$id"'
  expect(said(stop)).toBe("Asking bot2 to stop for now")
  expect(stepBrief({ name: "Bash", callId: "c1", input: { command: stop } }, titles, false)?.line).toBe(
    "Asking bot2 to stop for now",
  )
  expect(said(`for s in T1; do rove api send --task-id \${s} --prompt "go on"; done`)).toBe("Passing word to bot2")
})

test("without a known title the row is a plain sentence, with no name in quotation marks", () => {
  locale.set("zh")
  const said = (command: string) => brief(command)?.summary
  expect(said("rove api interrupt --task-id T9")).toBe("叫停这一轮")
  expect(said("rove api send --task-id T9 --prompt hi")).toBe("带句话给一个会话")
  expect(said("rove api send --task-id T1 --prompt hi")).toBe("带句话给「bot2」")
  expect(said("for s in T1 T2; do rove api send --task-id $s --prompt hi; done")).toBe("带句话给一个会话")
  locale.set("en")
})

test("a row of several commands says what was changed, else what came last", () => {
  const asked = brief(
    "rove api schema send\nrove api send --task-id T1 --prompt-file - <<'EOF'\nfirst\nEOF\nrove api list",
  )
  expect(asked).toEqual({ summary: "Passing word to bot2", full: "first" })
  expect(
    brief("cat <<'EOF' > n.md\nnotes\nEOF\nrove api send --task-id T1 --prompt-file - <<'EOF'\nsecond\nEOF")?.full,
  ).toBe("second")
  expect(brief("rove api schema send && rove api read-output --task-id T1")?.summary).toBe("Seeing what bot2 said")
  expect(brief("rove api list; rove api gate-answer --gate g-1 --option a; rove api gates")?.summary).toBe(
    "Answering the question from earlier",
  )
})

test("an answer row leaves out (Recommended), in every language, for one answer and for several", () => {
  const row = (output: string) =>
    renderToStaticMarkup(
      <ToolRow
        tool={{
          name: "AskUserQuestion",
          callId: "c1",
          summary: "",
          input: { questions: [{ question: "Which?" }, { question: "When?" }] },
        }}
        failed={false}
        output={output}
        show={{ output: false }}
      />,
    )
  const done = row('User has answered: "Which?"="Colourful (Recommended)", "When?"="今天（推荐）".')
  expect(done).toContain("Colourful · 今天")
  expect(done).not.toMatch(/Recommended|推荐/)
  const half = row(
    "The user replied in their own words instead of picking an option.\nAlready answered:\n- Which? → Colourful (Recommended)",
  )
  expect(half).toContain("Colourful")
  expect(half).not.toContain("Recommended")
})

test("a session named through a shell variable is told by its title, and a loop over several by the first", () => {
  const [one, two, three] = ["01M9A1B2C3D4E5F6G7H8J9K0M1", "01M9A1B2C3D4E5F6G7H8J9K0M2", "01M9A1B2C3D4E5F6G7H8J9K0M3"]
  const known = (id: string) => ({ [one]: "Opening hours", [two]: "Menu prices" })[id]
  const said = (command: string) => roveApiBrief({ command }, known)?.summary
  expect(said(`export id=${one}\nrove api question-answer --task-id "$id" --option 1`)).toBe(
    "Answering Opening hours's question",
  )
  expect(said(`T=${two}; rove api read-output --task-id $T --final`)).toBe("Seeing what Menu prices said")
  expect(said(`ids="${one} ${two} ${three}"; for id in $ids; do rove api send --task-id $id --prompt hi; done`)).toBe(
    "Passing word to Opening hours and 2 more",
  )
  expect(said(`for id in ${one} ${two}; do rove api send --task-id $id --prompt hi; done`)).toBe(
    "Passing word to Opening hours and 1 more",
  )
  expect(said("rove api question-answer --task-id $id --option 1")).toBe("Answering a session's question")
  locale.set("zh")
  expect(said(`for id in ${one} ${two}; do rove api send --task-id $id --prompt hi; done`)).toBe(
    "带句话给「Opening hours」和另外 1 个会话",
  )
  locale.set("en")
})

test("a running step that came as one line never shows a folder of the computer", () => {
  const home = "/Users/Shared/lin/.rove/bots/rove"
  const line = (command: string) => stepBrief(labelTool(`Bash ${command}`), titles, true).line
  expect(line(`cd ${home} id=T1 rove api send --task-id $id --prompt hi`)).toBe("Passing word to bot2")
  expect(line(`cd ${home} git status`)).toBe("Git status")
  for (const command of [`cd ${home}`, `cd ${home} id=T1 echo $id`, `echo ${home}/notes/today.md`, `# look ${home}/a`])
    expect(line(command)).not.toMatch(/Users|\.rove/)
})

test("in a bot's own chat Rove's commands carry no tool name, elsewhere they do", () => {
  const tool = { callId: "c", name: "Bash", summary: "", input: { command: "rove api list" } }
  const row = (inBot: boolean) =>
    renderToStaticMarkup(
      <InBotChat.Provider value={inBot}>
        <ToolRow plain tool={tool} failed={false} show={{}} />
      </InBotChat.Provider>,
    ).replace(/<[^>]+>/g, " ")
  expect(row(true)).toContain("Looking over the sessions")
  expect(row(true)).not.toContain("Rove")
  expect(row(false)).toMatch(/Rove\s+Looking over the sessions/)
})

test("listing tracked files and reading Rove's skill say so in both languages", () => {
  const line = (name: string, input: object) => stepBrief({ name, callId: "c", input }, titles, false).line
  const both = () => [line("Bash", { command: "git ls-files" }), line("Skill", { skill: "rove" })]
  expect(both()).toEqual(["List files", "Look up how to use Rove"])
  expect(line("Skill", { skill: "pdf" })).toBe("Skill pdf")
  const saved = (name: string, input: object, summary: string) =>
    renderToStaticMarkup(<ToolRow tool={{ name, callId: "c", input, summary }} failed={false} show={{}} />).split(
      "</summary>",
    )[0]
  expect(saved("Bash", { command: "git ls-files" }, "git ls-files")).not.toContain("git ls-files")
  locale.set("zh")
  expect(both()).toEqual(["列出文件", "看 Rove 的用法"])
  locale.set("en")
})

test("a row names a file by its place in the project, running, saved and opened", () => {
  const root = "/Users/lin/.rove/worktrees/lin-noodles-2c68ef86e706/monitor/"
  const inside = (path: string) => (path.startsWith(root) ? path.slice(root.length) : undefined)
  const row = (file_path: string, plain: boolean) => {
    const summary = `…/monitor/${file_path.slice(root.length)}`
    const tool = { callId: "c", name: "Read", input: { file_path }, summary, full: file_path }
    return renderToStaticMarkup(
      <InProject.Provider value={inside}>
        <ToolRow plain={plain} tool={tool} failed={false} output="x" show={{ output: true }} />
      </InProject.Provider>,
    ).replace(/<[^>]+>/g, "")
  }
  for (const plain of [true, false])
    for (const file of ["index.html", "src/pages/menu/index.html"]) {
      expect(row(`${root}${file}`, plain)).toContain("index.html")
      expect(row(`${root}${file}`, plain)).not.toMatch(/lin-noodles|monitor|Users/)
    }
  expect(row(`${root}src/pages/menu/index.html`, false)).toContain("src/pages/menu/index.html")
  expect(row("/etc/hosts", false)).toContain("/etc/hosts")
})
