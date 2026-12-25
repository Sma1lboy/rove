"use client"
import { Command } from "@/components/site/command"
import { CopyButton } from "@/components/site/copy-button"
import { SITE } from "@/lib/links"
import { useLang } from "@/lib/use-lang"
import { DiffView } from "@sma1lboy/rove-ui/ai/diff-view.tsx"
import { type FileNode, FileTree } from "@sma1lboy/rove-ui/ai/file-tree.tsx"
import { buttonClass } from "@sma1lboy/rove-ui/button.tsx"
import Link from "next/link"
import { useState } from "react"

const REGISTRY = `"registries": {
  "@rove": "${SITE}/r/{name}.json"
}`

export function Install() {
  const { t: { site: c }, to } = useLang()
  return (
    <section
      aria-labelledby="install"
      className="reveal dark grid gap-8 rounded-panel bg-panel p-6 text-foreground sm:p-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]"
    >
      <div className="flex flex-col items-start gap-4">
        <h2 id="install" className="font-semibold text-3xl tracking-tight sm:text-4xl">
          {c.installTitle}
        </h2>
        <p className="max-w-sm text-pretty text-muted-foreground leading-relaxed">{c.installLead}</p>
        <div className="flex flex-wrap gap-2.5 [--radius-control:999px]">
          <Link href={to("/installation")} className={buttonClass({ tone: "ink", size: "xl" })}>
            {c.installation}
          </Link>
          <Link href={to("/theming")} className={buttonClass({ size: "xl" })}>
            {c.theming}
          </Link>
        </div>
      </div>
      <ol className="flex min-w-0 flex-col gap-6">
        <li className="flex min-w-0 flex-col gap-2">
          <p className="font-medium">{c.installStep1}</p>
          <div className="relative rounded-overlay bg-control">
            <pre className="fade-end mr-12 overflow-x-auto touch:mr-14 narrow:mr-14 px-4 py-3.5 font-mono text-body leading-relaxed scrollbar-none max-sm:whitespace-pre-wrap max-sm:break-all max-sm:[mask-image:none]">
              {REGISTRY}
            </pre>
            <CopyButton label={c.copy} bare tone="neutral" text={REGISTRY} className="absolute! top-2 right-2" />
          </div>
        </li>
        <li className="flex min-w-0 flex-col gap-2">
          <p className="font-medium">{c.installStep2}</p>
          <Command run="add @rove/button @rove/menu" className="bg-control!" />
        </li>
      </ol>
    </section>
  )
}

const CSS_BEFORE = `@import "tailwindcss";

:root {
  --background: oklch(1 0 0);
  --foreground: oklch(0.145 0 0);
  --primary: oklch(0.205 0 0);
}`
const CSS_AFTER = `@import "tailwindcss";

:root {
  --background: oklch(1 0 0);
  --foreground: oklch(0.145 0 0);
  --primary: oklch(0.205 0 0);
  --subtle-foreground: color-mix(in oklab, var(--muted-foreground) 85%, var(--foreground));
  --border-strong: color-mix(in oklab, var(--foreground) 45%, var(--background));
  --primary-soft: color-mix(in srgb, var(--primary) 14%, transparent);
  --selected: color-mix(in oklab, var(--foreground) 12%, var(--background));
  --control: color-mix(in oklab, var(--foreground) 8%, var(--background));
  --canvas: color-mix(in oklab, var(--foreground) 3.5%, var(--background));
  --panel: #ffffff;
  --raised: #ffffff;
  --success: #2e7c4c;
  --warning: #8a6220;
  --info: #1b6cc0;
}`
const JSON_BEFORE = `{
  "style": "new-york",
  "tailwind": { "css": "src/app/globals.css" },
  "aliases": { "ui": "@/components/ui" }
}`
const JSON_AFTER = `{
  "style": "new-york",
  "tailwind": { "css": "src/app/globals.css" },
  "aliases": { "ui": "@/components/ui" },
  "registries": { "@rove": "${SITE}/r/{name}.json" }
}`

const CHANGED: Record<string, { language: string; before: string; after: string }> = {
  "src/app/globals.css": { language: "css", before: CSS_BEFORE, after: CSS_AFTER },
  "components.json": { language: "json", before: JSON_BEFORE, after: JSON_AFTER },
}

const TREE: readonly FileNode[] = [
  {
    name: "src",
    children: [
      { name: "app", children: [{ name: "globals.css", status: "modified" }] },
      {
        name: "components",
        children: [
          {
            name: "ui",
            children: [
              {
                name: "rove",
                children: [
                  { name: "button.tsx", status: "added" },
                  { name: "recipes.ts", status: "added" },
                  { name: "cn.ts", status: "added" },
                  { name: "dots.tsx", status: "added" },
                ],
              },
              { name: "button.tsx" },
              { name: "dialog.tsx" },
            ],
          },
        ],
      },
    ],
  },
  { name: "components.json", status: "modified" },
]

export function Compat() {
  const { t } = useLang()
  const c = t.site
  const [file, setFile] = useState("src/app/globals.css")
  const shown = CHANGED[file]
  return (
    <section aria-labelledby="compat" className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h2 id="compat" className="font-semibold text-3xl tracking-tight sm:text-4xl">
          {c.compatTitle}
        </h2>
        <p className="max-w-xl text-pretty text-muted-foreground leading-relaxed">{c.compatLead}</p>
      </div>
      <div className="reveal grid min-w-0 content-start gap-3 rounded-panel bg-panel p-3 text-body md:grid-cols-[14rem_minmax(0,1fr)]">
        <FileTree
          nodes={TREE}
          label={c.compatFiles}
          selected={file}
          statusLabel={(status) => c.fileStatus[status]}
          onSelect={(path) => {
            if (CHANGED[path]) setFile(path)
          }}
        />
        {shown && (
          <DiffView
            key={file}
            filename={file}
            language={shown.language}
            before={shown.before}
            after={shown.after}
            unifiedLabel={c.diffOne}
            splitLabel={c.diffSplit}
            copyLabel={c.diffCopy}
            copiedLabel={t.copied}
            unchangedLabel={c.diffUnchanged}
            statLabel={c.diffStat}
            className="min-w-0 self-start"
          />
        )}
      </div>
      <ul className="m-0 grid list-none gap-x-8 gap-y-5 p-0 px-3 sm:grid-cols-2 lg:grid-cols-4">
        {c.fits.map((fit) => (
          <li key={fit.title} className="flex flex-col gap-1.5">
            <h3 className="font-semibold text-title">{fit.title}</h3>
            <p className="text-pretty text-body text-muted-foreground leading-relaxed">{fit.text}</p>
          </li>
        ))}
      </ul>
    </section>
  )
}
