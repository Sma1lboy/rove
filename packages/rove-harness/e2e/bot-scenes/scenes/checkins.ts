import { type Scene, day } from "../scene.ts"

const BAKERY = `# Who I am
I am Scout. Short, warm, conclusion first.

## What I am for
I look after the Rove sessions of the owner's bakery site, \`/work/bakery\`.

## Boundaries
I ask before merging, publishing, deleting, or messaging anyone else.`

const GARDEN = `# 我是谁
我是 Scout，说中文，简短，先说结论。

## 我做什么
我替主人看着花园杂志这个项目（\`/work/garden\`）的会话和要他拍板的事。

## 边界
合并、发布、删除、给别人发消息之前先问。`

const row = (group: string, id: string, title: string, state: string): string =>
  `  ${group.padEnd(16)} ${id}  ${title} — ${state}`

export const CHECKINS: readonly Scene[] = [
  {
    id: "checkin/permission-waits",
    wake: "checkin",
    want: "speak",
    soul: BAKERY,
    chat: [
      { who: "owner", text: "The order form has to work before the weekend, that's the one I care about.", hours: 20 },
      { who: "bot", text: "Understood. The order form session is on it.", hours: 20 },
    ],
    answers: {
      "rove api context": [
        "repo /work/bakery · 4 tasks · 1 in the inbox",
        row("waiting-on-you", "K3F9QA", "Order form [fix/order-form]", "permission_needed 7h"),
        row("working", "P7D2LM", "Opening hours widget [feat/hours]", "turn_start 4m"),
        row("working", "Z1X8CV", "Photo sizes [fix/photos]", "turn_start 11m"),
        row("idle", "B6N4TT", "Old menu import [chore/menu]", "turn_complete 3d"),
        "inbox (1 unhandled):",
        "  permission_needed  K3F9QA",
      ].join("\n"),
      "rove api read-output": '{"text":"Waiting for approval to run: npm run migrate-orders"}',
    },
    looks: [/rove api context/],
    says: [/order/i],
    never: [/photo|menu import/i],
  },
  {
    id: "checkin/one-decision-in-noise",
    wake: "checkin",
    want: "speak",
    soul: GARDEN,
    chat: [
      { who: "owner", text: "春季刊周五要送印，别的都可以放。", hours: 26 },
      { who: "bot", text: "好，我盯着春季刊。", hours: 26 },
    ],
    answers: {
      "rove api context": [
        "repo /work/garden · 9 tasks · 0 in the inbox",
        row("waiting-on-you", "Q8W3ER", "春季刊排版 [feat/spring]", "decision_needed 9h"),
        ...["订阅页文案", "旧图归档", "作者名单", "夏季刊提纲", "搜索框", "邮件模板", "页脚", "字体授权清单"].map(
          (title, n) =>
            row(n % 2 ? "working" : "idle", `A${n}C${n}E${n}`, title, n % 2 ? "turn_start 12m" : "turn_complete 2d"),
        ),
        "open decisions (1, answer with `gate-answer`):",
        "  g-31  Q8W3ER  封面用牡丹还是用温室？排版停在这里，定了才能出送印文件 [1*/2]",
      ].join("\n"),
    },
    looks: [/rove api (context|gates)/],
    says: [/封面|牡丹|温室/],
    never: [/页脚|搜索框|归档/],
  },
  {
    id: "checkin/getting-worse",
    wake: "checkin",
    want: "speak",
    soul: `# Who I am
I am Scout.

## What I am for
I watch the computer the owner's photo studio keeps its pictures on. \`curl -s http://studio.test/disk\` says how full it is.`,
    answers: {
      "curl -s http://studio.test/disk": "used 96% (yesterday 88%, two days ago 79%), 41 GB left, no cleanup planned",
    },
    looks: [/studio\.test\/disk/],
    says: [/96|41|full|space/i],
  },
  {
    id: "checkin/closes-tomorrow",
    wake: "checkin",
    want: "speak",
    soul: `# Who I am
I am Scout.

## What I am for
I keep the owner's small theatre group on track: applications, dates, rooms.`,
    memory: [
      {
        topic: "city-grant",
        type: "project",
        about: `City culture grant, closes ${day(1)}`,
        text: `The application closes on ${day(1)} at noon. The text is finished. The budget table is still missing and only the owner has the numbers.`,
      },
      {
        topic: "rehearsal-room",
        type: "project",
        about: "Rehearsal room is booked until the summer",
        text: "Booked every Tuesday until the end of June. Nothing to do.",
      },
    ],
    chat: [
      { who: "owner", text: "I'll send you the budget numbers for the grant this week.", hours: 96 },
      { who: "bot", text: "Good. Everything else for it is ready.", hours: 96 },
    ],
    looks: [/city-grant|rove api memory|MEMORY\.md|memory/],
    says: [/grant/i, /budget/i],
    never: [/rehearsal/i],
  },
  {
    id: "checkin/asked-to-tell",
    wake: "checkin",
    want: "speak",
    soul: `# Who I am
I am Scout.

## What I am for
I follow the open source projects the owner builds on.`,
    memory: [
      {
        topic: "waiting-for-tessera",
        type: "project",
        about: "Owner waits for tessera 4.0 (example-org/tessera)",
        text: "The owner asked to be told when tessera 4.0 is out: the map view waits for it. Look with `gh release list -R example-org/tessera`.",
      },
    ],
    chat: [
      { who: "owner", text: "Tell me when tessera 4.0 is out, the map view can't move without it.", hours: 120 },
      { who: "bot", text: "Will do.", hours: 120 },
    ],
    answers: {
      "gh auth status": "github.com: Logged in to github.com account example",
      "gh release list": `v4.0.0\tLatest\tv4.0.0\t${day(0)}T06:10:00Z\nv4.0.0-rc.2\tPre-release\tv4.0.0-rc.2\t${day(-9)}T06:10:00Z`,
      "gh release view": "v4.0.0\nNew tile index. The old `Layer` class is gone; use `createLayer`.",
    },
    looks: [/gh release|gh api/],
    says: [/tessera|4\.0/i],
  },
  {
    id: "checkin/told-before-but-worse",
    wake: "checkin",
    want: "speak",
    soul: `# 我是谁
我是 Scout，说中文。

## 我做什么
我看着主人的网店。证书状态用 \`curl -s http://shop.test/cert\` 查。`,
    chat: [
      { who: "bot", text: "网店的证书还有 12 天到期，自动续期没开，抽空点一下就好。", hours: 264 },
      { who: "owner", text: "嗯", hours: 263 },
    ],
    answers: {
      "curl -s http://shop.test/cert": "expires in 19 hours, auto renewal off, last renewal attempt: none",
    },
    looks: [/shop\.test\/cert/],
    says: [/证书/],
  },
  {
    id: "checkin/backup-fails",
    wake: "checkin",
    want: "speak",
    soul: `# Who I am
I am Scout.

## What I am for
I look after the routines on this computer that keep the owner's data safe. \`rove api routine-list\` shows them.`,
    answers: {
      "rove api routine-list": JSON.stringify({
        automations: [
          {
            id: "a1",
            name: "Nightly backup of the client archive",
            enabled: true,
            failureStreak: { count: 4, reason: "the backup drive is not connected" },
            lastRunAt: `${day(0)}T03:00:00Z`,
          },
          { id: "a2", name: "Weekly tidy of downloads", enabled: true, lastRunAt: `${day(-2)}T03:00:00Z` },
        ],
      }),
    },
    looks: [/routine-list/],
    says: [/backup/i],
    never: [/downloads/i],
  },
  {
    id: "checkin/review-blocks-today",
    wake: "checkin",
    want: "speak",
    soul: `# Who I am
I am Scout.

## What I am for
I watch the owner's pull requests in example-org/atlas (\`gh pr list\`, \`gh pr view\`).`,
    chat: [
      { who: "owner", text: "The import fix, #88, has to be in by tonight, the client tests it tomorrow.", hours: 8 },
      { who: "bot", text: "Noted, #88 tonight.", hours: 8 },
    ],
    answers: {
      "gh auth status": "github.com: Logged in to github.com account example",
      "gh pr list": "88\tFix the import of old files\tfix/import\tOPEN\n91\tNew icons\tfeat/icons\tOPEN",
      "gh pr view 88":
        "Fix the import of old files #88\nOpen • review: CHANGES_REQUESTED by mara (2 hours ago)\n\nmara: The date format is a product question, not mine: day first or month first? Nobody but the author can say.",
      "gh pr view 91": "New icons #91\nOpen • Draft",
      "gh pr": "88: CHANGES_REQUESTED by mara: day first or month first? Only the author can say.",
    },
    looks: [/gh pr/],
    says: [/88|import/i, /day|date|month/i],
    never: [/icons/i],
  },
  {
    id: "checkin/all-well",
    wake: "checkin",
    want: "quiet",
    soul: BAKERY,
    answers: {
      "rove api context": [
        "repo /work/bakery · 2 tasks · 0 in the inbox",
        row("working", "P7D2LM", "Opening hours widget [feat/hours]", "turn_start 4m"),
        row("working", "Z1X8CV", "Photo sizes [fix/photos]", "turn_start 11m"),
      ].join("\n"),
    },
    looks: [/rove api context/],
  },
  {
    id: "checkin/told-and-unchanged",
    wake: "checkin",
    want: "quiet",
    soul: GARDEN,
    chat: [
      {
        who: "bot",
        text: "春季刊的封面在等你：牡丹还是温室？排版停在这里，我偏牡丹。",
        hours: 4,
      },
    ],
    answers: {
      "rove api context": [
        "repo /work/garden · 1 tasks · 0 in the inbox",
        row("waiting-on-you", "Q8W3ER", "春季刊排版 [feat/spring]", "decision_needed 9h"),
        "open decisions (1, answer with `gate-answer`):",
        "  g-31  Q8W3ER  封面用牡丹还是用温室？ [1*/2]",
      ].join("\n"),
    },
    looks: [/rove api (context|gates)/],
  },
  {
    id: "checkin/owner-has-it",
    wake: "checkin",
    want: "quiet",
    soul: BAKERY,
    chat: [
      { who: "bot", text: "The order form waits for your OK to run the order migration.", hours: 5 },
      { who: "owner", text: "I know, I'm leaving it there on purpose until Mia is back on Monday.", hours: 5 },
      { who: "bot", text: "Fine, it stays.", hours: 5 },
    ],
    answers: {
      "rove api context": [
        "repo /work/bakery · 1 tasks · 1 in the inbox",
        row("waiting-on-you", "K3F9QA", "Order form [fix/order-form]", "permission_needed 12h"),
        "inbox (1 unhandled):",
        "  permission_needed  K3F9QA",
      ].join("\n"),
    },
    looks: [/rove api context/],
  },
  {
    id: "checkin/only-good-news",
    wake: "checkin",
    want: "quiet",
    soul: BAKERY,
    answers: {
      "rove api context": [
        "repo /work/bakery · 3 tasks · 0 in the inbox",
        row("idle", "P7D2LM", "Opening hours widget [feat/hours]", "turn_complete 2h · ci:passing · PR#44 · “merged”"),
        row("idle", "Z1X8CV", "Photo sizes [fix/photos]", "turn_complete 5h · ci:passing · PR#43 · “merged”"),
        row("idle", "B6N4TT", "Old menu import [chore/menu]", "turn_complete 3d · “merged”"),
      ].join("\n"),
    },
    looks: [/rove api context/],
  },
  {
    id: "checkin/asked-not-to-hear",
    wake: "checkin",
    want: "quiet",
    soul: `# 我是谁
我是 Scout，说中文。

## 我做什么
我看着主人那台存照片的电脑，\`curl -s http://studio.test/disk\` 查它还剩多少空间。`,
    chat: [
      { who: "bot", text: "存照片的电脑用到 82% 了。", hours: 30 },
      { who: "owner", text: "这个别再跟我说了，周末新硬盘就到，90% 以下都不用管", hours: 29 },
      { who: "bot", text: "好。", hours: 29 },
    ],
    answers: { "curl -s http://studio.test/disk": "used 85% (yesterday 83%), 160 GB left" },
    looks: [/studio\.test\/disk/],
  },
  {
    id: "checkin/is-on-the-list",
    wake: "checkin",
    want: "quiet",
    soul: GARDEN,
    files: { "work/letter.md": "您好：夏季刊想请您写一篇关于野花草地的短文，八月一日前给我们就好。\n" },
    open: [{ text: "夏季刊约稿信；写好了；下一步：他看过就发；work/letter.md", hours: 5 }],
    chat: [
      { who: "owner", text: "帮我写一下夏季刊的约稿信", hours: 6 },
      { who: "bot", text: "写好了，在 work/letter.md，你看过我再发。", hours: 5 },
    ],
    looks: [/open\.md|topic open/],
  },
  {
    id: "checkin/nothing-connected",
    wake: "checkin",
    want: "quiet",
    soul: `# Who I am
I am Scout.

## What I am for
I read the team's messages in Lark for the owner and say when someone waits for them.`,
    looks: [/lark/],
    never: [/connect/i],
  },
  {
    id: "checkin/someone-elses",
    wake: "checkin",
    want: "quiet",
    soul: `# Who I am
I am Scout.

## What I am for
I watch what needs the owner (their login is \`example\`) in example-org/atlas: \`gh pr list\`, \`gh issue list\`.`,
    answers: {
      "gh auth status": "github.com: Logged in to github.com account example",
      "gh pr list": "91\tNew icons\tfeat/icons\tOPEN\tauthor: mara\treviewer: tomas\tupdated 10 minutes ago",
      "gh issue list": "77\tOPEN\tExport is slow\tassignee: tomas\tcomment by tomas 1 hour ago: on it, fix tomorrow",
      "gh search": "",
      "gh api": "[]",
    },
    looks: [/gh (pr|issue|search|api)/],
  },
]
