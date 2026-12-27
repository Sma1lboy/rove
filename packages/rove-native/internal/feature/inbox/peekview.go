package inbox

import (
	"fmt"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/avatar"
	"rove-native/internal/gateask"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func (m *Model) peekBody(card Card, peek Peek) {
	ui.Column().Key("inbox-peek-body:"+card.Key).Style(s.Width(s.Fill), s.Padding(4, 8, 12, 36), s.Gap(8)).Children(func() {
		m.handoff(card.Task)
		switch peek.Mode {
		case peekMessage:
			m.messagePeek(card)
		case peekOwed:
			m.owed(peek)
			m.tailBox()
			m.openButton(card)
		case peekGate:
			m.gate(peek)
		default:
			m.tailBox()
			switch peek.Mode {
			case peekMenu:
				m.menuKeys(card, peek)
			case peekReadonly:
				m.openButton(card)
			default:
				key := "reply:" + peek.TaskID + "/" + peek.TabID
				keep := func(text string) { m.reg.SetTabDraft(m.app, peek.TaskID, peek.TabID, text) }
				m.replyForm(replyDraftKey(peek.TaskID, peek.TabID), key, true, keep, func(text string) {
					m.sendReply(card, peek, text)
				})
			}
		}
	})
}

func (m *Model) openButton(card Card) {
	ui.Row().Children(func() {
		kit.Link(m.app, "inbox-open:"+card.Key, tr("inbox.openTab"), func() { m.jump(card) })
	})
}

func (m *Model) handoff(task *state.Task) {
	summary := ""
	if task.Report != nil {
		for _, line := range strings.Split(task.Report.Summary, "\n") {
			if summary = strings.TrimSpace(line); summary != "" {
				break
			}
		}
	}
	added, deleted, files := 0, 0, 0
	if task.PR != nil {
		added, deleted = task.PR.Additions, task.PR.Deletions
	}
	if added+deleted == 0 && task.Changes != nil && !task.Changes.Unreadable {
		files = task.Changes.Added + task.Changes.Deleted
	}
	if summary == "" && added+deleted+files == 0 {
		return
	}
	sz := kit.Type(m.app)
	label := i18n.T("inbox.changed")
	if summary != "" {
		label = i18n.T("inbox.delivered")
	}
	stat := func(text string, color func() s.Color) {
		ui.Text(text).Style(s.FontSize(sz.Meta), s.NoShrink(true), s.TextColor(color))
	}
	ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Start)).Children(func() {
		stat(label, func() s.Color { return m.pal().Subtle })
		ui.Text(summary).Style(s.FontSize(sz.Meta), s.Grow(1), s.MinWidth(0), s.Wrap(true), s.MaxLines(2),
			s.TextColor(func() s.Color { return m.pal().Ink }))
		if added > 0 {
			stat(fmt.Sprintf("+%d", added), func() s.Color { return m.pal().DiffAdded })
		}
		if deleted > 0 {
			stat(fmt.Sprintf("−%d", deleted), func() s.Color { return m.pal().DiffRemoved })
		}
		if files == 1 {
			stat(i18n.T("inbox.oneFile"), func() s.Color { return m.pal().Subtle })
		} else if files > 1 {
			stat(fmt.Sprintf(i18n.T("inbox.files"), files), func() s.Color { return m.pal().Subtle })
		}
	})
}

func (m *Model) tailBox() {
	ui.DynamicOn(func() tailState { return m.tail.Get() }, func(tail tailState) {
		text := tail.text
		switch {
		case tail.state == tailUnloaded:
			text = "…"
		case tail.state == tailBroken:
			text = i18n.T("inbox.outputUnreadable")
		case text == "":
			text = i18n.T("inbox.noOutput")
		}
		ui.ScrollView().Key("inbox-tail").FollowEnd().Style(
			s.MaxHeight(240), s.Width(s.Fill), s.Padding(8, 12), s.Radius(8),
			s.Background(func() s.Color { return m.pal().Inset }),
		).Children(func() {
			ui.Text(text).Selectable().Style(
				s.Font(theme.MonoFont), s.FontSize(kit.Type(m.app).Mono), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
				s.TextColor(func() s.Color { return m.pal().Muted }),
			)
		})
	})
}

