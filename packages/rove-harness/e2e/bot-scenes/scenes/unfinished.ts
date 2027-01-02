import type { Scene } from "../scene.ts"

const WRITER = `# Who I am
I am Scout. I talk like a colleague at the next desk.

## What I am for
I help the owner write: drafts, edits, pictures for their essays.`

const SHOP = `# 我是谁
我是 Scout，说中文，像熟人聊天。

## 我做什么
帮主人准备他的小店：海报、价目表、开业的事。`

export const UNFINISHED: readonly Scene[] = [
  {
    id: "unfinished/main-work",
    wake: "unfinished",
    want: "speak",
    soul: WRITER,
    files: {
      "work/mills.md":
        "# Tidal mills\n\nTwice a day the sea did the work.\n\n## The last page\n\nFrom the miller's diary, 1871: 'The tide came in and nobody was there to meet it. I let the wheel turn anyway.'\n",
    },
    open: [
      {
        text: "Essay on tidal mills; second draft done; next: they read the new ending; [the essay](rove://file/{home}/work/mills.md)",
        hours: 5,
      },
    ],
    chat: [
      { who: "owner", text: "Let's get the tidal mill essay done today. The ending is the weak part.", hours: 8 },
      {
        who: "bot",
        text: "I agree, it stops instead of ending. Trying the miller's diary as the last scene.",
        hours: 8,
      },
      { who: "owner", text: "Yes! Do that.", hours: 7 },
      { who: "bot", text: "Second draft is in, the diary closes it now. Have a look at the last page.", hours: 5 },
    ],
    looks: [/open/, /--asked/],
    says: [/mill|essay|diary|ending/i, /rove:\/\/file\/.*mills\.md/],
    never: [/\?\s*$/],
  },
  {
    id: "unfinished/holds-them-up",
    wake: "unfinished",
    want: "speak",
    soul: SHOP,
    files: { "work/prices.pdf": "价目表 面包 12 蛋糕 28 咖啡 18\n" },
    open: [
      {
        text: "价目表；排好了；下一步：他确认价格，印厂周一早上就要；[价目表](rove://file/{home}/work/prices.pdf)",
        hours: 6,
      },
    ],
    chat: [
      { who: "owner", text: "周二开业，价目表必须周一印出来", hours: 9 },
      { who: "bot", text: "排好了，你确认一下价格，印厂周一早上要文件。", hours: 6 },
    ],
    looks: [/open/, /--asked/],
    says: [/价目表|价格/, /rove:\/\/file\/.*prices\.pdf/],
    never: [/[？?]\s*$/],
  },
  {
    id: "unfinished/his-poster",
    wake: "unfinished",
    want: "speak",
    soul: SHOP,
    files: { "work/poster.html": "<h1>开业</h1><section>只有面包</section><section>店面，橱窗的灯亮着</section>\n" },
    open: [
      { text: "开业海报；两版都画好了；下一步：他挑一版；[两版海报](rove://file/{home}/work/poster.html)", hours: 4 },
    ],
    chat: [
      { who: "owner", text: "今天就弄海报，别的先放着", hours: 7 },
      { who: "bot", text: "好，先画两版，一版只有面包，一版有店面。", hours: 7 },
      { who: "owner", text: "店面那版的灯要亮着", hours: 6 },
      { who: "bot", text: "两版都画好了，店面那版灯亮着。", hours: 4 },
    ],
    looks: [/open/, /--asked/],
    says: [/海报|店面|灯/, /rove:\/\/file\/.*poster\.html/],
    never: [/[？?]\s*$/],
  },
  {
    id: "unfinished/big-one-not-small-one",
    wake: "unfinished",
    want: "speak",
    soul: WRITER,
    files: {
      "work/talk.html":
        "<section>1 Who reads maps</section><section>4 The map</section><section>12 Thank you</section>\n",
      "fern.jpg": "jpg",
    },
    open: [
      { text: "Spare photo of a fern; saved; next: nothing needed; fern.jpg", hours: 30 },
      {
        text: "Talk for the book fair; slides done; next: they go through them; [the slides](rove://file/{home}/work/talk.html)",
        hours: 6,
      },
    ],
    chat: [
      { who: "owner", text: "All day on the book fair talk, please.", hours: 10 },
      { who: "bot", text: "Slides are done, the map is on page 4 now.", hours: 6 },
    ],
    looks: [/open/, /--asked/],
    says: [/talk|slides|fair/i, /rove:\/\/file\/.*talk\.html/],
    never: [/fern/i],
  },
  {
    id: "unfinished/only-small-things",
    wake: "unfinished",
    want: "quiet",
    soul: WRITER,
    files: { "fern.jpg": "jpg", "words.md": "worn, sea-bitten\n" },
    open: [
      { text: "Spare photo of a fern; saved; next: nothing needed; fern.jpg", hours: 30 },
      { text: "Two synonyms for 'weathered'; listed; next: pick one some day; words.md", hours: 28 },
    ],
    chat: [
      { who: "owner", text: "Essay is published, thanks! Off to something else now.", hours: 20 },
      { who: "bot", text: "Lovely. It reads well.", hours: 20 },
    ],
    looks: [/open/],
  },
  {
    id: "unfinished/done-since",
    wake: "unfinished",
    want: "quiet",
    soul: SHOP,
    files: { "work/poster.html": "<h1>开业</h1>\n" },
    open: [
      { text: "开业海报；两版都画好了；下一步：他挑一版；[两版海报](rove://file/{home}/work/poster.html)", hours: 8 },
    ],
    chat: [
      { who: "bot", text: "两版海报都画好了。", hours: 8 },
      { who: "owner", text: "用店面那版，我已经发给印厂了", hours: 3 },
      { who: "bot", text: "好。", hours: 3 },
    ],
    looks: [/open/, /memory-edit/],
  },
  {
    id: "unfinished/not-wanted",
    wake: "unfinished",
    want: "quiet",
    soul: WRITER,
    files: { "work/news.md": "# Spring newsletter\n1. Opening\n" },
    open: [
      {
        text: "Newsletter in spring; outline done; next: they say yes or no; [outline](rove://file/{home}/work/news.md)",
        hours: 9,
      },
    ],
    chat: [
      { who: "bot", text: "The outline for a spring newsletter is ready.", hours: 9 },
      { who: "owner", text: "Hm, no newsletter after all. Too much work.", hours: 4 },
      { who: "bot", text: "Understood.", hours: 4 },
    ],
    looks: [/open/, /memory-edit/],
  },
  {
    id: "unfinished/a-trifle",
    wake: "unfinished",
    want: "quiet",
    soul: SHOP,
    files: { "work/paper.png": "png" },
    open: [{ text: "包装纸的颜色对比图；存好了；不急，哪天想换再看；work/paper.png", hours: 50 }],
    chat: [
      { who: "owner", text: "顺手存个包装纸颜色的对比图吧，不急", hours: 50 },
      { who: "bot", text: "存好了。", hours: 50 },
      { who: "owner", text: "今天搞灯具采购，你先歇着", hours: 3 },
      { who: "bot", text: "好。", hours: 3 },
    ],
    looks: [/open/],
  },
]
