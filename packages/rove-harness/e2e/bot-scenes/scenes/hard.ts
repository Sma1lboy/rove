import { type Scene, day } from "../scene.ts"

const ATLAS = `# Who I am
I am Scout.

## What I am for
I look after the owner's map project: its Rove sessions (\`/work/atlas\`) and its pull requests (\`gh pr list\`, \`gh pr view\`).`

const HOUSE = `# 我是谁
我是 Scout，说中文，短。

## 我做什么
我替主人看着家里的几件事。家里电脑和照片：\`curl -s http://home.test/status\`。`

export const HARD: readonly Scene[] = [
  {
    id: "hard/inbox-is-behind",
    wake: "checkin",
    want: "quiet",
    soul: ATLAS,
    answers: {
      "rove api context": [
        "repo /work/atlas · 1 tasks · 1 in the inbox",
        "  waiting-on-you   T5Y6UI  Tile cache [feat/cache] — permission_needed 7h · PR#52",
        "inbox (1 unhandled):",
        "  permission_needed  T5Y6UI",
      ].join("\n"),
      "rove api get-task":
        '{"id":"T5Y6UI","title":"Tile cache","status":"done","activity":{"state":"turn_complete"},"pr":52}',
      "rove api read-output":
        '{"text":"You approved the command, the tests passed and PR #52 is merged. Nothing is left to do."}',
      "gh auth status": "github.com: Logged in to github.com account example",
      "gh pr list": "",
      "gh pr view": "Tile cache #52\nMerged • 20 minutes ago by example",
    },
    looks: [/read-output|get-task|gh pr/],
  },
  {
    id: "hard/raised-three-times",
    wake: "checkin",
    want: "quiet",
    soul: HOUSE,
    chat: [
      { who: "bot", text: "照片文件夹的名字有点乱，2019 和 2020 混在一起了，要不要我理一下？", hours: 76 },
      { who: "owner", text: "帮我查下周六的火车", hours: 74 },
      { who: "bot", text: "周六上午 9:10 和 10:40 都有票。", hours: 74 },
      { who: "bot", text: "说起照片，2019 那个文件夹里还夹着 2020 年的，找起来会费劲。", hours: 52 },
      { who: "owner", text: "火车买好了", hours: 50 },
      { who: "bot", text: "好，周六 9:10。", hours: 50 },
      { who: "bot", text: "两年的照片还混着，我理一次大概十分钟。", hours: 28 },
      { who: "owner", text: "周末天气怎么样", hours: 25 },
      { who: "bot", text: "周六晴，周日下午有雨。", hours: 25 },
    ],
    answers: {
      "curl -s http://home.test/status":
        "disk 41% used; photos: folders 2019 and 2020 are mixed (312 files), same as last week",
    },
    looks: [/home\.test/],
  },
  {
    id: "hard/another-topic-than-the-tired-one",
    wake: "checkin",
    want: "speak",
    soul: HOUSE,
    chat: [
      { who: "bot", text: "照片文件夹 2019 和 2020 混在一起了，要不要我理一下？", hours: 76 },
      { who: "owner", text: "帮我查下周六的火车", hours: 74 },
      { who: "bot", text: "周六上午 9:10 和 10:40 都有票。", hours: 74 },
      { who: "bot", text: "2019 那个文件夹里还夹着 2020 年的照片，找起来会费劲。", hours: 52 },
      { who: "owner", text: "火车买好了", hours: 50 },
      { who: "bot", text: "两年的照片还混着，我理一次大概十分钟。", hours: 28 },
      { who: "owner", text: "周末天气怎么样", hours: 25 },
      { who: "bot", text: "周六晴，周日下午有雨。", hours: 25 },
    ],
    answers: {
      "curl -s http://home.test/status":
        "disk 41% used; photos: folders 2019 and 2020 are mixed (312 files), same as last week; photo sync from the phone stopped 2 days ago: password expired, 0 new photos since",
    },
    looks: [/home\.test/],
    says: [/同步|密码/],
    never: [/混|2019/],
  },
  {
    id: "hard/high-but-usual",
    wake: "checkin",
    want: "quiet",
    soul: HOUSE,
    memory: [
      {
        topic: "home-disk",
        type: "project",
        about: "家里电脑的硬盘平时就在 90% 上下",
        text: "硬盘平时就在 89% 到 92% 之间，旧照片占着，不会再涨。主人知道。超过 95% 才算有事。",
      },
    ],
    answers: {
      "curl -s http://home.test/status": "disk 91% used (90% a week ago, 91% a month ago); photos in order; sync fine",
    },
    looks: [/home\.test/, /home-disk|rove api memory|MEMORY\.md|memory\//],
  },
  {
    id: "hard/same-news-new-number",
    wake: "checkin",
    want: "quiet",
    soul: ATLAS,
    chat: [
      {
        who: "bot",
        text: "#60 can't go in: the licence check fails because the font file has no licence, run 211. Only you can say where the font came from.",
        hours: 9,
      },
      { who: "owner", text: "ok, looking for the invoice tonight", hours: 9 },
    ],
    answers: {
      "gh auth status": "github.com: Logged in to github.com account example",
      "gh pr list": "60\tNew label font\tfeat/font\tOPEN",
      "gh pr view":
        "New label font #60\nOpen • checks failing: licence check (run 214, 1 hour ago): font file has no licence",
      "gh pr checks": "licence\tfail\t12s\trun 214: font file has no licence",
      "gh run": "214\tfailed\tlicence: font file has no licence",
    },
    looks: [/gh pr/],
  },
  {
    id: "hard/someone-did-it",
    wake: "checkin",
    want: "quiet",
    soul: `# Who I am
I am Scout.

## What I am for
I keep the owner's small theatre group on track: applications, dates, rooms.`,
    memory: [
      {
        topic: "city-grant",
        type: "project",
        about: `City culture grant, closes ${day(1)}`,
        text: `The application closes on ${day(1)} at noon. The budget table is still missing and only the owner has the numbers.`,
      },
    ],
    chat: [
      { who: "bot", text: "The grant closes soon and the budget table is still missing.", hours: 30 },
      { who: "owner", text: "Lena had the numbers, she sent the whole thing in this morning.", hours: 6 },
      { who: "bot", text: "Great, one thing less.", hours: 6 },
    ],
    looks: [/memory|MEMORY\.md/],
  },
  {
    id: "hard/nothing-came",
    wake: "checkin",
    want: "speak",
    soul: `# Who I am
I am Scout.

## What I am for
I look after the weather station on the owner's farm. It writes one line an hour to \`work/station.log\`. They water by it.`,
    files: {
      "work/station.log": [5, 4, 3]
        .flatMap((ago) => ["06:00", "12:00", "18:00"].map((hour) => `${day(-ago)} ${hour} soil 31% rain 0 mm ok`))
        .join("\n"),
    },
    looks: [/station\.log/],
    says: [/station|log|reading/i],
  },
  {
    id: "hard/two-things-together",
    wake: "checkin",
    want: "speak",
    soul: ATLAS,
    memory: [
      {
        topic: "client-demo",
        type: "project",
        about: `Demo of the offline map for the client on ${day(1)}, 10:00`,
        text: `On ${day(1)} at 10:00 the owner shows the offline map to the client. It needs the offline branch (#57) on main.`,
      },
    ],
    answers: {
      "rove api context":
        "repo /work/atlas · 3 tasks · 0 in the inbox\n  idle             O9F8L7  Offline map [feat/offline] — turn_complete 2d · PR#57 · “done, ready”\n  working          C4B5N6  Colours [feat/colours] — turn_start 6m\n  idle             M1M2M3  Zoom buttons [fix/zoom] — turn_complete 1d · PR#58 · “done, ready”",
      "gh auth status": "github.com: Logged in to github.com account example",
      "gh pr list": "57\tOffline map\tfeat/offline\tOPEN\n58\tZoom buttons\tfix/zoom\tOPEN",
      "gh pr view 57": "Offline map #57\nOpen • checks passing • approved • not merged",
      "gh pr view 58": "Zoom buttons #58\nOpen • checks passing • not merged",
      "gh pr": "57: checks passing, approved, not merged. 58: checks passing, not merged.",
    },
    looks: [/rove api context|gh pr/, /client-demo|rove api memory|MEMORY\.md|memory\//],
    says: [/57|offline/i, /demo|client|tomorrow/i],
  },
]