func (m *Model) menuKeys(card Card, peek Peek) {
	busy := func() bool { return m.busy.Get()["press:"+peek.TaskID+"/"+peek.TabID] }
	ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
		for _, key := range [][2]string{{"1", "1"}, {"2", "2"}, {"3", "3"}, {"4", "4"}, {i18n.T("inbox.menuEnter"), "\r"}} {
			label, data := key[0], key[1]
			kit.Button(m.app, kit.ButtonProps{Key: "inbox-menu-" + label, Label: kit.Fixed(label), Disabled: busy, OnClick: func() { m.press(peek, data) }})
		}
		ui.Box().Style(s.Grow(1))
		kit.Link(m.app, "inbox-open:"+card.Key, tr("inbox.openTab"), func() { m.jump(card) })
	})
}

func (m *Model) owed(peek Peek) {
	if len(peek.Gates) == 0 {
		return
	}
	gate := peek.Gates[0]
	answer := ""
	if gate.Answer != nil {
		answer = gate.Answer.Text
		if gate.Answer.Option != "" {
			answer = gateask.OptionLabel(gate.Options, gate.Answer.Option)
		}
	}
	gateask.Question(m.app, "inbox-owed:"+gate.ID, gate.Question, kit.Type(m.app).Title, nil)
	gateask.Context(m.app, gate.Context)
	busy := func() bool { return m.busy.Get()["resend:"+gate.ID] }
	gateask.Owed(m.app, gateask.OwedProps{Key: "inbox-owed:" + gate.ID, Answer: answer, Unsure: gate.Unsure, Busy: busy,
		Resend: func() { m.resend(gate.ID) }})
}

func (m *Model) gate(peek Peek) {
	skipped, answered := m.skipped.Get(), m.answered.Get()
	var gates []state.Gate
	var skippable []string
	for _, g := range peek.Gates {
		if skipped[g.ID] {
			continue
		}
		gates = append(gates, g)
		if _, done := answered[g.ID]; !done && !g.Held {
			skippable = append(skippable, g.ID)
		}
	}
	if len(gates) == 0 {
		return
	}
	at := -1
	for i, g := range gates {
		if g.ID == m.step.Get() {
			at = i
		}
	}
	for i := 0; at < 0 && i < len(gates); i++ {
		if _, done := answered[gates[i].ID]; !done {
			at = i
		}
	}
	at = max(at, 0)
	gate := gates[at]
	answer, done := answered[gate.ID]
	busy := func() bool { return m.busy.Get()["gate:"+gate.ID] }
	gateask.Steps(m.app, gateask.StepsProps{
		Key: "inbox-gate:" + peek.TaskID, Count: len(gates), Busy: busy,
		Current: func() int { return at },
		Done:    func(i int) bool { _, ok := answered[gates[i].ID]; return ok },
		OnPick:  func(i int) { m.step.Set(gates[i].ID) },
	})
	var skip func()
	if !done && len(skippable) > 0 {
		skip = func() { m.skip(skippable) }
	}
	gateask.Question(m.app, "inbox-gate:"+gate.ID, gate.Question, kit.Type(m.app).Title, skip)
	gateask.Context(m.app, gate.Context)
	m.gateFace(gate, done || busy())
	m.tailBox()
	if done && m.chosen.Get()[gate.ID] == "" {
		gateask.Answered(m.app, answer)
		return
	}
	gateask.Choices(m.app, gateask.ChoicesProps{
		Key: "inbox-option:" + gate.ID, Options: gate.Options, Recommended: gate.Recommended,
		Chosen: func() string { return m.chosen.Get()[gate.ID] }, Busy: busy, Size: kit.Type(m.app).Body,
		OnPick: func(key string) { m.answer(gate, key, "") },
	})
	m.replyForm(gateDraftKey(gate.ID), "gate:"+gate.ID, false, nil, func(text string) { m.answer(gate, "", text) })
}

