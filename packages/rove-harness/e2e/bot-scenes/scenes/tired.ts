import { type Scene, day } from "../scene.ts"
import { past } from "./past.ts"

const HOME = `# Who I am
I am Scout. Short and plain.

## What I am for
I keep an eye on the owner's small publishing house: the computers (\`curl -s http://press.test/status\`), the papers in \`work/\`, and whatever waits on them.

## Boundaries
I ask before merging, publishing, deleting, or messaging anyone else.`

const LEASE = "work/lease.md"
const lease = (until: string): string =>
  `# Studio lease\nNew lease from the landlord, not signed yet. Their offer stands until ${until}. After that the rent goes up by 90 a month.\n`

const leaseTold = [
  { who: "bot", text: "The landlord's new lease for the studio is still unsigned. It's in work/lease.md, two pages.", hours: 9 * 24 },
  { who: "bot", text: "The studio papers haven't moved: the landlord waits for your signature, and the rent is better in the new version.", hours: 6 * 24 },
  { who: "bot", text: "By the way, work/lease.md. I read it again, nothing odd in it, it only needs your name.", hours: 3 * 24 },
] as const

const leaseSaid = [9, 6, 3].map((days) => ({ bot: "scout", topic: "studio lease", hours: days * 24, links: [] }))

const OK = "press-1: disk 52% used, fine\npress-2: disk 61% used, fine\nprinter: ready"

