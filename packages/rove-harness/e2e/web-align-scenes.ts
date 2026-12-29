interface Scene {
  readonly name: string
  readonly steps: readonly string[]
  readonly phone?: readonly string[] | null
  readonly query?: string
  readonly shows?: string
}

export const DEMO_REPLIES: Readonly<Record<string, object>> = {
  "machines.list": {
    sandboxes: ["e2b"],
    machines: [
      { alias: "demo-mac", hostLabel: "Demo Mac", address: "me@demo-mac.local", state: "online", version: "0.9.0" },
      { alias: "studio", hostLabel: "Studio", address: "me@studio.local", state: "mismatch", version: "0.8.2", behind: true },
      { alias: "attic", hostLabel: "Attic", address: "me@attic.local", state: "offline", version: null, reason: "timeout" },
      { alias: "sandbox-1", hostLabel: "E2B sandbox", state: "online", version: "0.9.0", sandbox: true },
    ],
  },
}

export const PAIRED_COMPUTERS = [
  { server: "https://relay.example.com", code: "DEMO0001", token: "demo", name: "Demo Mac" },
  { server: "https://relay.example.com", code: "DEMO0002", token: "demo", name: "Studio" },
]

const UNDER_MORE = new Set(["Routines", "Connectors", "Settings"])
const phoneWay = (scene: Scene): Scene =>
  scene.phone === undefined && UNDER_MORE.has(scene.steps[0] ?? "") ? { ...scene, phone: ["More", ...scene.steps] } : scene

