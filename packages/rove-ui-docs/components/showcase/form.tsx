"use client"
import { SHOWCASE_COPY } from "@/components/showcase/copy"
import { useLang } from "@/lib/use-lang"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { CheckRow } from "@sma1lboy/rove-ui/check-row.tsx"
import { Dots } from "@sma1lboy/rove-ui/dots.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { NumberField } from "@sma1lboy/rove-ui/number-field.tsx"
import { FIELD_EDGE } from "@sma1lboy/rove-ui/recipes.ts"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { Select } from "@sma1lboy/rove-ui/select.tsx"
import { Switch } from "@sma1lboy/rove-ui/switch.tsx"
import { TextField } from "@sma1lboy/rove-ui/text-field.tsx"
import { showToast } from "@sma1lboy/rove-ui/toaster.tsx"
import { type FormEvent, type ReactNode, useState } from "react"

const ENGINES = [
  { value: "claude", label: "Claude" },
  { value: "codex", label: "Codex" },
  { value: "antigravity", label: "Antigravity" },
  { value: "opencode", label: "OpenCode" },
] as const
const REPOS = [
  { id: "rove", path: "~/code/rove" },
  { id: "landing", path: "~/code/landing" },
  { id: "一个名字特别长的中文仓库用来检查换行和截断", path: "~/code/long-name" },
] as const
const START = {
  title: "",
  branch: "feat/",
  task: "",
  engine: "claude",
  where: "here",
  attempts: 1,
  repos: ["rove"] as readonly string[],
  draft: true,
}

function Field({
  label,
  hint,
  error,
  wide,
  children,
}: { label: string; hint?: string; error?: string; wide?: boolean; children: ReactNode }) {
  return (
    <div className={`flex min-w-0 flex-col gap-2 ${wide ? "sm:col-span-2" : ""}`}>
      <span className="pl-1 font-medium wrap-anywhere">{label}</span>
      <div className="flex min-w-0 [&>[data-field-frame]]:w-full">{children}</div>
      {error ? (
        <ErrorLine className="pl-1">{error}</ErrorLine>
      ) : (
        hint && <p className="m-0 pl-1 text-pretty text-meta text-muted-foreground leading-normal">{hint}</p>
      )}
    </div>
  )
}

export function FormPage() {
  const {
    lang,
    t: { site: c },
  } = useLang()
  const all = SHOWCASE_COPY[lang]
  const t = all.form
  const where = [
    { value: "here", label: t.thisMac },
    { value: "deck", label: "Steam Deck" },
    { value: "cloud", label: t.cloud },
  ]
  const [form, setForm] = useState(START)
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const set = <K extends keyof typeof START>(key: K, value: (typeof START)[K]) =>
    setForm((old) => ({ ...old, [key]: value }))
  const missing = {
    title: !form.title.trim() ? t.nameMissing : undefined,
    branch: /^[\w./-]+[\w-]$/.test(form.branch) ? undefined : t.branchWrong,
    repos: form.repos.length ? undefined : t.projectsMissing,
  }
  const wrong = Object.values(missing).some(Boolean)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    setTried(true)
    if (wrong) return
    setBusy(true)
    setTimeout(() => {
      setBusy(false)
      setTried(false)
      setForm(START)
      showToast({ id: "created", tone: "success", text: t.started(form.title.trim()) })
    }, 1200)
  }
  const text = (key: "title" | "branch", placeholder: string) => (
    <TextField
      label={key === "title" ? t.name : t.branch}
      placeholder={placeholder}
      value={form[key]}
      invalid={tried && Boolean(missing[key])}
      clearLabel={all.clear}
      onChange={(next) => set(key, next)}
      onBlur={() => {}}
      onKeyDown={() => {}}
      onClear={() => set(key, "")}
    />
  )
  return (
    <div className="flex h-dvh min-h-0 flex-col overflow-y-auto bg-canvas px-4 py-10 text-body text-foreground w-narrow:py-4">
      <form
        noValidate
        onSubmit={submit}
        aria-busy={busy}
        className="m-auto flex w-full max-w-160 flex-col gap-6 rounded-panel bg-panel p-6 w-narrow:p-4"
      >
        <header className="flex flex-col gap-1">
          <h1 className="font-semibold text-2xl tracking-tight">{t.title}</h1>
          <p className="text-muted-foreground">{t.lead}</p>
        </header>
        <fieldset
          disabled={busy}
          className="m-0 grid min-w-0 gap-x-4 gap-y-5 border-0 p-0 disabled:opacity-60 sm:grid-cols-2"
        >
          <Field label={t.name} error={tried ? missing.title : undefined} wide>
            {text("title", t.namePlaceholder)}
          </Field>
          <Field label={t.task} hint={t.taskHint} wide>
            <textarea
              aria-label={t.task}
              rows={4}
              value={form.task}
              onChange={(e) => set("task", e.target.value)}
              placeholder={t.taskPlaceholder}
              className={`w-full resize-y rounded-overlay ${FIELD_EDGE} px-3 py-2 font-sans text-body text-foreground leading-normal outline-none transition-colors duration-120 placeholder:text-subtle-foreground motion-reduce:transition-none`}
            />
          </Field>
          <Field label={t.branch} error={tried ? missing.branch : undefined}>
            {text("branch", "feat/my-change")}
          </Field>
          <Field label={t.engine}>
            <Select
              label={t.engine}
              value={form.engine}
              picks={ENGINES}
              onPick={(next) => set("engine", next)}
              filled
            />
          </Field>
          <Field label={t.where} wide>
            <Segmented label={t.whereLabel} value={form.where} picks={where} onPick={(next) => set("where", next)} />
          </Field>
          <Field label={t.projects} error={tried ? missing.repos : undefined} wide>
            <div className="-mx-2 flex min-w-0 flex-1 flex-col gap-0.5">
              {REPOS.map((repo) => (
                <CheckRow
                  key={repo.id}
                  icon={<Icon name="folder" size="md" className="text-muted-foreground" />}
                  name={repo.id}
                  subtitle={repo.path}
                  checked={form.repos.includes(repo.id)}
                  onToggle={() =>
                    set(
                      "repos",
                      form.repos.includes(repo.id)
                        ? form.repos.filter((id) => id !== repo.id)
                        : [...form.repos, repo.id],
                    )
                  }
                />
              ))}
              <CheckRow
                icon={<Icon name="folder" size="md" className="text-muted-foreground" />}
                name="archive"
                subtitle={t.readOnly}
                checked={false}
                disabled
                onToggle={() => {}}
              />
            </div>
          </Field>
          <Field label={t.attempts} hint={t.attemptsHint}>
            <NumberField
              label={t.attempts}
              value={form.attempts}
              min={1}
              max={8}
              onCommit={(next) => set("attempts", next)}
            />
          </Field>
          <Field label={t.draft}>
            <span className="flex min-h-8 items-center">
              <Switch on={form.draft} aria-label={t.draft} onClick={() => set("draft", !form.draft)} />
            </span>
          </Field>
        </fieldset>
        <footer className="flex flex-wrap items-center justify-end gap-2 w-narrow:[&>button]:flex-1">
          {tried && wrong && <ErrorLine className="mr-auto w-narrow:basis-full">{t.fixFirst}</ErrorLine>}
          <Button
            size="lg"
            disabled={busy}
            onClick={() => {
              setForm(START)
              setTried(false)
            }}
          >
            {c.cancel}
          </Button>
          <Button type="submit" tone="primary" size="lg" disabled={busy}>
            {busy && <Dots />}
            {busy ? t.starting : t.start}
          </Button>
        </footer>
      </form>
    </div>
  )
}
