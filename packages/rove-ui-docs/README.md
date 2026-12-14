# Rove UI site

The site for `ui.rove.run`: Fumadocs on Next.js, built as a static export into `out/`. It is not deployed yet.

```bash
bun run dev     # http://localhost:3000
bun run build   # writes out/
```

Both run `scripts/gen.ts` first. It reads `packages/rove-ui/registry.json` and writes three things, none of them committed:

- `content/docs/components/<name>.mdx`, one page per component, with its examples, install steps and props tables.
- `components/demos.generated.ts` and `lib/registry-themes.json`, what the previews read.
- `app/rove-theme.css`, the `theme` and `theme-rove` items as a stylesheet, so the site wears the colours it documents.
- `public/r/`, the registry the shadcn CLI reads (`shadcn build`, needs the network). It ends up at `ui.rove.run/r/<name>.json`.

`index.mdx`, `installation.mdx` and `theming.mdx` are written by hand. A new component gets its page by being in `registry.json`.

## Live previews

Every component page has the sections of a shadcn component page, all written by `gen.ts`: the top example, Installation (the CLI command, or the source to copy by hand), Usage, Examples and API Reference.

- `components/demos/<name>.tsx` is the top example and must be the smallest working use. Usage prints its imports, rewritten to where the CLI installs them, and the JSX its last `return` gives back.
- `components/demos/<name>/NN-slug.tsx` is one example each, in file order. `02-with-icon.tsx` becomes the heading "With icon". Add an example by adding the file.
- API Reference comes from the component's source (`scripts/api.ts`): one props table per exported component, then the exported functions and class strings. Files that several components share are left out.

The switch above a demo sets shadcn's default neutral colours (`lib/shadcn-neutral.ts`) on that box only. The theme builder page uses the same demos and the same mechanism.

`bun run pre-pr` builds this site when `packages/rove-ui` or this package changes, and `.github/workflows/docs-site.yml` does on `main`, so a broken `registry.json` fails a check.
