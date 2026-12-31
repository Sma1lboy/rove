import { QUESTION_ANSWER_VERB } from "../handlers/session/handlers-question.ts"
import { gateAnswer, gateRaise, gateWithdraw, gates } from "../handlers/work/handlers-gates.ts"
import { F } from "./flags.ts"
import type { VerbSpec } from "./types.ts"

export const GATE_VERBS: readonly VerbSpec[] = [
  {
    name: "gate-raise",
    group: "drive",
    summary:
      "Ask the OWNER a question only they can answer, instead of burying it in a MEMO or report. Opens a decision gate: it shows in their Inbox as `decision_needed` and in `gates`; their answer is pasted back into this tab as `[ROVE GATE g-N answered] …`. Raising counts as ending your turn on a blocker — ask, then stop and wait for the answer. Returns { gate } with the `g-N` id, plus `sameQuestionOpen` and a `hint` when an open gate of this task asks the same question. To change a question you already asked, use `--replaces g-N`, never a second gate.",
    flags: [
      F.taskId(true),
      {
        name: "tab",
        type: "string",
        placeholder: "tab-N",
        description:
          "Tab the answer is pasted into. Default: the tab you are running in (when it is this task's), else the task's first engine tab.",
      },
      {
        name: "question",
        type: "string",
        required: true,
        placeholder: "TEXT",
        description: "The question, ≤ 500 chars. Make it answerable without opening the task.",
      },
      {
        name: "option",
        type: "string",
        repeatable: true,
        placeholder: "KEY=LABEL",
        description:
          "A choice the owner can pick, e.g. `--option a=ship-now --option b=wait`. Up to 6; omit for a free-text-only question.",
      },
      {
        name: "recommend",
        type: "string",
        placeholder: "KEY",
        description: "The option key you recommend; shown marked in the owner's dialog.",
      },
      {
        name: "context",
        type: "string",
        placeholder: "TEXT",
        description: "≤ 4000 chars: why it matters and what each option costs.",
      },
      {
        name: "look",
        type: "string",
        placeholder: "JSON",
        description:
          "Only when asking to create a bot: the face you picked for it, as in `bot-create --look`. The card draws it and the owner can change it there; `bot-create --gate` then uses what the card showed.",
      },
      {
        name: "replaces",
        type: "string",
        placeholder: "g-N",
        description:
          "Re-ask an open gate of this task in its place: one write withdraws g-N and opens the new one at g-N's spot, so the owner never sees both. Refused (nothing changes) when g-N is answered, withdrawn, another task's or tab's, or carries a held message.",
      },
    ],
    handler: gateRaise,
  },
  {
    name: "gate-answer",
    group: "drive",
    summary:
      "Answer an open decision gate. The answer is saved first. Rove resumes the original conversation if its engine exited unexpectedly. A busy turn, draft or menu defers delivery until input is ready. A closed or archived session stays closed. Check gate.wait for the reason and gate.unsure before retrying. Pass --option (must be one of the gate's keys), --text, or both. Returns { gate, delivered }.",
    flags: [
      {
        name: "gate",
        type: "string",
        required: true,
        placeholder: "g-N",
        description: "Gate id (from `gates`).",
      },
      { name: "option", type: "string", placeholder: "KEY", description: "The chosen option's key." },
      { name: "text", type: "string", placeholder: "TEXT", description: "Free-text answer, or a note to an option." },
    ],
    handler: gateAnswer,
  },
  QUESTION_ANSWER_VERB,
  {
    name: "gate-withdraw",
    brief: "Close a decision gate that no longer needs an answer.",
    group: "drive",
    summary:
      "Close a decision gate that no longer needs an answer (the question went moot), or an answer the engine never received and the owner no longer wants delivered. A delivered one cannot be withdrawn. Deleting a task closes its gates automatically.",
    flags: [{ name: "gate", type: "string", required: true, placeholder: "g-N", description: "Gate id." }],
    handler: gateWithdraw,
  },
  {
    name: "gates",
    group: "read",
    summary:
      "List decision gates. Default: the open ones — questions waiting on the owner. `--status answered` shows answered gates, whose `.handoff` says whether the engine has the answer (`undelivered` includes answers waiting for a turn, draft or menu to clear, see .wait and .unsure).",
    flags: [
      F.repo(false),
      F.taskId(false),
      {
        name: "status",
        type: "enum",
        values: ["open", "answered", "withdrawn", "all"],
        default: "open",
        description: "Which gates to list.",
      },
    ],
    handler: gates,
  },
]
