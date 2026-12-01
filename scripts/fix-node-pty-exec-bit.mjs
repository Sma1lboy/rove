#!/usr/bin/env bun

import { chmodSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

export function findSpawnHelpers(root) {
  let entries
  try {
    entries = readdirSync(root, { recursive: true, withFileTypes: true })
  } catch {
    return []
  }
  return entries
    .filter((entry) => entry.isFile() && entry.name === "spawn-helper")
    .map((entry) => {
      const path = join(entry.parentPath, entry.name)
      return { path, executable: (statSync(path).mode & 0o100) !== 0 }
    })
}

export function fixSpawnHelpers(root) {
  const fixed = []
  const failed = []
  for (const helper of findSpawnHelpers(root)) {
    if (helper.executable) continue
    try {
      chmodSync(helper.path, 0o755)
      fixed.push(helper.path)
    } catch (err) {
      failed.push({ path: helper.path, reason: String(err) })
    }
  }
  return { fixed, failed }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.platform === "darwin") {
    const root = process.argv[2] ?? join(fileURLToPath(new URL("..", import.meta.url)), "node_modules")
    const { fixed, failed } = fixSpawnHelpers(root)
    for (const path of fixed) console.log(`[fix-node-pty-exec-bit] chmod 755 ${path}`)
    for (const { path, reason } of failed) console.warn(`[fix-node-pty-exec-bit] could not chmod ${path}: ${reason}`)
  }
}
