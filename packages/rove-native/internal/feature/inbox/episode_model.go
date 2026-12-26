package inbox

import (
	"context"
	"fmt"
	"time"

	"rove-native/internal/i18n"
)

func (m *Model) EpisodeSync(ctx context.Context, row Attention, action string) error {
	if action == "read" && !row.Unread {
		return nil
	}
	if (row.GateID != "" || row.State == "decision_needed") && action != "read" {
		return nil
	}
	args := map[string]any{"action": action, "at": row.At, "taskId": row.TaskID}
	if row.GateID != "" {
		args["gateId"] = row.GateID
	} else if row.EpisodeKey != "" {
		args["key"] = row.EpisodeKey
	}
	return m.do(ctx, "attention.update", args, nil)
}

func (m *Model) episodeAsync(row Attention, action string) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		err := m.EpisodeSync(ctx, row, action)
		if err != nil {
			m.toast("error", errorText(err))
		}
	}()
}

func episodeID(card Card) string {
	return fmt.Sprintf("%s@%v", card.Key, card.At)
}

func (m *Model) HandleAll(cards []Card) {
	clearable := make([]Card, 0, len(cards))
	for _, c := range cards {
		if c.Attention == nil || c.Attention.GateID != "" || c.Attention.State == "decision_needed" || c.Attention.Later {
			continue
		}
		clearable = append(clearable, c)
	}
	if len(clearable) == 0 {
		return
	}
	if m.heldCancel != nil {
		m.heldCancel()
		m.heldCancel = nil
		m.settleHeld()
	}
	m.handleSeq++
	token := m.handleSeq
	m.heldToken = token
	m.heldCards = clearable
	for _, c := range clearable {
		m.setFlag(m.Handled, episodeID(c), true)
	}
	msg := fmt.Sprintf(i18n.Peek("inbox.ackedAll"), len(clearable))
	m.toastActionNow("success", msg, i18n.Peek("inbox.undo"), func() { m.UndoHandleAll(token) }, "inbox-handle-all", handleAllDelay)
	m.heldCancel = m.clock.after(handleAllDelay, func() {
		m.post(func() {
			if m.heldToken != token {
				return
			}
			m.settleHeld()
		})
	})
}

func (m *Model) UndoHandleAll(token int) {
	m.post(func() {
		if m.heldToken != token {
			return
		}
		if m.heldCancel != nil {
			m.heldCancel()
			m.heldCancel = nil
		}
		cards := m.heldCards
		m.heldCards = nil
		for _, c := range cards {
			m.setFlag(m.Handled, episodeID(c), false)
		}
	})
}

func (m *Model) settleHeld() {
	if m.ctx != nil {
		m.ctx.CloseToast("inbox-handle-all")
	}
	cards := m.heldCards
	m.heldCards = nil
	if m.heldCancel != nil {
		m.heldCancel()
		m.heldCancel = nil
	}
	if len(cards) == 0 {
		return
	}
	run := func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		var failed []Card
		for _, c := range cards {
			if c.Attention == nil {
				continue
			}
			if err := m.EpisodeSync(ctx, *c.Attention, "handle"); err != nil {
				failed = append(failed, c)
			}
		}
		if len(failed) == 0 {
			return
		}
		m.post(func() {
			for _, c := range failed {
				m.setFlag(m.Handled, episodeID(c), false)
			}
			m.toast("error", fmt.Sprintf(i18n.Peek("inbox.ackFailed"), len(failed)))
		})
	}
	if m.inline {
		run()
		return
	}
	go run()
}

func (m *Model) IsHandled(card Card) bool {
	return m.Handled.Peek()[episodeID(card)]
}

func (m *Model) SideCard(card Card, action string) {
	m.episodeAsync(*card.Attention, action)
}

func (m *Model) MarkCard(card Card, action string) {
	if card.Attention == nil {
		return
	}
	if action == "laterOrRestore" {
		if card.Attention.Later {
			action = "restore"
		} else {
			action = "later"
		}
	}
	if action == "handle" && card.Attention.GateID != "" {
		m.toast("info", i18n.Peek("inbox.answerFirst"))
		return
	}
	if card.Attention.GateID != "" || card.Attention.State == "decision_needed" {
		m.toast("info", i18n.Peek("inbox.answerFirst"))
		return
	}
	if m.Open.Peek() == card.Key {
		m.ClosePeek()
	}
	m.episodeAsync(*card.Attention, action)
}