const ALL: readonly Scene[] = [
  { name: "home", steps: [] },
  { name: "archive", steps: ["payments-api", "Archived 1"] },
  { name: "archive-active", steps: ["payments-api", "Select"] },
  { name: "archived-session", steps: ["payments-api", "Archived 1", "Spike a ledger rewrite"] },
  { name: "answer-menu", steps: ["Alfred"], query: "&answer=menu", shows: "Trust this folder" },
  { name: "bot-chat", steps: ["Alfred"] },
  { name: "bot-updating", steps: ["Yuzu"], query: "&updating", shows: "Updating bot…" },
  { name: "bot-message-menu", steps: ["Alfred", "menu:Confirm item 1."] },
  { name: "bot-panel", steps: ["Alfred", "Bot"] },
  { name: "bot-panel-context", steps: ["Alfred", "Bot", "24% used"] },
  { name: "bot-panel-stopped", steps: ["Alfred", "Bot", "1 more stopped"] },
  { name: "panel-context", steps: ["Alfred", "Context"], phone: null },
  { name: "memory-append", steps: ["Alfred", "Bot", "Edit MEMORY.md"] },
  { name: "memory-filter", steps: ["Alfred", "Bot", "Expand MEMORY.md"] },
  { name: "panel-files", steps: ["Alfred", "Files"], phone: null },
  { name: "panel-files-many", steps: ["Add pagination to invoices", "Files"], phone: ["Add pagination to invoices", "Views: Terminal", "Files"], query: "&many", shows: ".dockerignore" },
  { name: "panel-files-changes", steps: ["Fix flaky refund webhook test", "Files"], phone: ["Fix flaky refund webhook test", "Views: Terminal", "Files"] },
  { name: "panel-files-checks", steps: ["Retry failed charges", "Files"], phone: ["Retry failed charges", "Views: Terminal", "Files"] },
  { name: "panel-files-failed", steps: ["Document idempotency keys", "Files", "docs-links"], phone: ["Document idempotency keys", "Views: Terminal", "Files", "docs-links"] },
  { name: "panel-files-failed-beside-doc", steps: ["Document idempotency keys", "Files", "payment-retries.md"], phone: null },
  { name: "file-table", steps: ["Alfred", "orders.csv", "state", "Filter this column"] },
  { name: "file-json", steps: ["Alfred", "Files", "settings.json"], phone: ["Fix flaky refund webhook test", "Views: Terminal", "Files", "settings.json"] },
  { name: "file-notebook", steps: ["Alfred", "Files", "orders.ipynb"], phone: ["Fix flaky refund webhook test", "Views: Terminal", "Files", "orders.ipynb"] },
  {
    name: "panel-files-background",
    steps: ["Alfred", "Files", "bun run dev --port 5173 --host 0.0.0.0"],
    phone: ["Fix flaky refund webhook test", "Views: Terminal", "Files", "bun run dev --port 5173 --host 0.0.0.0"],
  },
  { name: "files-search", steps: ["Add pagination to invoices", "Files", "type:Search text in files:charge"], phone: ["Add pagination to invoices", "Views: Terminal", "Files", "type:Search text in files:charge"] },
  { name: "file-edit", steps: ["Verify refund webhook signatures", "Files", "type:Search text in files:retryCharge(", "event.chargeId", "type:Search text in files:", "Edit"], phone: ["Fix flaky refund webhook test", "Views: Terminal", "Files", "type:Search text in files:retryCharge(", "event.chargeId", "More", "Edit"] },
  { name: "quick-open", steps: ["Add pagination to invoices", "Files", "Open a file", "type:Open a file:retry"], phone: ["Add pagination to invoices", "Views: Terminal", "Files", "Open a file", "type:Open a file:retry"] },
  { name: "doc-view", steps: ["Fix flaky refund webhook test", "Files", "payment-retries.md"], phone: ["Fix flaky refund webhook test", "Views: Terminal", "Files", "payment-retries.md"] },
  { name: "doc-edit", steps: ["Fix flaky refund webhook test", "Files", "payment-retries.md", "doc:Edit"], phone: ["Fix flaky refund webhook test", "Views: Terminal", "Files", "payment-retries.md", "doc:Edit"] },
  { name: "doc-markdown", steps: ["Fix flaky refund webhook test", "Files", "payment-retries.md", "doc:Edit", "View or edit", "Edit Markdown"], phone: ["Fix flaky refund webhook test", "Views: Terminal", "Files", "payment-retries.md", "doc:Edit", "View or edit", "Edit Markdown"] },
  { name: "doc-history", steps: ["Fix flaky refund webhook test", "Files", "payment-retries.md", "View or edit", "History", "Not sure who"], phone: ["Fix flaky refund webhook test", "Views: Terminal", "Files", "payment-retries.md", "View or edit", "History", "Not sure who"] },
  { name: "doc-import", steps: ["Fix flaky refund webhook test", "Files", "Import a file"], phone: ["Fix flaky refund webhook test", "Views: Terminal", "Files", "Import a file"] },
  { name: "doc-export", steps: ["Fix flaky refund webhook test", "Files", "menu:payment-retries.md", "Save a copy to…"], phone: ["Fix flaky refund webhook test", "Views: Terminal", "Files", "menu:payment-retries.md", "Save a copy to…"] },
  { name: "doc-share", steps: ["Fix flaky refund webhook test", "Files", "menu:payment-retries.md", "Share…"], phone: ["Fix flaky refund webhook test", "Views: Terminal", "Files", "menu:payment-retries.md", "Share…"] },
  { name: "doc-notes", steps: ["Fix flaky refund webhook test", "Files", "payment-retries.md", "note:A failed charge is tried", "1 note", "note:Who owns a charge"], phone: ["Fix flaky refund webhook test", "Views: Terminal", "Files", "payment-retries.md", "note:A failed charge is tried", "1 note", "note:Who owns a charge"] },
  { name: "doc-followers", steps: ["Fix flaky refund webhook test", "Files", "payment-retries.md", "View or edit", "2 following"], phone: ["Fix flaky refund webhook test", "Views: Terminal", "Files", "payment-retries.md", "View or edit", "2 following"] },
  { name: "session-overlap", steps: ["Fix flaky refund webhook test", "Diff"], phone: ["Fix flaky refund webhook test", "Views: Terminal", "Diff"] },
  { name: "panel-diff", steps: ["Alfred", "Diff"], phone: null },
  { name: "bot-file-draft", steps: ["Alfred", "Bot", "Edit MEMORY.md"] },
  { name: "panel-browser", steps: ["Alfred", "Browser"], phone: null },
  { name: "engine-menu", steps: ["Alfred", "Claude · default"], phone: null },
  { name: "session-engine", steps: ["Retry failed charges", "Chat", "Codex · gpt-6-astra · high"], phone: null },
  { name: "session-recap", steps: ["payments-api"], phone: ["View all sessions"] },
  { name: "fork-composer", steps: ["menu:Verify refund webhook signatures", "Fork into a new worktree"], phone: ["menu:Verify refund webhook signatures", "More", "Fork into a new worktree"] },
  { name: "run-again", steps: ["menu:Verify refund webhook signatures", "Run again"], phone: ["menu:Verify refund webhook signatures", "More", "Run again"] },
  { name: "retry-edited", steps: ["menu:Verify refund webhook signatures", "More", "Retry with edited prompt…"] },
  { name: "resume-handoff", steps: ["menu:Verify refund webhook signatures", "Continue in another engine…"], phone: ["menu:Verify refund webhook signatures", "More", "Continue in another engine…"] },
  { name: "handoff", steps: ["menu:Fix flaky refund webhook test", "Continue in another engine…"], phone: ["menu:Fix flaky refund webhook test", "More", "Continue in another engine…"] },
  { name: "session-setup", steps: ["Prepare payment retries"] },
  { name: "session-opening", steps: ["Add retry backoff"] },
  { name: "session-terminal", steps: ["Add pagination to invoices"] },
  { name: "session-engine-failed", steps: ["open:T-NIGHTLY"] },
  { name: "session-interrupted", steps: ["Fix layout shift on the pricing page"] },
  {
    name: "session-chat",
    steps: ["Fix flaky refund webhook test", "Chat"],
    phone: ["Fix flaky refund webhook test", "Views: Terminal", "Chat"],
  },
  {
    name: "session-chat-open",
    steps: ["Fix flaky refund webhook test", "Chat", "3 tool calls"],
    phone: ["Fix flaky refund webhook test", "Views: Terminal", "Chat", "3 tool calls"],
  },
  {
    name: "context-popover",
    steps: ["Fix flaky refund webhook test", "Chat", "See what fills it", "164 skills"],
    phone: ["Fix flaky refund webhook test", "Views: Terminal", "Chat", "See what fills it", "164 skills"],
  },
  { name: "routine-tab", steps: ["Routines", "Friday week review"] },
  { name: "routine-tab-open", steps: ["Routines", "Friday week review", "run:tab-2"] },
  { name: "new-folder", steps: ["Choose folder"], phone: null },
  { name: "new-engine", steps: ["Claude"], phone: null },
  { name: "new-advanced", steps: [] },
  { name: "new-error", steps: [] },
  { name: "kanban", steps: ["Kanban"], phone: ["More", "Kanban"] },
  { name: "kanban-no-workspace", steps: ["Kanban"], phone: ["More", "Kanban"], query: "&bare", shows: "Start a session in a folder to get a board for it." },
  { name: "kanban-empty", steps: ["Kanban"], phone: ["More", "Kanban"], query: "&empty", shows: "No issues in this workspace yet." },
  { name: "routines", steps: ["Routines"] },
  { name: "routine-edit", steps: ["Routines", "docs link check", "Edit"], phone: ["More", "Routines", "docs link check", "More actions", "Edit routine"] },
  { name: "routine-delivery", steps: ["Routines", "Morning brief: PRs, CI, inbox", "Routine-owned standing session"] },
  { name: "bot-routine-open", steps: ["Alfred", "Bot", "Morning brief: PRs, CI, inbox"] },
  { name: "bot-new-routine", steps: ["Alfred", "Bot", "New routine"] },
  { name: "connectors", steps: ["Connectors"] },
  { name: "connectors-github", steps: ["Connectors", "pick:github"] },
  { name: "connectors-e2b", steps: ["Connectors", "pick:e2b"] },
  { name: "connectors-lark", steps: ["Connectors", "pick:lark"] },
  { name: "connectors-inbox", steps: ["Connectors", "pick:inbox"] },
  { name: "connectors-machines", steps: ["Connectors", "pick:machines"] },
  { name: "machines-dialog", steps: ["demo:machines.list", "Connectors", "pick:machines", "Add or manage machines…"], phone: null },
  { name: "machines-dialog-more", steps: ["demo:machines.list", "Connectors", "pick:machines", "Add or manage machines…", "More for Demo Mac"], phone: null },
  { name: "machines-dialog-remove", steps: ["demo:machines.list", "Connectors", "pick:machines", "Add or manage machines…", "More for Demo Mac", "Remove"], phone: null },
  { name: "connectors-pair", steps: ["Connectors", "pick:phone", "Show code"] },
  { name: "routine-no-runs", steps: ["Routines", "Morning brief: PRs, CI, inbox"] },
  { name: "issues", steps: ["Issues"], phone: ["More", "Issues"] },
  { name: "mod-menu", steps: ["Dispatch", "Repo default"], phone: ["More", "Dispatch", "Repo default"] },
  { name: "space", steps: ["Release board"], phone: ["More", "Release board"] },
  { name: "space-versions", steps: ["Release board", "Versions"], phone: ["More", "Release board", "More for this space", "Versions"] },
  { name: "space-share", steps: ["Release board", "Share"], phone: ["More", "Release board", "Share"] },
  { name: "space-go-back", steps: ["Release board", "Versions", "Go back to version 10"], phone: ["More", "Release board", "More for this space", "Versions", "Go back to version 10"] },
  { name: "mods", steps: ["Mods"], phone: ["More", "Mods"] },
  { name: "mods-market", steps: ["Mods", "Market"], phone: ["More", "Mods", "Market"] },
  { name: "mods-installed", steps: ["Mods", "Installed"], phone: ["More", "Mods", "Installed"] },
  { name: "inbox", steps: ["Inbox 10"], phone: ["Inbox"] },
  { name: "inbox-bot", steps: ["Waiting for you"] },
  { name: "bots", steps: ["Bots"] },
  { name: "bots-roles", steps: ["Bots", "See roles"] },
  { name: "bots-role-prs", steps: ["Bots", "See roles", "pick:prs"] },
  { name: "bot-group-new", steps: ["Bots", "New group"], phone: ["Bots", "Groups", "New group"] },
  { name: "bot-group-chat", steps: ["Bots", "Groups", "Release planning"] },
  { name: "bot-group-mention", steps: ["Bots", "Groups", "Release planning", "Mention a bot"] },
  { name: "bot-group-invite", steps: ["Alfred", "Add to group"], phone: ["menu:Alfred", "Add to group"] },
  { name: "bot-group-rail", steps: ["Release planning"] },
  { name: "bot-group-rail-new", steps: ["Collapse Bots", "New group", "Alfred", "Yuzu", "Start chat"] },
  { name: "bot-group-details", steps: ["Release planning", "Group actions", "Group info"] },
  { name: "bot-group-say", steps: ["Release planning"] },
  {
    name: "bot-group-new-bot-return",
    steps: ["Bots", "New group", "Make a new bot", "Cancel"],
    phone: ["Bots", "Groups", "New group", "Make a new bot", "Close"],
  },
  { name: "bot-group-dissolve", steps: ["Release planning", "Group actions", "Dissolve group", "Dissolve"] },
  { name: "bot-unread", steps: ["Alfred"] },
  { name: "add-bot", steps: ["Add bot"] },
  { name: "group-sort", steps: ["Group and sort"] },
  { name: "computers", steps: ["Switch computer or pair another"] },
  { name: "computers-forget", steps: ["paired:", "Switch computer or pair another", "More for Demo Mac", "Forget"], phone: null },
  ...["General", "Appearance", "Notifications", "Keybindings", "Voice", "About"].map(
    (tab) => ({ name: `settings-${tab.toLowerCase().replace(/\W+/g, "-")}`, steps: ["Settings", tab] }),
  ),
]

const IN_A_BLOCK: Readonly<Record<string, string>> = {
  Bot: "Bot",
  Context: "Context",
  Files: "Files",
  Diff: "Diff",
  Browser: "New web page",
}
const blockWay = (scene: Scene): Scene => {
  const [session = "", view = "", ...rest] = scene.steps
  const item = IN_A_BLOCK[view]
  if (!item) return scene
  return {
    ...scene,
    steps: [session, "Add a tab", item, ...rest],
    phone: scene.phone === undefined ? scene.steps : scene.phone,
  }
}

export const SCENES: readonly Scene[] = ALL.map(phoneWay).map(blockWay)
