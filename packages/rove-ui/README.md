# Rove UI

Your first ADE UI components. The component source Rove's web client uses, kept in a form other projects can install with the shadcn CLI:

```bash
npx shadcn@latest add @rove/button
```

Rove imports these files directly (`@sma1lboy/rove-ui/button.tsx`), so there is one copy. `registry.json` lists what gets published; `bun run registry` turns it into the JSON files a registry serves.

Today `Button` and `AgentStatus` live here. The rest of `packages/rove-web/src/ui` moves over in later steps.

## Rules for a file in `src/`

- Import a sibling as `./name`, with no `.ts` suffix. The shadcn CLI copies relative imports as they are, and not every project allows the suffix.
- Every file of an item is `registry:ui` with `target: "@ui/rove/<file>"`, so the files land in one folder and the relative imports still resolve. The `rove/` folder keeps them apart from a project's own `button.tsx`.
- Import nothing from `packages/rove-web`.
- Name colours the way shadcn does (`bg-background`, `text-foreground`, `border-border`, `bg-primary`…). To read a variable directly use those names too (`var(--foreground)`), never `var(--accent)` or `var(--muted)`: in Rove a theme sets those two with a different meaning.

## Checking an install

`bun run try-install` builds the registry, serves it on localhost, installs every item into a new Vite + React + Tailwind v4 project, then type-checks and builds that project. It needs the network and takes about a minute, so `pre-pr` does not run it.

The `theme` item holds only the variables `Button` reads, copied by hand from `packages/rove-web/src/tailwind.css`, dark values only. Splitting that stylesheet so both sides read one file is the next step.
