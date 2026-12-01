import { formatChord } from "./chord-glyphs"
import { RoveKeymap, findBinding } from "./keybindings"
import type { BindingReachability } from "./keymap-reachability"
import type { PrefixHudOption } from "./prefix-hud"

export const DIRECT_GUIDE_PREFIX_ACTION_ID = "prefix.moreCommands"

const CTRL_FOLLOW_UP_CHORD = /^ctrl\+[^+]+$/

function ctrlFollowUpKey(chord: string): string | null {
  return CTRL_FOLLOW_UP_CHORD.test(chord) ? chord.slice("ctrl+".length) : null
}

export type ShortcutCaptionInput = Readonly<{
  bindingId: string
  reachability: BindingReachability
  prefixKey: string | null
}>

export function shortcutCaption(input: ShortcutCaptionInput): string | null {
  const binding = findBinding(input.bindingId)
  if (!binding) return null

  if (input.reachability.direct.has(input.bindingId)) {
    const direct = binding.keys[0]
    if (direct) return formatChord(direct)
  }

  if (input.prefixKey && input.reachability.prefix.has(input.bindingId)) {
    const stroke = binding.prefixKeys?.[0]
    if (stroke) return `${formatChord(input.prefixKey)} ${formatChord(stroke)}`
  }

  return null
}

export function directGuideOptions(reachability: BindingReachability, prefixKey: string | null): PrefixHudOption[] {
  const options = RoveKeymap.filter((binding) => reachability.direct.has(binding.id)).flatMap((binding) => {
    const strokes = binding.keys.flatMap((chord) => ctrlFollowUpKey(chord) ?? [])
    if (strokes.length > 2) return [{ stroke: `${strokes[0]}-${strokes.at(-1)}`, action: binding.id }]
    return strokes.map((stroke) => ({ stroke, action: binding.id }))
  })
  const prefixStroke = prefixKey ? ctrlFollowUpKey(prefixKey) : null
  if (prefixStroke && reachability.prefix.size > 0) {
    options.push({ stroke: prefixStroke, action: DIRECT_GUIDE_PREFIX_ACTION_ID })
  }
  return options
}
