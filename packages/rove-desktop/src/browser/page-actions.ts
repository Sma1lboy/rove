import { statSync } from "node:fs"
import { basename, isAbsolute } from "node:path"
import type { WebContents } from "electron"
import type { BatchStep } from "./browser-protocol"
import {
  type AutomationTab,
  type Check,
  type PointKind,
  type Target,
  callOnObject,
  cdp,
  pointAt,
  resolveTargetObjectId,
} from "./page-target"
import { clickObject, dispatchMouse, wakeForInput } from "./real-input"

type StepOf<A extends BatchStep["action"]> = Extract<BatchStep, { action: A }>

const CHOOSER_WAIT_MS = 5_000
const AFTER_INPUT_MS = 100

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export async function clickTarget(
  tab: AutomationTab,
  target: Target,
  check: Check,
  kind: PointKind = "click",
  say?: string,
): Promise<void> {
  const wc = tab.webContents
  const objectId = await resolveTargetObjectId(tab, target)
  await callOnObject(
    wc,
    objectId,
    `function() { if (this.matches(":disabled")) throw new Error("element is disabled"); }`,
  )
  await pointAt(tab, objectId, kind, check, say)
  await clickObject(wc, objectId, check)
}

export async function hoverTarget(tab: AutomationTab, target: Target, check: Check): Promise<void> {
  const wc = tab.webContents
  const objectId = await resolveTargetObjectId(tab, target)
  const at = await callOnObject<{ x: number; y: number } | null>(
    wc,
    objectId,
    `function() {
      this.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
      const r = this.getBoundingClientRect();
      return r.width + r.height > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
    }`,
  )
  if (!at) throw new Error("target element has no visible box to hover")
  await pointAt(tab, objectId, "move", check)
  wakeForInput(wc)
  await dispatchMouse(wc, "mouseMoved", at)
}

export async function focusTarget(
  tab: AutomationTab,
  target: Target,
  check: Check,
  kind: PointKind = "move",
): Promise<void> {
  const objectId = await resolveTargetObjectId(tab, target)
  const seen = await pointAt(tab, objectId, kind, check)
  await callOnObject(
    tab.webContents,
    objectId,
    `function() {
      this.focus();
      if (!this.matches(":focus-within") && this.getRootNode().activeElement !== this) throw new Error("element cannot take focus");
    }`,
  )
  if (!seen) await pointAt(tab, objectId, kind, check)
}

export async function fillTarget(tab: AutomationTab, step: StepOf<"fill">, check: Check): Promise<void> {
  const objectId = await resolveTargetObjectId(tab, step)
  const seen = await pointAt(tab, objectId, "type", check)
  await callOnObject(
    tab.webContents,
    objectId,
    `function(val) {
      if (this.isContentEditable) {
        this.focus();
        this.textContent = val;
      } else {
        const area = this instanceof HTMLTextAreaElement;
        if (!area && !(this instanceof HTMLInputElement)) throw new Error("not a text field");
        if (/^(checkbox|radio|file|button|submit|reset|image)$/.test(this.type)) throw new Error("not a text field: input type " + this.type);
        if (this.matches(":disabled") || this.readOnly) throw new Error("field is read-only");
        this.focus();
        const proto = area ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, "value").set.call(this, val);
        if (val !== "" && this.value === "") throw new Error("field does not accept this value");
      }
      this.dispatchEvent(new Event("input", { bubbles: true }));
      this.dispatchEvent(new Event("change", { bubbles: true }));
    }`,
    [step.value],
  )
  if (!seen) await pointAt(tab, objectId, "type", check)
}

export async function selectTarget(tab: AutomationTab, step: StepOf<"select">, check: Check): Promise<void> {
  const objectId = await resolveTargetObjectId(tab, step)
  await pointAt(tab, objectId, "select", check)
  await callOnObject(
    tab.webContents,
    objectId,
    `function(val) {
      if (!(this instanceof HTMLSelectElement)) throw new Error("not a <select>: click it to open it, then click the option");
      if (this.matches(":disabled")) throw new Error("element is disabled");
      const all = [...this.options];
      const hit = all.find((o) => o.value === val) ?? all.find((o) => o.label.trim() === val.trim());
      if (!hit) throw new Error("no option " + JSON.stringify(val) + "; options: " + all.slice(0, 50).map((o) => o.value).join(", "));
      if (hit.disabled) throw new Error("option " + JSON.stringify(val) + " is disabled");
      if (this.multiple) hit.selected = true;
      else this.selectedIndex = hit.index;
      this.dispatchEvent(new Event("input", { bubbles: true }));
      this.dispatchEvent(new Event("change", { bubbles: true }));
      if (!hit.selected) throw new Error("the page did not keep the choice");
    }`,
    [step.value],
  )
}

