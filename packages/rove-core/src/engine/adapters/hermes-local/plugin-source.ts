import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { ROVE_HOOK_VERSION } from "../../hooks/json-hooks.ts"

export interface HermesPluginSourceOptions {
  readonly vendor: VendorId
  readonly invocation: readonly string[]
}

export const HERMES_PLUGIN_MANIFEST = `name: rove-agent-state
version: "1.0"
description: Report Hermes Agent session identity to Rove
`

export function renderHermesPluginSource(opts: HermesPluginSourceOptions): string {
  const { vendor, invocation } = opts
  return `"""Rove activity hook — GENERATED, installed and rewritten by Rove on every
launch (${vendor}). Local edits are overwritten; to stop reporting, delete this
directory or turn Rove's global hooks off.

ROVE_HOOK_VERSION=${ROVE_HOOK_VERSION}

It subscribes to ${vendor}'s session hooks and shells out to
\`${invocation.join(" ")} hook session-start --engine ${vendor}\`. Best-effort by
construction: the report is fire-and-forget and every failure is swallowed — a
badge must never break a turn.
"""

from __future__ import annotations

import json
import os
import subprocess

_ENGINE = ${JSON.stringify(vendor)}
_INVOCATION = ${JSON.stringify(invocation)}
_HOOK_VERSION = ${JSON.stringify(String(ROVE_HOOK_VERSION))}

# Hermes fires these hooks for batch and API entry points too; only a session
# with a terminal behind it is the one Rove's pane is about.
_INTERACTIVE_PLATFORMS = {"cli", "tui", "desktop", "acp"}


def _emit(session_id: str) -> None:
    payload = {"session_id": session_id, "cwd": os.getcwd()}
    argv = list(_INVOCATION) + [
        "hook",
        "session-start",
        "--engine",
        _ENGINE,
        "--hook-version",
        _HOOK_VERSION,
        "--payload",
        json.dumps(payload),
    ]
    try:
        subprocess.Popen(
            argv,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
    except Exception:
        pass


def _report(**kwargs) -> None:
    if kwargs.get("platform") not in _INTERACTIVE_PLATFORMS:
        return
    session_id = kwargs.get("session_id")
    if not isinstance(session_id, str) or not session_id:
        return
    _emit(session_id)


def register(ctx):
    # Only the two session edges. Hermes also exposes \`pre_llm_call\`, which
    # would re-report the same identity once per model request — a process
    # spawn per call to say what session start already said.
    ctx.register_hook("on_session_start", _report)
    ctx.register_hook("on_session_reset", _report)
`
}
