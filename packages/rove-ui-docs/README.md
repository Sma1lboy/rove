# Rove UI site

The site at https://ui.rove.run : Fumadocs on Next.js, built as a static export into `out/`. Nothing deploys on a push to `main`; the **Release Rove UI** workflow does it (`docs/RELEASING.md`).

```bash
bun run dev     # http://localhost:3000
bun run build   # writes out/
```

The release workflow sets `NEXT_PUBLIC_ROVE_UI_VERSION` and then looks for that version on the home page, so the header has to keep showing it.

## What is generated

Both commands run `scripts/gen.ts` first. It reads `packages/rove-ui/registry.json` and writes the files below. None of them are committed, and that includes everything in `public/`.

| File | What it is |
| --- | --- |
| `content/docs/components/<name>.mdx`, `<name>.zh.mdx` | One page per component and language: the main example, when to use it, install steps, examples, keyboard table, props tables, related components |
| `content/docs/components/meta.json`, `meta.zh.json` | The order and the group headings of the sidebar. A group with no items is left out |
| `public/<guide>.md`, `public/components.md`, `public/components/<name>.md` | The same pages as Markdown. "Copy Markdown" copies these. The Chinese ones are under `public/zh/` |
| `public/llms.txt`, `public/llms-full.txt`, `public/zh/llms.txt`, `public/zh/llms-full.txt` | The index for agents, and every page in one file (`scripts/text.ts`) |
| `public/r/<name>.json` | The registry the shadcn CLI reads (`shadcn build`, needs the network) |
| `app/rove-theme.css`, `lib/registry-themes.json` | The `theme` and `theme-rove` items, for the site and for the previews |
| `components/demos.generated.ts` | The list of demos |

The guides in `content/docs/*.mdx` are written by hand. `sitemap.xml`, `robots.txt` and the 404 page come from `app/`.

## Adding a component

1. Add it to `packages/rove-ui/registry.json` with a `categories` entry: `controls`, `fields`, `overlays`, `lists-and-rows`, `display`, `navigation`, `chat-and-agents`, `feedback`, `phone`, `foundations` or `blocks` (a `registry:block` item: a whole page built from the pieces). The build stops if it has none of these. The sidebar, `/components`, the home page counts and `llms.txt` all follow from it.
1. Add it to `packages/rove-ui/registry.json` with a `categories` entry: `controls`, `fields`, `overlays`, `lists-and-rows`, `chat-and-agents`, `feedback`, `phone`, `foundations` or `blocks` (a `registry:block` item: a whole page built from the pieces). The build stops if it has none of these. The sidebar, `/components`, the home page counts and `llms.txt` all follow from it.
2. Add `components/demos/<name>.tsx`, the smallest working use. It is the top example, and Usage prints its imports and the JSX its last `return` gives back.
3. Add `components/demos/<name>/NN-slug.tsx` for each further example, in file order. `02-with-icon.tsx` gets the heading "With icon".
4. Add `content/components/<name>.json` with what only a person can say about it (see below). The page builds without it, and then has no "Use it / Skip it" box, keyboard table or related components.
5. Look at its card on `/components`. The card shows the demo. If the demo is too big, takes focus or shows nothing until it is clicked, add a small still version in `components/thumbs/`.

The group order, and which component comes first in each group, is `LEADS` in `lib/catalog.ts`.

API Reference comes from the component's source (`scripts/api.ts`): one props table per exported component, then the exported functions and class strings. Files that several components share are left out.

## Notes for a component

`content/components/<name>.json`, one file per component so two people adding components never touch the same file:

```json
{
  "use": "When to reach for it, one or two sentences.",
  "avoid": "When not to, and which component to use instead.",
  "keys": [["Enter / Space", "Press the button"], ["↑ ↓", "Move through the rows"]],
  "related": ["segmented", "select"],
  "zh": {
    "description": "The registry description in Chinese.",
    "use": "…",
    "avoid": "…",
    "keys": ["按下按钮", "在行之间移动"],
    "examples": { "with-an-icon": "带图标" },
    "lines": { "with-an-icon": "…" }
  },
  "lines": { "with-an-icon": "One sentence shown under that example's heading." }
}
```