export async function checkTarget(tab: AutomationTab, step: StepOf<"check">, check: Check): Promise<void> {
  const objectId = await resolveTargetObjectId(tab, step)
  await pointAt(tab, objectId, "check", check)
  await callOnObject(
    tab.webContents,
    objectId,
    `async function(want) {
      const box = this instanceof HTMLLabelElement && this.control ? this.control : this;
      const native = box instanceof HTMLInputElement && /^(checkbox|radio)$/.test(box.type);
      const drawn = /^(checkbox|switch|radio|menuitemcheckbox|menuitemradio)$/.test(box.getAttribute("role") ?? "");
      if (!native && !drawn) throw new Error("not a checkbox, switch or radio button");
      if (box.matches(":disabled") || box.getAttribute("aria-disabled") === "true") throw new Error("element is disabled");
      const state = () => (native ? String(box.indeterminate ? "mixed" : box.checked) : (box.getAttribute("aria-checked") ?? "false"));
      if (state() === String(want)) return;
      box.click();
      const end = Date.now() + 1000;
      while (state() !== String(want) && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
      if (state() === String(want)) return;
      if (!box.isConnected) throw new Error("the page replaced the checkbox after the click: run snap to see its state");
      throw new Error("the click left it " + state() + ", not " + want);
    }`,
    [step.checked ?? true],
  )
}

interface Chooser {
  readonly backendNodeId?: number
  readonly mode?: string
}

export interface ChooserGuard {
  refuse(): Promise<void>
  upload(tab: AutomationTab, step: StepOf<"upload">, check: Check): Promise<{ files: number }>
  release(): Promise<void>
}

export async function guardFileChooser(wc: WebContents): Promise<ChooserGuard> {
  const choosers: Chooser[] = []
  const onMessage = (_event: unknown, method: string, params: Chooser) => {
    if (method === "Page.fileChooserOpened") choosers.push(params)
  }
  await cdp(wc, "Page.enable")
  wc.debugger.on("message", onMessage)
  await cdp(wc, "Page.setInterceptFileChooserDialog", { enabled: true })
  return {
    async refuse() {
      await pause(AFTER_INPUT_MS)
      if (choosers.splice(0).length === 0) return
      throw new Error('this opens a file chooser: use {"action":"upload","files":[...]} on the same element')
    },
    async upload(tab, step, check) {
      const files = uploadFiles(step.files)
      choosers.length = 0
      await clickTarget(
        tab,
        step,
        check,
        "upload",
        files.length > 1 ? `${basename(files[0]!)} +${files.length - 1}` : basename(files[0]!),
      )
      const end = Date.now() + CHOOSER_WAIT_MS
      while (choosers.length === 0 && Date.now() < end) await pause(AFTER_INPUT_MS)
      const chooser = choosers.splice(0)[0]
      if (!chooser?.backendNodeId) throw new Error("clicking this element did not open a file chooser")
      if (files.length > 1 && chooser.mode !== "selectMultiple") throw new Error("this field takes one file")
      check()
      await cdp(wc, "DOM.setFileInputFiles", { files, backendNodeId: chooser.backendNodeId })
      return { files: files.length }
    },
    async release() {
      if (wc.isDestroyed()) return
      wc.debugger.off("message", onMessage)
      if (wc.debugger.isAttached()) await cdp(wc, "Page.setInterceptFileChooserDialog", { enabled: false })
    },
  }
}

function uploadFiles(files: unknown): string[] {
  if (!Array.isArray(files) || files.length === 0) throw new Error("upload requires files: an array of paths")
  for (const file of files) {
    if (typeof file !== "string" || !isAbsolute(file)) throw new Error(`upload needs absolute paths: ${file}`)
    if (!statSync(file, { throwIfNoEntry: false })?.isFile()) throw new Error(`no such file: ${file}`)
  }
  return files
}
