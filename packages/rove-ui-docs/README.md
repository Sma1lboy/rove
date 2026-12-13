# Rove UI site

The site for `ui.rove.run`: Fumadocs on Next.js, built as a static export into `out/`. It is not deployed yet.

```bash
bun run dev     # http://localhost:3000
bun run build   # writes out/
```

Both run `scripts/gen.ts` first. It reads `packages/rove-ui/registry.json` and writes three things, none of them committed:

- `content/docs/components/<name>.mdx`, one page per component, with its description, install command and file list.
- `components/demos.generated.ts` and `lib/registry-themes.json`, what the previews read.
- `app/rove-theme.css`, the `theme` and `theme-rove` items as a stylesheet, so the site wears the colours it documents.
- `public/r/`, the registry the shadcn CLI reads (`shadcn build`, needs the network). It ends up at `ui.rove.run/r/<name>.json`.

`index.mdx`, `installation.mdx` and `theming.mdx` are written by hand. A new component gets its page by being in `registry.json`.

## Live previews

`components/demos/<name>.tsx` is one small demo per component, importing it from `@sma1lboy/rove-ui`. `gen.ts` lists the ones that exist in `components/demos.generated.ts` and prints each file on its page under Usage, with the imports rewritten to where the CLI installs them. Add a demo by adding the file.

The switch above a demo sets shadcn's default neutral colours (`lib/shadcn-neutral.ts`) on that box only. The theme builder page uses the same demos and the same mechanism.

`bun run pre-pr` builds this site when `packages/rove-ui` or this package changes, and `.github/workflows/docs-site.yml` does on `main`, so a broken `registry.json` fails a check.
