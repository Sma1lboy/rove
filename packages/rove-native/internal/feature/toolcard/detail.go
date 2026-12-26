package toolcard

import (
	"bytes"
	"encoding/json"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/editor"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type rowState uint8

const (
	rowDone rowState = iota
	rowRunning
	rowWaiting
	rowFailed
	rowDeclined
)

type colorRole uint8

const (
	roleSubtle colorRole = iota
	roleAccent
	roleWarning
	roleError
)

func roleColor(p theme.Palette, r colorRole) s.Color {
	switch r {
	case roleAccent:
		return p.Accent
	case roleWarning:
		return p.Warning
	case roleError:
		return p.Error
	}
	return p.Subtle
}

type status struct {
	state rowState
	text  string
	role  colorRole
}

func statusOf(t feature.ToolData, info toolInfo) status {
	if info.kind == kindAsk {
		outcome := askOutcomeOf(t.Output)
		if t.Running {
			return status{rowWaiting, i18n.Peek("toolcard.waiting"), roleWarning}
		}
		if outcome == askSaid && (t.Declined || t.Failed) {
			msg := i18n.Peek("toolcard.said")
			if len(askedAnswers(t.Output)) > 0 {
				msg = i18n.Peek("toolcard.saidRest")
			}
			return status{rowDeclined, msg, roleSubtle}
		}
		if t.Declined {
			switch outcome {
			case askSkipped:
				return status{rowDeclined, i18n.Peek("toolcard.skipped"), roleSubtle}
			case askHeld, askApprovalHeld:
				return status{rowDeclined, i18n.Peek("toolcard.keptOpen"), roleSubtle}
			}
			return status{rowDeclined, i18n.Peek("toolcard.noAnswer"), roleSubtle}
		}
		if t.Failed {
			return status{rowFailed, i18n.Peek("toolcard.askFailed"), roleError}
		}
		return status{rowDone, "", roleSubtle}
	}
	if t.Declined {
		return status{rowDeclined, i18n.Peek("toolcard.declined"), roleSubtle}
	}
	if t.Failed {
		return status{rowFailed, i18n.Peek("toolcard.failed"), roleError}
	}
	if t.Running {
		return status{rowRunning, i18n.Peek("toolcard.running"), roleAccent}
	}
	return status{rowDone, "", roleSubtle}
}

func accessibleLabel(info toolInfo, st status) string {
	parts := []string{info.label}
	if info.summary != "" {
		parts = append(parts, info.summary)
	}
	if st.text != "" && st.state != rowRunning {
		parts = append(parts, st.text)
	}
	return strings.Join(parts, " ")
}

func rowAttrs(app *state.App, hovered *ui.Signal[bool]) s.Attr {
	return s.Of(
		s.Width(s.Fill), s.MinHeight(28),
		s.Radius(8), s.Gap(8), s.Align(s.Center), s.NoWrap(true),
		s.Background(func() s.Color {
			if hovered != nil && hovered.Get() {
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
		s.Pressed(s.Background(s.Palette.SurfacePressed)),
	)
}

func view(app *state.App, t feature.ToolData) {
	info := describe(t)
	st := statusOf(t, info)
	if !info.detail {
		ui.Row().Key("tool:" + t.CallID).Style(rowAttrs(app, nil)).
			Label(accessibleLabel(info, st)).Tooltip(info.tip).
			Children(func() { rowBody(app, nil, nil, t, info, st) })
		return
	}
	cs := cardFor(app, t.CallID)
	hovered := ui.NewSignal(false)
	ui.Watch(cs.open.Get, func(open, prev bool) {
		if open == prev {
			return
		}
		if !open {
			cs.clear()
		}
		if app.HoldPlace != nil {
			app.HoldPlace()
		}
	})
	co := ui.CollapsibleBase(cs.open)
	co.Trigger.Key("tool:"+t.CallID).Label(accessibleLabel(info, st)).Tooltip(info.tip).
		OnHover(hovered.Set).
		Style(rowAttrs(app, hovered), s.Cursor(s.CursorPointer)).
		Children(func() { rowBody(app, hovered, cs.open, t, info, st) })
	co.Panel(func(panel ui.Element) { detailBody(panel, app, cs, t, info) })
}

func hoverColor(hovered *ui.Signal[bool], rest, hover s.Color) s.Color {
	if hovered != nil && hovered.Get() {
		return hover
	}
	return rest
}

func rowBody(app *state.App, hovered, open *ui.Signal[bool], t feature.ToolData, info toolInfo, st status) {
	ui.Row().Style(
		s.Width(16), s.Height(16), s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center),
	).Children(func() {
		ui.Show(func() bool { return info.detail && hovered != nil && hovered.Get() }, func() {
			icons.Icon("chevron-right").Style(
				s.Width(13), s.Height(13),
				s.TextColor(func() s.Color {
					p := app.Palette.Get()
					if st.state == rowFailed {
						return p.Error
					}
					return p.Ink
				}),
				s.Dynamic(func() s.Attr {
					if open != nil && open.Get() {
						return s.Rotate(90)
					}
					return s.Attr{}
				}),
			)
		}, func() {
			switch st.state {
			case rowRunning:
				runningDots(app)
			case rowWaiting:
				ui.Spinner().Style(
					s.Width(12), s.Height(12),
					s.TextColor(func() s.Color { return roleColor(app.Palette.Get(), st.role) }),
				)
			default:
				ui.Box().Style(
					s.Width(6), s.Height(6), s.Radius(3),
					s.Background(func() s.Color {
						p := app.Palette.Get()
						if st.state == rowFailed {
							return p.Error
						}
						return p.LineActive
					}),
				)
			}
		})
	})
	nameAttrs := []s.Attr{
		s.Font("monospace"), s.FontSize(metaSize(app)), s.SingleLine(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
	}
	if info.summary == "" {
		nameAttrs = append(nameAttrs, s.Grow(1), s.MinWidth(0))
	} else {
		nameAttrs = append(nameAttrs, s.NoShrink(true))
	}
	ui.Text(info.label).Style(nameAttrs...)
	if info.summary != "" {
		ui.Text(info.summary).Style(
			s.Font("monospace"), s.FontSize(metaSize(app)), s.Grow(1), s.MinWidth(0), s.SingleLine(true),
			s.TextColor(func() s.Color {
				p := app.Palette.Get()
				return hoverColor(hovered, p.Subtle, p.Ink)
			}),
		)
	}
	if st.state == rowRunning {
		if started, ok := parseToolTime(t.At); ok {
			now := ui.NewSignal(time.Now())
			stop := repeatAfter(app, time.Second, func() { now.Set(time.Now()) })
			ui.OnCleanup(stop)
			ui.Text(func() string { return toolRunFor(now.Get().Sub(started)) }).Style(
				s.Font("monospace"), s.FontSize(metaSize(app)), s.SingleLine(true), s.NoShrink(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		}
	}
	if st.text != "" && st.state != rowRunning {
		ui.Text(st.text).Style(
			s.Font("monospace"), s.FontSize(metaSize(app)), s.SingleLine(true), s.NoShrink(true),
			s.TextColor(func() s.Color { return roleColor(app.Palette.Get(), st.role) }),
		)
	}
}

func repeatAfter(app *state.App, delay time.Duration, fn func()) func() {
	c := ui.Current()
	if c == nil {
		return func() {}
	}
	var cancel func()
	var arm func()
	arm = func() {
		cancel = c.After(delay, func() {
			fn()
			arm()
		})
	}
	arm()
	return func() {
		if cancel != nil {
			cancel()
		}
	}
}

func parseToolTime(raw string) (time.Time, bool) {
	if raw == "" {
		return time.Time{}, false
	}
	ts, err := time.Parse(time.RFC3339Nano, raw)
	if err != nil {
		ts, err = time.Parse(time.RFC3339, raw)
	}
	if err != nil {
		return time.Time{}, false
	}
	return ts, true
}

func toolRunFor(d time.Duration) string {
	secs := int(d / time.Second)
	if secs < 1 {
		secs = 1
	}
	if secs < 60 {
		return fmt.Sprintf("%ds", secs)
	}
	return fmt.Sprintf("%dm %02ds", secs/60, secs%60)
}

func runningDots(app *state.App) {
	phase := ui.NewSignal(0)
	stop := repeatAfter(app, 120*time.Millisecond, func() { phase.Set((phase.Peek() + 1) % 3) })
	ui.OnCleanup(stop)
	ui.Row().Style(s.Width(14), s.Height(12), s.Gap(2), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
		for i := range 3 {
			idx := i
			ui.Box().Style(
				s.Width(3), s.Height(3), s.Radius(999),
				s.Background(func() s.Color { return app.Palette.Get().Accent }),
				s.Opacity(func() float32 {
					if phase.Get() == idx {
						return 1
					}
					return 0.3
				}),
			)
		}
	})
}

func detailBody(panel ui.Element, app *state.App, cs *cardState, t feature.ToolData, info toolInfo) {
	panel.Style(s.Width(s.Fill), s.Padding(4, 0, 4, 24), s.Gap(4))
	panel.Children(func() {
		ui.Watch(app.Palette.Get, func(p, prev theme.Palette) {
			if p != prev {
				applyPalette(cs, p)
			}
		})
		switch info.kind {
		case kindBash:
			bashDetail(app, cs, t, info)
		case kindRead:
			outputBox(app, cs, t, info)
		case kindWrite:
			writeDetail(app, cs, t, info)
		case kindEdit:
			editDetail(app, cs, t, info)
		case kindTodo:
			todoDetail(app, cs, t, info)
		case kindAgent:
			agentDetail(app, cs, t, info)
		case kindAsk:
			askDetail(app, cs, t, info)
		case kindMcp:
			mcpDetail(app, cs, t, info)
		default:
			outputBox(app, cs, t, info)
		}
	})
}

const (
	detailBoxLines  = 13
	detailLineWidth = 17.5
)

func detailBoxStyle(app *state.App, maxHeight float32) s.Attr {
	return s.Of(
		s.Width(s.Fill), s.MaxHeight(maxHeight), s.Overflow(s.Scroll),
		s.Padding(8), s.Radius(6), s.BorderWidth(1),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
	)
}

func codeBox(app *state.App, cs *cardState, slot, text, label string) {
	if strings.TrimSpace(text) == "" {
		return
	}
	st := textFor(cs, slot, app.Palette.Peek(), textOpts{
		Text: text, LineNumbers: editor.LineNumbersOff, Label: label,
	})
	ui.Box().KeepScrollbars(true).Style(detailBoxStyle(app, detailBoxLines*detailLineWidth+18)).Children(func() {
		editor.View(st).Style(s.Width(s.Fill))
	})
}

func diffBox(app *state.App, cs *cardState, slot string, spec diffSpec) {
	d := diffFor(cs, slot, app.Palette.Peek(), spec)
	ui.Box().KeepScrollbars(true).Style(detailBoxStyle(app, detailBoxLines*detailLineWidth+18)).Children(func() {
		editor.DiffView(d).Style(s.Width(s.Fill))
	})
}

func sectionLabel(app *state.App, text string) {
	ui.Text(text).Style(
		s.PaddingTop(4), s.FontSize(metaSize(app)), s.FontWeight(s.Medium),
		s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
	)
}

func caption(app *state.App, text string) {
	ui.Text(text).Style(
		s.Font("monospace"), s.FontSize(metaSize(app)), s.SingleLine(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
	)
}

func outputBox(app *state.App, cs *cardState, t feature.ToolData, info toolInfo) {
	out := cleanOutput(t)
	if strings.TrimSpace(out) == "" {
		return
	}
	lines := strings.Split(strings.TrimRight(out, "\n"), "\n")
	if len(lines) <= 8 {
		codeBox(app, cs, "out", out, i18n.Peek("toolcard.outputLabel"))
		return
	}
	expanded := ui.NewSignal(false)
	more := len(lines) - 8
	ui.Column().Style(s.Width(s.Fill), s.Gap(4)).Children(func() {
		ui.Show(func() bool { return !expanded.Get() }, func() {
			ui.Text(fmt.Sprintf(i18n.Peek("toolcard.moreLines"), more)).Style(
				s.Font("monospace"), s.FontSize(metaSize(app)),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
			codeBox(app, cs, "out-tail", strings.Join(lines[more:], "\n"), i18n.Peek("toolcard.outputLabel"))
		}, func() {
			codeBox(app, cs, "out", out, i18n.Peek("toolcard.outputLabel"))
		})
		label := func() string {
			if expanded.Get() {
				return i18n.Peek("toolcard.collapseLines")
			}
			return fmt.Sprintf(i18n.Peek("toolcard.showAllLines"), len(lines))
		}
		ui.Button("").Key("toolcard-output-toggle:"+t.CallID).Label(label).
			OnClick(func() { expanded.Set(!expanded.Get()) }).
			Style(s.Height(24), s.Padding(0, 8), s.Radius(6), s.Align(s.Center)).
			Children(func() {
				ui.Text(label).Style(
					s.FontSize(metaSize(app)),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			})
	})
}

func bashDetail(app *state.App, cs *cardState, t feature.ToolData, info toolInfo) {
	cmd := str(info.obj, "command", "cmd", "commandline")
	if cmd == "" {
		cmd = info.raw
	}
	if cmd == "" {
		cmd = t.Summary
	}
	if strings.Contains(cmd, "\n") || utf8.RuneCountInString(firstLine(cmd)) > 96 {
		codeBox(app, cs, "cmd", strings.TrimRight(cmd, "\n"), i18n.Peek("toolcard.commandLabel"))
	}
	outputBox(app, cs, t, info)
}

func writeDetail(app *state.App, cs *cardState, t feature.ToolData, info toolInfo) {
	specs := diffSpecs(t, info)
	for i, spec := range specs {
		diffBox(app, cs, fmt.Sprintf("diff%d", i), spec)
	}
	if t.Failed || t.Declined || len(specs) == 0 {
		outputBox(app, cs, t, info)
	}
}

func editRawText(info toolInfo) string {
	text := str(info.obj, "input", "patch", "diff")
	if text == "" {
		text = info.raw
	}
	text = strings.TrimSpace(text)
	if text == "" || len(extractUnifiedPatch(text)) > 0 || len(parseAtEdit(text, "")) > 0 || len(parseHashline(text)) > 0 {
		return ""
	}
	return strings.TrimRight(text, "\n")
}

func editDetail(app *state.App, cs *cardState, t feature.ToolData, info toolInfo) {
	specs := diffSpecs(t, info)
	for i, spec := range specs {
		if spec.CutRange != "" {
			ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
				ui.Text("−").Style(
					s.Font("monospace"), s.FontSize(metaSize(app)),
					s.TextColor(func() s.Color { return app.Palette.Get().DiffRemoved }),
				)
				ui.Text(fmt.Sprintf(i18n.Peek("toolcard.cutLines"), spec.CutRange)).Style(
					s.Font("monospace"), s.FontSize(metaSize(app)),
					s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
			})
			continue
		}
		if spec.Caption != "" {
			caption(app, spec.Caption)
		}
		diffBox(app, cs, fmt.Sprintf("diff%d", i), spec)
	}
	if len(specs) == 0 {
		if raw := editRawText(info); raw != "" {
			codeBox(app, cs, "raw", raw, i18n.Peek("toolcard.diffLabel"))
		}
	}
	if t.Failed || t.Declined || len(specs) == 0 {
		outputBox(app, cs, t, info)
	}
}

func todoDetail(app *state.App, cs *cardState, t feature.ToolData, info toolInfo) {
	for _, item := range info.todos {
		renderTodoItem(app, item)
	}
	if len(info.todos) == 0 || t.Failed || t.Declined {
		outputBox(app, cs, t, info)
	}
}

func markSlot(fn func()) {
	ui.Row().Style(
		s.Width(14), s.Height(14), s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center),
	).Children(fn)
}

func renderTodoItem(app *state.App, item todoItem) {
	ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center)).Children(func() {
		markSlot(func() {
			switch item.Status {
			case "done":
				icons.Icon("check").Style(
					s.Width(13), s.Height(13),
					s.TextColor(func() s.Color { return app.Palette.Get().Success }),
				)
			case "active":
				ui.Box().Style(
					s.Width(7), s.Height(7), s.Radius(4),
					s.Background(func() s.Color { return app.Palette.Get().Accent }),
				)
			default:
				ui.Box().Style(
					s.Width(9), s.Height(9), s.Radius(5),
					s.BorderWidth(1.5), s.BorderColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			}
		})
		ui.Text(item.Text).Style(
			s.FontSize(metaSize(app)), s.Grow(1), s.MinWidth(0),
			s.Strikethrough(item.Status == "done"),
			s.TextColor(func() s.Color {
				p := app.Palette.Get()
				if item.Status == "active" {
					return p.Ink
				}
				return p.Muted
			}),
		)
	})
}

func agentDetail(app *state.App, cs *cardState, t feature.ToolData, info toolInfo) {
	tasks := arrayOf(info.obj, "tasks", "agents", "subtasks")
	hasInput := false
	if len(tasks) > 0 {
		hasInput = true
		if strings.TrimSpace(t.Output) != "" {
			sectionLabel(app, i18n.Peek("toolcard.inputLabel"))
		}
		for _, task := range tasks {
			text := str(task, "task", "description", "prompt", "title", "text")
			if text == "" {
				continue
			}
			ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center)).Children(func() {
				markSlot(func() {
					ui.Text("•").Style(
						s.Font("monospace"), s.FontSize(metaSize(app)),
						s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
					)
				})
				ui.Text(text).Style(
					s.FontSize(metaSize(app)), s.Grow(1), s.MinWidth(0),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
			})
		}
	} else if prompt := str(info.obj, "prompt", "description", "task", "instruction", "text"); prompt != "" {
		hasInput = true
		if strings.TrimSpace(t.Output) != "" {
			sectionLabel(app, i18n.Peek("toolcard.inputLabel"))
		}
		codeBox(app, cs, "prompt", strings.TrimRight(prompt, "\n"), i18n.Peek("toolcard.inputLabel"))
	} else if strings.TrimSpace(info.raw) != "" {
		hasInput = true
		codeBox(app, cs, "prompt", strings.TrimRight(info.raw, "\n"), i18n.Peek("toolcard.inputLabel"))
	}
	if hasInput && strings.TrimSpace(cleanOutput(t)) != "" {
		sectionLabel(app, i18n.Peek("toolcard.outputLabel"))
	}
	outputBox(app, cs, t, info)
}

func askNote(t feature.ToolData, outcome askOutcome, answers map[string]string) string {
	switch outcome {
	case askSaid:
		if len(answers) > 0 {
			return i18n.Peek("toolcard.saidRest")
		}
		return i18n.Peek("toolcard.said")
	case askHeld, askApprovalHeld:
		return i18n.Peek("toolcard.keptOpen")
	case askSkipped:
		return i18n.Peek("toolcard.skipped")
	}
	if len(answers) > 0 {
		return ""
	}
	if t.Declined {
		return i18n.Peek("toolcard.noAnswer")
	}
	if t.Failed {
		return i18n.Peek("toolcard.askFailed")
	}
	return ""
}

func askDetail(app *state.App, cs *cardState, t feature.ToolData, info toolInfo) {
	answers := askedAnswers(t.Output)
	outcome := askOutcomeOf(t.Output)
	note := askNote(t, outcome, answers)
	var blocks []string
	for _, q := range info.questions {
		text := q.Question
		if text == "" {
			text = q.Header
		}
		var lines []string
		if text != "" {
			lines = append(lines, text)
		}
		if ans, ok := answers[q.Question]; ok && strings.TrimSpace(ans) != "" {
			lines = append(lines, "→ "+ans)
		} else {
			if note != "" && !t.Running {
				lines = append(lines, "→ "+note)
			} else if t.Running {
				for _, opt := range q.Options {
					line := "  · " + opt.Label
					if opt.Detail != "" {
						line += " — " + opt.Detail
					}
					lines = append(lines, line)
				}
			}
		}
		if len(lines) > 0 {
			blocks = append(blocks, strings.Join(lines, "\n"))
		}
	}
	if len(info.questions) == 0 && note != "" {
		blocks = append(blocks, note)
	}
	if len(blocks) > 0 {
		codeBox(app, cs, "ask", strings.Join(blocks, "\n\n"), info.label)
	} else if len(info.questions) == 0 {
		outputBox(app, cs, t, info)
	}
	if t.Failed && !t.Declined && outcome == askOpen {
		outputBox(app, cs, t, info)
	}
}

func mcpDetail(app *state.App, cs *cardState, t feature.ToolData, info toolInfo) {
	input := prettyInput(t.Input)
	if input != "" {
		sectionLabel(app, i18n.Peek("toolcard.inputLabel"))
		codeBox(app, cs, "in", input, i18n.Peek("toolcard.inputLabel"))
	}
	if out := cleanOutput(t); strings.TrimSpace(out) != "" {
		if input != "" {
			sectionLabel(app, i18n.Peek("toolcard.outputLabel"))
		}
		outputBox(app, cs, t, info)
	}
}

func prettyInput(raw json.RawMessage) string {
	if len(raw) == 0 {
		return ""
	}
	var b bytes.Buffer
	if json.Indent(&b, raw, "", "  ") == nil {
		text := strings.TrimSpace(b.String())
		if text == "" || text == "{}" || text == "null" || text == "[]" || text == `""` {
			return ""
		}
		return text
	}
	var text string
	if json.Unmarshal(raw, &text) == nil {
		return strings.TrimSpace(text)
	}
	return strings.TrimSpace(string(raw))
}
