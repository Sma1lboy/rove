import { type Comp } from "../css/computed.ts"
import { El } from "../dom/element.ts"
import { Txt } from "../dom/node.ts"

export const S: any = {
  ops: [],
  seq: 0,
  sizing: null,
  gapNow: 0,
  selfBound: false,
  born: null,
  boxSeq: 0,
  okAt: 0,
  build: null,
  watch: null,
  fade: null,
  native: null,
  anim: null,
  beforeSend: null,
}

export type Item = El | { pseudo: true; C: Comp; text: string; up: El; bx?: Box } | Txt

export interface Box {
  op?: number
  id: number
  kind: string
  kids?: string
  sid?: number
  data?: string
  edited?: number
  items?: Item[]
  el: any
}

export const byId = new Map<number, Box>()

export const dirty = new Set<El>()

export const selfs = new Set<any>()

export const needs = new Set<any>()

export const times = { style: 0, box: 0, send: 0, wait: 0, syncs: 0 }

export const sizes = new Map<any, { w: number; h: number; by: Set<any> }>()
