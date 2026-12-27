package toolcard

import (
	"strings"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/toolbrief"
)

const outputChars = 4000

type row struct {
	name, summary, full string
	note                string // i18n key
	broke, question     bool
	waiting             bool
	edit                []editLine
	tail                []string
}

func describe(t feature.ToolData) row {
	r := row{broke: t.Failed && !t.Declined}
	asked := toolbrief.Questions(t.Input)
	var picked []string
	if !t.Failed {
		picked = askedAnswers(t.Output)
	}
	left, leftPicked, kept := askLeft(t.Output)
	r.question = len(asked) > 0 && len(picked) == 0
	said := r.question && left == "said"
	r.waiting = t.Running && (r.question || t.Waiting)
	switch {
	case said && len(kept) > 0:
		r.note = "toolcard.saidRest"
	case said:
		r.note = "toolcard.saidBelow"
	case r.question && r.waiting:
		r.note = "toolcard.awaitingAnswer"
	case r.question && left == "held":
		r.note = "toolcard.heldQuestion"
	case r.question && left == "skipped":
		r.note = "toolcard.skipped"
	case r.question && t.Declined:
		r.note = "toolcard.noChoice"
	case r.question:
		if !t.Failed && t.Output == "" {
			r.note = "toolcard.noAnswer"
		}
	case t.Declined && left == "approvalHeld":
		r.note = "toolcard.heldApproval"
	case t.Declined:
		r.note = "toolcard.denied"
	case r.waiting:
		r.note = "toolcard.awaitingApproval"
	}

	r.name = t.Name
	r.summary, r.full = toolbrief.Tool(t.Input)
	// ponytail: a `rove` command is shown by its words; rove-web's per-verb sentences (rove-api-brief.ts) are not ported.
	command, _ := toolbrief.Fields(t.Input)["command"].(string)
	rove, isRove := toolbrief.Rove(command)
	ownName, ownSummary, ownFull, isOwn := toolbrief.OwnFile(t.Name, t.CallID, t.Input, t.Running, t.Failed)
	answers := func(given func(int, string) string) string {
		out := make([]string, len(asked))
		for i, q := range asked {
			out[i] = q + "\n→ " + given(i, q)
		}
		return strings.Join(out, "\n\n")
	}
	switch {
	case isRove:
		r.name, r.summary, r.full = "Rove", rove, command
	case isOwn:
		r.name, r.summary, r.full = ownName, ownSummary, ownFull
	case len(picked) > 0:
		r.name, r.summary = i18n.T("toolcard.roveGate"), strings.Join(picked, " · ")
		r.full = answers(func(i int, _ string) string {
			if i < len(picked) {
				return picked[i]
			}
			return ""
		})
	case r.question:
		r.name = i18n.T("toolcard.question")
		if len(kept) > 0 {
			r.name = i18n.T("toolcard.roveGate")
		}
		if r.waiting {
			r.summary, r.full = "", ""
			break
		}
		blank := "toolcard.noChoice"
		switch {
		case said:
			blank = "toolcard.saidAnswer"
		case r.broke:
			blank = "toolcard.askFailed"
		case r.note != "":
			blank = r.note
		}
		r.full = answers(func(_ int, q string) string {
			if a, ok := leftPicked[q]; ok {
				return a
			}
			return i18n.T(blank)
		})
		if len(kept) > 0 {
			r.summary = strings.Join(kept, " · ")
		}
	case t.Plain:
		if r.full == "" {
			r.full = r.summary
		}
		brief := toolbrief.Step(t.Name, t.CallID, t.Input, false)
		r.name, r.summary = brief.Name, brief.Summary
	}

	if t.Codex {
		r.edit = editLines(t.Input)
	}
	output := t.Output
	if o := []rune(output); len(o) > outputChars {
		output = string(o[:outputChars])
	}
	if !t.Declined && len(picked) == 0 && (t.Codex || t.Running) && output != "" {
		r.tail = strings.Split(strings.TrimRight(output, " \t\r\n"), "\n")
	}
	return r
}
