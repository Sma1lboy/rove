import type { EngineScreenManifest } from "./screen-state.ts"

export const GEMINI: EngineScreenManifest = {
  rules: [
    { state: "blocked", any: ["│ apply this change", "│ allow execution", "waiting for user confirmation"] },
    { state: "blocked", all: ["do you want to proceed"], any: ["yes"] },
    { state: "working", any: ["esc to cancel"] },
  ],
}

export const OPENCODE: EngineScreenManifest = {
  rules: [
    { state: "blocked", all: ["update available", "would you like to update now?", "skip", "confirm"] },
    { state: "blocked", any: ["△ permission required"] },
    { state: "blocked", all: ["esc dismiss"], any: ["enter confirm", "enter submit", "enter toggle"] },
    { state: "working", any: ["esc interrupt", "esc to interrupt", "ctrl+c to interrupt", "esc again to interrupt"] },
    { state: "idle", any: ["enter send", "ask anything"] },
  ],
}

export const CURSOR: EngineScreenManifest = {
  rules: [
    { state: "blocked", any: ["press any key to log in"] },
    { state: "blocked", all: ["do you trust the contents of this directory?", "trust this workspace"] },
    { state: "blocked", all: ["proceed (y)"] },
    { state: "blocked", any: ["run this command?", "waiting for approval", "skip (esc or n)", "(y) (enter)"] },
    { state: "working", any: ["esc to cancel", "ctrl+c to stop"] },
  ],
}

export const GROK: EngineScreenManifest = {
  rules: [
    { state: "blocked", any: ["⚠ action required", "ctrl+o:yolo"] },
    { state: "blocked", all: ["┃"], lineRegex: ["^\\s*┃\\s+\\S+\\s+\\(○\\)"] },
    { state: "working", any: ["[stop]"], lineRegex: ["^\\s*[\\u2800-\\u28FF]"] },
  ],
}

export const DROID: EngineScreenManifest = {
  rules: [
    { state: "blocked", all: ["enter to select", "esc to cancel"], any: ["> yes, allow", "> no, cancel"] },
    { state: "blocked", all: ["enter select", "esc cancel"] },
    { state: "working", any: ["esc to stop"] },
  ],
}

export const AMP: EngineScreenManifest = {
  rules: [
    {
      state: "blocked",
      any: [
        "waiting for approval",
        "run this command?",
        "allow editing file:",
        "allow creating file:",
        "confirm tool call",
      ],
    },
    { state: "working", lineRegex: ["^\\s*╰\\s+\\S+\\s+(thinking|streaming|running tools|waiting)\\s+─"] },
  ],
}

export const CLINE: EngineScreenManifest = {
  rules: [
    { state: "blocked", any: ["let cline use this tool"] },
    { state: "blocked", all: ["execute command?", "yes"], any: ["[act mode]", "[plan mode]"] },
    { state: "blocked", all: ["use this tool?", "yes"], any: ["[act mode]", "[plan mode]"] },
  ],
}

export const KIRO: EngineScreenManifest = {
  rules: [
    {
      state: "blocked",
      all: ["requires approval"],
      any: ["yes, single permission", "trust, always allow", "no (tab to edit)", "esc to close"],
    },
    {
      state: "blocked",
      all: ["pending from subagents", "tool approval"],
      any: ["approve all pending", "configure individually", "exit (cancel subagents)"],
    },
    { state: "working", any: ["kiro is working"] },
    { state: "working", all: ["esc to cancel"], lineRegex: ["^\\s*[◔◑◕●]\\s+[A-Za-z]"] },
  ],
}

export const MAKI: EngineScreenManifest = {
  rules: [
    { state: "blocked", all: ["permission required", "y allow", "n deny"] },
    { state: "blocked", all: ["permission required"], any: ["confirm allow", "confirm deny"] },
    { state: "blocked", all: ["permission required", "enter deny", "esc cancel"] },
    { state: "blocked", all: ["plan complete", "enter confirm"], any: ["space toggle parallel", "edit plan"] },
    { state: "working", bottomLines: 1, lineRegex: ["^( [\\u2800-\\u28FF]){1,2} \\[(BUILD|PLAN|BASH)\\]"] },
    { state: "idle", bottomLines: 1, lineRegex: ["^ \\[(BUILD|PLAN|BASH)\\]"] },
  ],
}

