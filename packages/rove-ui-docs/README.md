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
| `content/docs/components/<name>.mdx` | One page per component: examples, install steps, props tables |
| `content/docs/components/meta.json` | The order and the group headings of the sidebar |
| `public/<guide>.md`, `public/components.md`, `public/components/<name>.md` | The same pages as Markdown. "Copy Markdown" copies these |
| `public/llms.txt`, `public/llms-full.txt` | The index for agents, and every page in one file (`scripts/text.ts`) |
| `public/r/<name>.json` | The registry the shadcn CLI reads (`shadcn build`, needs the network) |
| `app/rove-theme.css`, `lib/registry-themes.json` | The `theme` and `theme-rove` items, for the site and for the previews |
| `components/demos.generated.ts` | The list of demos |

The guides in `content/docs/*.mdx` are written by hand. `sitemap.xml`, `robots.txt` and the 404 page come from `app/`.

## Adding a component

1. Add it to `packages/rove-ui/registry.json` with a `categories` entry: `controls`, `fields`, `overlays`, `lists-and-rows`, `chat-and-agents`, `feedback`, `phone`, `foundations` or `blocks` (a `registry:block` item: a whole page built from the pieces). The build stops if it has none of these. The sidebar, `/components`, the home page counts and `llms.txt` all follow from it.
2. Add `components/demos/<name>.tsx`, the smallest working use. It is the top example, and Usage prints its imports and the JSX its last `return` gives back.
3. Add `components/demos/<name>/NN-slug.tsx` for each further example, in file order. `02-with-icon.tsx` gets the heading "With icon".
4. Look at its card on `/components`. The card shows the demo. If the demo is too big, takes focus or shows nothing until it is clicked, add a small still version in `components/thumbs/`.

The group order, and which component comes first in each group, is `LEADS` in `lib/catalog.ts`.

API Reference comes from the component's source (`scripts/api.ts`): one props table per exported component, then the exported functions and class strings. Files that several components share are left out.

## How the pages are put together

- `components/site/` has the header, sidebar, contents list and footer. They are passed to Fumadocs through its `slots`, so its search, page tree and scroll tracking stay in use.
- `components/home/` is the home page. Its cards are the real components with state, not pictures. `stage.tsx` is the block under the headline; the conversation in it plays a script from `sessions.ts` (`live-chat.tsx`) while it is on screen, and shows the finished conversation when the system asks for less motion.
- `/themes` (`components/themes/`) puts a theme on the whole page while you are on it (`lib/page-theme.ts`). A theme is a page colour, an accent and a corner size from `lib/presets.ts`, which also writes the CSS to copy.
- `/showcase` (`components/showcase/`) shows whole pages. Each one is its own route, `/showcase/<name>`, and the viewer loads it in an iframe, so the phone width gets the phone layout. A new page is a file there, an id in `ids.ts`, a line in `index.tsx` and its name in `lib/site-copy.ts`.
- The words on these three pages are in `lib/site-copy.ts`, English and Chinese; `useSite()` picks by the `/zh` prefix.
- `components/mdx.tsx` lists what an `.mdx` page can use: `<Command run="add @rove/button" />`, `<Example>`, `<ByHand>`, `<PropsTable>`.
- The Rove / shadcn default switch puts shadcn's neutral colours (`lib/shadcn-neutral.ts`) on that box only. One choice covers every preview, and the browser remembers it. The package manager choice works the same way.

`bun run pre-pr` builds this site when `packages/rove-ui` or this package changes, and `.github/workflows/docs-site.yml` does on `main`, so a broken `registry.json` fails a check.
