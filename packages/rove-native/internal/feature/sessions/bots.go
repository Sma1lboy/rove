package sessions

import (
	"strings"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
)

type BotPose string

const (
	BotIdle    BotPose = "idle"
	BotWorking BotPose = "working"
	BotWaiting BotPose = "waiting"
	BotDone    BotPose = "done"
	BotFailed  BotPose = "failed"
	BotAsleep  BotPose = "asleep"
)

type BotLine struct {
	Kind    string
	Text    string
	Trouble string
	Unread  bool
}

func isBotRow(t bridge.TaskRow) bool { return t.Connector == "bot" }

func isConversationRow(t bridge.TaskRow) bool { return t.Connector == "bot-chat" }

func botAction(kind string) string {
	switch kind {
	case "needs-input":
		return "waiting"
	case "running", "busy":
		return "working"
	case "unseen":
		return "done"
	default:
		return "idle"
	}
}

func botMood(t bridge.TaskRow, look Look) string {
	_ = look
	kind := ""
	if t.RowStatus != nil {
		kind = t.RowStatus.Kind
	}
	action := botAction(kind)
	if action == "done" || (action == "working" && t.BotSaid != nil && t.BotSaid.Quiet) {
		return "idle"
	}
	return action
}

func botUnread(t bridge.TaskRow) bool {
	kind := ""
	if t.RowStatus != nil {
		kind = t.RowStatus.Kind
	}
	return botAction(kind) == "done" && t.BotSaid != nil && t.BotSaid.Fresh
}

func botTrouble(t bridge.TaskRow) string {
	kind := ""
	reason := ""
	auto := false
	if t.RowStatus != nil {
		kind, reason, auto = t.RowStatus.Kind, t.RowStatus.Reason, t.RowStatus.AutoResumes
	}
	if kind != "attention" && t.Status != "error" {
		return ""
	}
	switch reason {
	case "rate_limited":
		if auto {
			return i18n.T("sessions.botTroubleUsageResumes")
		}
		return i18n.T("sessions.botTroubleUsage")
	case "dead":
		return i18n.T("sessions.botTroubleStopped")
	case "restored":
		return i18n.T("sessions.botTroubleRestored")
	case "delete_failed":
		return i18n.T("sessions.botTroubleDelete")
	default:
		return i18n.T("sessions.botTroubleFailed")
	}
}

func botPose(t bridge.TaskRow, look Look) BotPose {
	kind := ""
	if t.RowStatus != nil {
		kind = t.RowStatus.Kind
	}
	mood := botMood(t, look)
	if mood == "waiting" {
		return BotWaiting
	}
	if kind == "attention" || look == LookPaused || look == LookError {
		if look == LookPaused {
			return BotAsleep
		}
		return BotFailed
	}
	if t.Status == "error" && mood == "idle" {
		return BotFailed
	}
	switch mood {
	case "working":
		return BotWorking
	case "done":
		return BotDone
	default:
		return BotIdle
	}
}

func botLineOf(t bridge.TaskRow, look Look) BotLine {
	mood := botMood(t, look)
	base := BotLine{Trouble: botTrouble(t), Unread: botUnread(t)}
	switch mood {
	case "waiting":
		base.Kind, base.Text = "waiting", i18n.T("sessions.botWaiting")
		return base
	case "working":
		base.Kind, base.Text = "working", i18n.T("sessions.botWorking")
		return base
	}
	said := ""
	from := ""
	if t.BotSaid != nil {
		said, from = strings.TrimSpace(t.BotSaid.Text), t.BotSaid.From
	}
	if said == "" {
		base.Kind = "none"
		return base
	}
	base.Kind = "said"
	if from == "you" {
		base.Text = strings.ReplaceAll(i18n.T("sessions.botSaidYou"), "{text}", said)
	} else {
		base.Text = said
	}
	return base
}