export const ANTIGRAVITY: EngineScreenManifest = {
  rules: [
    { state: "blocked", all: ["do you trust the contents of this project?", "yes, i trust this folder"] },
    { state: "blocked", all: ["requesting permission for:", "do you want to proceed?"] },
    { state: "blocked", all: ["requesting permission for:", "tab amend", "edit command"] },
    { state: "working", lineRegex: ["^\\s*[\\u2800-\\u28FF]+\\s+[A-Za-z]+\\w*ing\\b"] },
    { state: "working", bottomLines: 5, lineRegex: ["·\\s*[1-9][0-9]*\\s+task"] },
    { state: "working", bottomLines: 5, lineRegex: ["^\\s*[\\u2800-\\u28FF]+\\s+\\S"] },
  ],
}

export const DEVIN: EngineScreenManifest = {
  rules: [
    { state: "blocked", bottomLines: 8, all: ["do you trust the authors of this directory?", "yes, trust "] },
    { state: "blocked", bottomLines: 8, all: ["approve once", "select", "confirm", "esc cancel"] },
    { state: "working", bottomLines: 8, all: ["running tools", "esc to interrupt"] },
    { state: "working", bottomLines: 6, all: ["guide devin while it works"] },
    { state: "working", bottomLines: 8, all: ["reading shell ", "timeout:"] },
    {
      state: "idle",
      bottomLines: 8,
      all: ["ask devin to build", "features, fix bugs", "your code"],
      lineRegex: ["^\\s*\u276d Ask Devin to build"],
    },
    { state: "idle", bottomLines: 6, all: ["context:"], lineRegex: ["^\\s*\u276d"] },
  ],
}

export const QODERCLI: EngineScreenManifest = {
  rules: [
    { state: "blocked", all: ["waiting for user confirmation"], any: ["yes", "no", "allow", "reject"] },
    { state: "blocked", all: ["awaiting approval"], any: ["allow", "reject"] },
    {
      state: "blocked",
      any: [
        "permission required",
        "allow once or always?",
        "asking user",
        "enter your response",
        "review your answers:",
        "shell awaiting input",
      ],
    },
    { state: "working", any: ["(esc to cancel,"] },
    { state: "working", lineRegex: ["^\\s*[\\u2800-\\u28FF]\\s+.*[A-Za-z]"] },
  ],
}

export const HERMES: EngineScreenManifest = {
  rules: [
    {
      state: "blocked",
      bottomLines: 14,
      any: [
        "dangerous",
        "approval",
        "allow once",
        "hermes needs your",
        "type your answer",
        "approve once",
        "start a new session",
        "keep going",
      ],
      lineRegex: [
        "enter\\s+(?:to\\s+)?(?:confirm|send)",
        "press enter",
        "↑/↓\\s+(?:to\\s+)?select",
        "show full command",
        "type 1/2/3",
        "y/n quick",
        "other \\(type",
      ],
    },
    { state: "blocked", bottomLines: 14, any: ["sudo password", "skill setup"] },
    { state: "blocked", bottomLines: 14, all: ["\u{1F511}", "for "] },
    { state: "working", bottomLines: 5, any: ["msg=interrupt", "ctrl+c to interrupt", "ctrl+c cancel"] },
  ],
}

export const KILO: EngineScreenManifest = {
  rules: [
    { state: "blocked", any: ["△ permission required"] },
    {
      state: "blocked",
      all: ["esc dismiss"],
      any: ["enter confirm", "enter submit", "enter toggle"],
      lineRegex: ["↑↓\\s*select", "⇆\\s*tab"],
    },
    { state: "working", any: ["esc interrupt"] },
  ],
}

export const MASTRACODE: EngineScreenManifest = { rules: [] }

export const CODEBUDDY: EngineScreenManifest = {
  rules: [
    { state: "blocked", all: ["do you want to proceed"], any: ["yes"] },
    { state: "working", any: ["esc to interrupt"] },
  ],
}

export const VIBE: EngineScreenManifest = {
  rules: [
    { state: "blocked", all: ["enter select", "esc reject"], any: ["permission for the", "allow once"] },
    { state: "working", any: ["esc/ctrl+c to interrupt"] },
  ],
}

export const CRUSH: EngineScreenManifest = {
  rules: [
    { state: "blocked", all: ["enter confirm", "esc deny"] },
    { state: "blocked", all: ["enter confirm", "↑/↓ choose"] },
    { state: "working", bottomLines: 2, any: ["esc cancel •"] },
  ],
}

export const DCODE: EngineScreenManifest = {
  rules: [
    { state: "blocked", any: ["requires approval <<<", "require approval <<<", "tab reject with feedback"] },
    { state: "working", any: ["esc to interrupt"] },
  ],
}
