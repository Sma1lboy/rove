import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Checkbox, CheckboxGroup } from "@sma1lboy/rove-ui/forms/checkbox.tsx"
import { Combobox } from "@sma1lboy/rove-ui/forms/combobox.tsx"
import { DatePicker } from "@sma1lboy/rove-ui/forms/date-picker.tsx"
import { Field, Fieldset } from "@sma1lboy/rove-ui/forms/field.tsx"
import { FileDrop } from "@sma1lboy/rove-ui/forms/file-drop.tsx"
import { RadioGroup } from "@sma1lboy/rove-ui/forms/radio-group.tsx"
import { Rating } from "@sma1lboy/rove-ui/forms/rating.tsx"
import { Slider } from "@sma1lboy/rove-ui/forms/slider.tsx"
import { TagsInput } from "@sma1lboy/rove-ui/forms/tags-input.tsx"
import { TextArea } from "@sma1lboy/rove-ui/forms/textarea.tsx"
import { ToggleGroup } from "@sma1lboy/rove-ui/forms/toggle.tsx"
import { NumberField } from "@sma1lboy/rove-ui/number-field.tsx"
import { Select } from "@sma1lboy/rove-ui/select.tsx"
import { Switch } from "@sma1lboy/rove-ui/switch.tsx"
import { TextField } from "@sma1lboy/rove-ui/text-field.tsx"
import { useState } from "react"

const MODELS = [
  {
    heading: "Claude",
    options: [
      { value: "fable", label: "Fable 5.2" },
      { value: "opus", label: "Opus 5.6" },
      { value: "sonnet", label: "Sonnet 5.6" },
    ],
  },
  {
    heading: "Others",
    options: [
      { value: "gpt", label: "GPT-5.4 Codex" },
      { value: "neon", label: "Gemini 4 Neon" },
    ],
  },
] as const
const WHERE = [
  { value: "worktree", label: "A new worktree", hint: "Its own branch and folder." },
  { value: "here", label: "This folder", hint: "Shares your files." },
] as const
const AFTER = [
  { value: "push", label: "Push the branch" },
  { value: "pr", label: "Open a pull request" },
  { value: "notify", label: "Tell me on my phone" },
] as const
const DAYS = [
  { value: "mon", label: "Mon" },
  { value: "tue", label: "Tue" },
  { value: "wed", label: "Wed" },
  { value: "thu", label: "Thu" },
  { value: "fri", label: "Fri" },
] as const
const REPEAT = [
  { value: "once", label: "Once" },
  { value: "daily", label: "Every day" },
  { value: "weekly", label: "Every week" },
] as const

export default function FieldTheWholeSet() {
  const [title, setTitle] = useState("Round refunds to the cent")
  const [model, setModel] = useState<string | null>("opus")
  const [brief, setBrief] = useState("")
  const [labels, setLabels] = useState(["billing", "bug"])
  const [where, setWhere] = useState<string>("worktree")
  const [after, setAfter] = useState<string[]>(["push"])
  const [date, setDate] = useState<string | null>("2026-12-24")
  const [repeat, setRepeat] = useState<string>("weekly")
  const [days, setDays] = useState<string[]>(["mon", "thu"])
  const [effort, setEffort] = useState(2)
  const [turns, setTurns] = useState(40)
  const [files, setFiles] = useState<File[]>([])
  const [auto, setAuto] = useState(true)
  const [score, setScore] = useState<number | null>(4)
  const [agree, setAgree] = useState(false)
  const [tried, setTried] = useState(false)
  const noTitle = tried && title.trim().length === 0
  const noBrief = tried && brief.trim().length === 0
  return (
    <form
      className="flex w-full max-w-xl flex-col gap-6 rounded-panel bg-canvas p-6 text-left w-narrow:p-4"
      onSubmit={(e) => {
        e.preventDefault()
        setTried(true)
      }}
    >
      <Fieldset legend="New routine" hint="A session that starts by itself on a schedule.">
        <div className="grid grid-cols-2 gap-4 w-narrow:grid-cols-1">
          <Field label="Title" required inset error={noTitle && "Give the routine a title."}>
            <TextField
              label="Title"
              value={title}
              invalid={noTitle}
              placeholder="What it is for"
              clearLabel="Clear"
              onChange={setTitle}
              onBlur={() => {}}
              onKeyDown={() => {}}
              onClear={() => setTitle("")}
            />
          </Field>
          <Field label="Model" inset>
            <Combobox
              label="Model"
              placeholder="Pick a model"
              className="w-full"
              options={MODELS}
              value={model}
              onPick={setModel}
            />
          </Field>
        </div>
        <Field label="Brief" required inset error={noBrief && "Say what the session should do."}>
          <TextArea
            label="Brief"
            value={brief}
            onChange={setBrief}
            invalid={noBrief}
            rows={2}
            max={400}
            placeholder="Describe the change, and how to tell it worked"
          />
        </Field>
        <Field label="Labels" note="Optional" inset>
          <TagsInput label="Labels" value={labels} onChange={setLabels} className="w-full" />
        </Field>
      </Fieldset>

      <Fieldset legend="Schedule">
        <div className="grid grid-cols-2 gap-4 w-narrow:grid-cols-1">
          <Field label="First run" inset>
            <DatePicker label="First run" value={date} onPick={setDate} today="2026-12-18" className="w-full" />
          </Field>
          <Field label="Repeat" inset>
            <Select label="Repeat" value={repeat} picks={REPEAT} onPick={setRepeat} />
          </Field>
        </div>
        <Field label="On these days">
          <ToggleGroup label="On these days" value={days} picks={DAYS} onChange={setDays} />
        </Field>
      </Fieldset>

      <Fieldset legend="How it runs">
        <div className="grid grid-cols-2 gap-x-6 gap-y-4 w-narrow:grid-cols-1">
          <Field label="Where it works">
            <RadioGroup label="Where it works" value={where} picks={WHERE} onPick={setWhere} />
          </Field>
          <Field label="When it finishes">
            <CheckboxGroup label="When it finishes" value={after} picks={AFTER} onChange={setAfter} />
          </Field>
        </div>
        <Slider
          label="Reasoning effort"
          value={effort}
          onChange={setEffort}
          min={0}
          max={3}
          ticks={[{ value: 0 }, { value: 1 }, { value: 2 }, { value: 3 }]}
          format={(n) => ["Low", "Medium", "High", "Max"][n] ?? ""}
        />
        <Field row label="Turns before it stops" hint="A turn is one reply from the agent.">
          <NumberField
            label="Turns before it stops"
            value={turns}
            min={5}
            max={200}
            step={5}
            live
            onCommit={setTurns}
          />
        </Field>
        <Field row label="Approve edits without asking" hint="Shell commands still ask.">
          <Switch on={auto} aria-label="Approve edits without asking" onClick={() => setAuto(!auto)} />
        </Field>
        <Field label="Reference files" note="Optional">
          <FileDrop
            label="Reference files"
            files={files}
            onChange={setFiles}
            maxFiles={3}
            hint="Screenshots or logs the agent should read first."
          />
        </Field>
        <Field row label="How well did the last run go">
          <Rating label="How well did the last run go" value={score} onChange={setScore} clearable />
        </Field>
      </Fieldset>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Checkbox
          checked={agree}
          onChange={setAgree}
          invalid={tried && !agree}
          label="It may spend from my usage limit"
        />
        <div className="flex gap-2">
          <Button size="lg">Cancel</Button>
          <Button size="lg" tone="primary" type="submit">
            Create routine
          </Button>
        </div>
      </div>
    </form>
  )
}