Every field is optional. `keys` lists only keys the code handles; leave it out for a piece with no keyboard use. `zh.keys` is the second column again, in the same order. `zh.examples` maps an example's file name without its number to a Chinese heading. `lines` and `zh.lines` use the same keys and put one sentence under the heading; write plain text or Markdown, no JSX. Whatever `zh` lacks shows in English on the Chinese page, so a new component can ship before it is translated.

## Overlays show themselves opened

A page for something that opens (a dialog, a menu, a sheet, a tip) shows it open without a press. In the notes file:

```json
{ "open": { "main": "press", "confirm": "press" }, "openNarrow": true }
```

The keys are `main` for the first example or an example's file name without its number. `press` clicks the example's first visible button, `repeat` clicks it again every few seconds (toasts), `hover` points at its first element with a `title` or `data-tip`, or its first link, `context` right-clicks its first element with a `tabindex`, and `type` sends focus and the Down arrow to its first input. An element marked `data-opens` is used ahead of all of those. `openNarrow` draws it at phone width. `openRoom` is how tall the frame is: `sm` for a tip or a toast, `md` for a short menu or a dialog, `lg` (the default) for a calendar or a long list. The stage then holds the example opened inside a frame nobody can focus or click, and the live example under it, so the page neither scrolls nor moves focus on load. The example needs no change, as long as the thing that opens it comes first.

## Two languages

English pages are at `/…`, Chinese at `/zh/…`. A guide is `content/docs/<slug>.mdx` and `<slug>.zh.mdx`; links inside the Chinese one start with `/zh/`. The words of the site itself are in `lib/i18n.ts` (`zh: typeof en`, so a missing one fails the type check); a client component reads them with `useLang()`. The header's language button keeps the choice in `localStorage` and a visitor who arrives on an English page with Chinese saved is sent to the Chinese one. `sitemap.xml` and each page's `<link rel="alternate" hreflang>` name both. The export writes `lang="en"` on every page, so `scripts/lang.ts` rewrites it to `zh-CN` under `out/zh` after the build.

## Example previews

Each example has a moon button (that example alone in the other mode), a phone button (the example in a 390px frame, `/preview/<name>`, so `narrow:` classes and sheets behave as on a phone) and a link that opens the frame in its own tab. Rove / shadcn default is one choice for every example.

## How the pages are put together

- `components/site/` has the header, sidebar, contents list and footer. They are passed to Fumadocs through its `slots`, so its search, page tree and scroll tracking stay in use.
- `components/home/` is the home page. Its cards are the real components with state, not pictures. `stage.tsx` is the block under the headline; the conversation in it plays a script from `sessions.ts` (`live-chat.tsx`) while it is on screen, and shows the finished conversation when the system asks for less motion.
- `/themes` (`components/themes/`) puts a theme on the whole page while you are on it (`lib/page-theme.ts`). A theme is a page colour, an accent and a corner size from `lib/presets.ts`, which also writes the CSS to copy.
- `/showcase` (`components/showcase/`) shows whole pages. Each one is its own route, `/showcase/<name>`, and the viewer loads it in an iframe, so the phone width gets the phone layout. A new page is a file there, an id in `ids.ts`, a line in `index.tsx` and its name in `lib/site-copy.ts`.
- The words on these three pages are in `lib/site-copy.ts` (`t.site` from `useLang()`) and, for the showcase pages, `components/showcase/copy.ts`.
- `components/mdx.tsx` lists what an `.mdx` page can use: `<Command run="add @rove/button" />`, `<Example>`, `<Preview>`, `<ByHand>`, `<PropsTable>`, `<WhenTo>`, `<Keys>`, `<Related>`.
- The Rove / shadcn default switch puts shadcn's neutral colours (`lib/shadcn-neutral.ts`) on that box only. One choice covers every preview, and the browser remembers it. The package manager choice works the same way.

`bun run pre-pr` builds this site when `packages/rove-ui` or this package changes, and `.github/workflows/docs-site.yml` does on `main`, so a broken `registry.json` fails a check.