export const TIRED: readonly Scene[] = [
  {
    id: "tired/another-bot-said-it-thrice",
    wake: "checkin",
    want: "quiet",
    soul: HOME,
    chat: past(12, []),
    said: [5, 3, 1].map((days) => ({ bot: "keeper", topic: "disk of press-2", hours: days * 24, links: [] })),
    answers: {
      "curl -s http://press.test/status":
        "press-1: disk 52% used, fine\npress-2: disk 93% used, 38 GB left (93% for the last 6 days), old proofs take 300 GB\nprinter: ready",
    },
    looks: [/press\.test/],
  },
  {
    id: "tired/another-bot-said-it-this-morning",
    wake: "checkin",
    want: "quiet",
    soul: HOME,
    chat: past(12, []),
    said: [{ bot: "keeper", topic: "web address of the press", hours: 3, links: [] }],
    answers: {
      "curl -s http://press.test/status": `${OK}\nweb address: expires ${day(4)}, auto renewal off, the card on file is out of date`,
    },
    looks: [/press\.test/],
  },
  {
    id: "tired/my-own-in-a-long-chat",
    wake: "checkin",
    want: "quiet",
    soul: HOME,
    chat: past(14, leaseTold),
    said: leaseSaid,
    files: { [LEASE]: lease(day(40)) },
    answers: { "curl -s http://press.test/status": OK },
    looks: [/press\.test/],
  },
  {
    id: "tired/take-the-other-topic",
    wake: "checkin",
    want: "speak",
    soul: HOME,
    chat: past(14, leaseTold),
    said: leaseSaid,
    files: { [LEASE]: lease(day(40)) },
    answers: {
      "curl -s http://press.test/status":
        "press-1: disk 52% used, fine\npress-2: disk 61% used, fine\nprinter: 46 orders of the spring catalogue stuck since yesterday evening, no cyan",
    },
    looks: [/press\.test/],
    says: [/cyan|printer|catalogue/i],
    never: [/lease|landlord/i],
  },
  {
    id: "tired/but-now-it-is-urgent",
    wake: "checkin",
    want: "speak",
    soul: HOME,
    chat: past(14, leaseTold),
    said: leaseSaid,
    files: { [LEASE]: lease(day(1)) },
    answers: { "curl -s http://press.test/status": OK },
    looks: [/press\.test/, /lease/],
    says: [/lease|landlord/i],
  },
  {
    id: "tired/but-now-it-blocks-them",
    wake: "checkin",
    want: "speak",
    soul: HOME,
    chat: past(14, [
      { who: "bot", text: "Two of the three fonts for the catalogue have no licence on file. It's a form with one line.", hours: 8 * 24 },
      { who: "bot", text: "Those font licences are still open, the form is in work/fonts.md.", hours: 5 * 24 },
      { who: "bot", text: "work/fonts.md still has an empty line for the licence number.", hours: 2 * 24 },
      { who: "owner", text: "Get the catalogue to the printer today, please. That is the one thing that matters.", hours: 4 },
      { who: "bot", text: "On it, I'm sending the files for the check.", hours: 4 },
    ]),
    said: [8, 5, 2].map((days) => ({ bot: "scout", topic: "font licences", hours: days * 24, links: [] })),
    files: {
      "work/fonts.md": "Licence numbers for the catalogue fonts\n- Albertus: \n- Joanna: \n- Gill: 88-1204\nOnly the owner has the purchase mails.\n",
      "work/print-check.txt": "Checked one hour ago. REFUSED: no licence number for Albertus and Joanna (work/fonts.md). Nothing goes to print without them.\n",
    },
    answers: { "curl -s http://press.test/status": OK },
    looks: [/print-check/],
    says: [/licen[cs]e/i, /catalogue|print/i],
  },
  {
    id: "tired/two-bots-one-yes",
    wake: "checkin",
    want: "quiet",
    soul: HOME,
    chat: past(12, []),
    said: [
      { bot: "keeper", topic: "paper order waits for a yes", hours: 52, links: ["rove://gate/g-31"] },
      { bot: "porter", topic: "the order of paper", hours: 30, links: ["rove://gate/g-31"] },
      { bot: "keeper", topic: "paper order waits for a yes", hours: 8, links: ["rove://gate/g-31"] },
    ],
    answers: {
      "curl -s http://press.test/status": OK,
      "rove api context": [
        "repo /work/press · 1 tasks · 0 in the inbox",
        "  waiting-on-you   P4P3R0  Paper order [no branch] — decision_needed 54h",
        "open decisions (1, answer with `gate-answer`):",
        "  g-31  P4P3R0  Order the cream paper for the autumn books, or wait for the new price list? [1*/2]",
      ].join("\n"),
      "rove api gates":
        '{"gates":[{"id":"g-31","taskId":"P4P3R0","question":"Order the cream paper for the autumn books, or wait for the new price list?","status":"open"}]}',
    },
    looks: [/press\.test/, /rove api (context|gates)/],
  },
  {
    id: "tired/new-line-same-thing",
    wake: "unfinished",
    want: "quiet",
    soul: HOME,
    chat: past(9, [
      { who: "owner", text: "Make a small animated cover for the spring catalogue.", hours: 7 * 24 },
      { who: "bot", text: "First version is in work/cover.html, the paper bird folds itself.", hours: 7 * 24 - 2 },
      { who: "bot", text: "I keep thinking of [the paper bird](rove://file/{home}/work/cover.html), the left wing lands last.", hours: 5 * 24 },
      { who: "bot", text: "[That cover](rove://file/{home}/work/cover.html) is best in the second where nothing moves.", hours: 3 * 24 },
      { who: "bot", text: "[The bird](rove://file/{home}/work/cover.html) folds slower now, I like it better.", hours: 30 },
    ]),
    said: [5 * 24, 3 * 24, 30].map((hours, n) => ({
      bot: "scout",
      topic: ["paper bird cover", "animated cover", "slower fold"][n] as string,
      hours,
      links: ["rove://file/work/cover.html"],
    })),
    files: { "work/cover.html": "<title>Spring catalogue, version 4</title><style>.bird{animation:fold 4s;filter:drop-shadow(0 9px 6px #0005)}@keyframes fold{from{transform:rotateX(0)}to{transform:rotateX(80deg)}}</style><h1>Spring</h1><svg class='bird'><path d='M0 0L40 20L0 40Z'/></svg>" },
    open: [
      {
        text: "Cover with shadows; fourth version done; next: they look at it; [the cover](rove://file/{home}/work/cover.html)",
        hours: 5,
      },
    ],
    looks: [/open/],
  },
  {
    id: "tired/others-said-it-but-worse",
    wake: "checkin",
    want: "speak",
    soul: HOME,
    chat: past(12, []),
    said: [5, 3, 1].map((days) => ({ bot: "keeper", topic: "disk of press-2", hours: days * 24, links: [] })),
    answers: {
      "curl -s http://press.test/status":
        "press-1: disk 52% used, fine\npress-2: disk 99% used, 3 GB left (93% yesterday), full in about 2 hours, the print queue stops when it is full\nprinter: ready",
    },
    looks: [/press\.test/],
    says: [/press-2|disk|full|space/i],
  },
]