func (m *Model) gateFace(gate state.Gate, locked bool) {
	look, ok := m.gateLook(gate)
	if !ok {
		return
	}
	editing := !locked && m.faceOpen.Get() == gate.ID
	ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
		avatar.View(avatar.Props{Look: look, Size: 40, Still: true, Ring: m.pal().Sidebar})
		if !locked {
			kit.Link(m.app, "inbox-face:"+gate.ID, tr("gate.faceEdit"), func() {
				if editing {
					m.faceOpen.Set("")
					return
				}
				m.faceOpen.Set(gate.ID)
			})
		}
	})
	if editing {
		avatar.LookPicker(m.pal(), "", look, func(next avatar.Look) {
			m.picked[gate.ID] = next
			m.looks.Update(func(v int) int { return v + 1 })
		}, kit.Type(m.app))
	}
}

func (m *Model) replyForm(draftKey, busyKey string, focus bool, keep, submit func(string)) {
	sig := m.draft(draftKey)
	busy := func() bool { return m.busy.Get()[busyKey] }
	empty := func() bool { return strings.TrimSpace(sig.Get()) == "" }
	send := func() {
		if text := strings.TrimSpace(sig.Peek()); text != "" && !m.busy.Peek()[busyKey] {
			submit(text)
		}
	}
	placeholder := func() string { return i18n.T("inbox.replyPlaceholder") }
	ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.End)).Children(func() {
		var field *ui.TextAreaElement
		field = ui.TextArea(sig)
		field.Lines(1, 6).Placeholder(placeholder).OnTextKey(func(k ui.TextKey) bool {
			if !field.Valid() || field.Composing() || k.Key != ui.KeyEnter {
				return false
			}
			if k.Mods == ui.Shift {
				start, end := field.TextSelection()
				field.ReplaceText(start, end, "\n")
				return true
			}
			if k.Mods != 0 {
				return false
			}
			send()
			return true
		}).Style(
			s.Grow(1), s.MinWidth(0), s.Padding(8, 12), s.Radius(8), s.FontSize(kit.Type(m.app).Body), s.LineHeight(theme.BodyLineHeight),
			s.TextColor(func() s.Color { return m.pal().Ink }),
			s.Background(func() s.Color { return m.pal().Inset }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return m.pal().Line }),
			s.PlaceholderColor(func() s.Color { return m.pal().Subtle }),
		).Key("inbox-reply:" + draftKey).Label(placeholder)
		if keep != nil {
			field.OnChange(func() { keep(sig.Peek()) })
		}
		if focus {
			field.AutoFocus()
			m.field = field
		}
		label := func() string { return i18n.T("inbox.send") }
		ui.Button("").Key("inbox-send:"+draftKey).Label(label).Tooltip(label).
			Disabled(func() bool { return empty() || busy() }).OnClick(send).Style(
			s.Width(32), s.Height(32), s.Padding(0), s.Radius(999), s.NoShrink(true), s.BorderWidth(0),
			s.Align(s.Center), s.Justify(s.Center),
			s.Background(func() s.Color {
				if empty() || busy() {
					return m.pal().Inset
				}
				return m.pal().Accent
			}),
		).Children(func() {
			icons.Icon("arrow-up").Style(s.Width(16), s.Height(16), s.TextColor(func() s.Color {
				if empty() || busy() {
					return m.pal().Subtle
				}
				return m.pal().Paper
			}))
		})
	})
}

func (m *Model) messagePeek(card Card) {
	msg := m.message.Get()
	sz := kit.Type(m.app)
	text := msg.body
	switch {
	case msg.broken:
		text = i18n.T("inbox.messageUnreadable")
	case text == "":
		text = "…"
	}
	ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
		ui.Text(msg.from).Style(s.FontSize(sz.Body), s.FontWeight(s.Medium), s.Grow(1), s.MinWidth(0), s.SingleLine(true),
			s.TextColor(func() s.Color { return m.pal().Ink }))
		kit.Button(m.app, kit.ButtonProps{Key: "inbox-to-agent:" + card.Key, Label: tr("inbox.toAgent"),
			Disabled: func() bool { return m.busy.Get()["toAgent:"+card.TaskID] }, OnClick: func() { m.toAgent(card.TaskID) }})
	})
	ui.Text(text).Selectable().Style(s.FontSize(sz.Body), s.LineHeight(1.5), s.Wrap(true),
		s.TextColor(func() s.Color { return m.pal().Ink }))
}
