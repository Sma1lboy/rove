package chat

import (
	"fmt"
	"regexp"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/markdown"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
)

var (
	scrEscape    = strings.NewReplacer(`\`, `\\`, "`", "\\`", "*", `\*`, "_", `\_`, "[", `\[`, "<", `\<`, "~", `\~`, "|", `\|`, "#", `\#`)
	scrThought   = regexp.MustCompile(`(?i)thought`)
	scrSkipCount = regexp.MustCompile(`(?i)thought for|failed`)
	scrDigits    = regexp.MustCompile(`\d+`)
)

func scrMarkInline(inline []scrInline) string {
	var b strings.Builder
	for _, piece := range inline {
		text := strings.TrimSpace(piece.Text)
		lead := piece.Text[:len(piece.Text)-len(strings.TrimLeft(piece.Text, " "))]
		tail := piece.Text[len(strings.TrimRight(piece.Text, " ")):]
		switch {
		case text == "":
			b.WriteString(piece.Text)
		case piece.Code:
			b.WriteString(lead + "`" + text + "`" + tail)
		case piece.Bold:
			b.WriteString(lead + "**" + scrEscape.Replace(text) + "**" + tail)
		default:
			b.WriteString(scrEscape.Replace(piece.Text))
		}
	}
	return b.String()
}

// scrMarkdown turns the screen's parts back into markdown, so a reply on
// screen is drawn by the same renderer as a saved one.
func scrMarkdown(parts []scrPart) string {
	var b strings.Builder
	for i, part := range parts {
		if i > 0 {
			b.WriteString("\n")
			if part.Kind != "item" || parts[i-1].Kind != "item" {
				b.WriteString("\n")
			}
		}
		switch part.Kind {
		case "quote":
			b.WriteString("> " + scrMarkInline(part.Inline))
		case "item":
			marker := strings.Replace(part.Marker, "•", "-", 1)
			b.WriteString(strings.Repeat("   ", part.Depth) + marker + " " + scrMarkInline(part.Inline))
		case "code":
			b.WriteString("```\n" + strings.Join(part.Lines, "\n") + "\n```")
		case "table":
			for y, row := range part.Rows {
				for _, cell := range row {
					b.WriteString("| " + scrMarkInline(cell) + " ")
				}
				b.WriteString("|\n")
				if y == 0 {
					b.WriteString(strings.Repeat("| --- ", len(row)) + "|\n")
				}
			}
		default:
			b.WriteString(scrMarkInline(part.Inline))
		}
	}
	return b.String()
}

type scrDetail struct {
	thoughts []string
	tools    []Tool
}

func scrNoteCount(text string) int {
	count := 0
	for _, clause := range strings.FieldsFunc(text, func(r rune) bool { return r == ',' || r == '·' }) {
		if scrSkipCount.MatchString(clause) || strings.TrimSpace(clause) == "" {
			continue
		}
		n := 1
		if d := scrDigits.FindString(clause); d != "" {
			fmt.Sscan(d, &n)
		}
		count += n
	}
	return count
}

// scrNoteDetails finds, for each "Read 2 files" note on screen, the saved
// thoughts and tool calls it stands for.
func scrNoteDetails(entries []*Entry, blocks []scrBlock) map[int]scrDetail {
	out := map[int]scrDetail{}
	anchors := make([]*Entry, len(blocks))
	for i, block := range blocks {
		if scrWhole(block) {
			anchors[i] = scrSaved(entries, block)
		}
	}
	for b := 0; b < len(blocks); {
		if anchors[b] == nil {
			b++
			continue
		}
		lo, end := anchors[b].Index, b+1
		for end < len(blocks) && anchors[end] == nil {
			end++
		}
		hi := int(^uint(0) >> 1)
		if end < len(blocks) {
			hi = anchors[end].Index
		}
		var tools []Tool
		var thoughts []string
		for _, e := range entries {
			if e.Index > lo && e.Index < hi {
				tools = append(tools, e.Tools.Peek()...)
				if t := e.Thought.Peek(); t != "" {
					thoughts = append(thoughts, t)
				}
			}
		}
		var notes []int
		for i := b + 1; i < end; i++ {
			if blocks[i].Kind == "note" {
				notes = append(notes, i)
			}
		}
		at := 0
		for i := b + 1; i < end; i++ {
			block := blocks[i]
			if block.Kind == "tool" {
				at++
			}
			if block.Kind != "note" {
				continue
			}
			take := scrNoteCount(block.Text)
			if i == notes[len(notes)-1] {
				later := 0
				for _, next := range blocks[i+1 : end] {
					if next.Kind == "tool" {
						later++
					}
				}
				take = max(0, len(tools)-at-later)
			}
			d := scrDetail{tools: tools[min(at, len(tools)):min(at+take, len(tools))]}
			if i == notes[0] && scrThought.MatchString(block.Text) {
				d.thoughts = thoughts
			}
			if len(d.tools) > 0 || len(d.thoughts) > 0 {
				out[i] = d
			}
			at += take
		}
		b = end
	}
	return out
}

func screenRow(app *state.App, m *Model) {
	cur := m.current()
	if cur == nil || cur.screen.view == nil {
		return
	}
	ui.DynamicOn(func() string { return cur.screen.view.Get().key }, func(string) {
		view := cur.screen.view.Peek()
		var blocks []scrBlock
		if view.live() {
			_, blocks = scrTail(cur.baseEntries, view.Blocks, view.Protocol == "codex")
		}
		details := scrNoteDetails(cur.baseEntries, blocks)
		ui.Column().Key("chat-screen").Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
			if view.Error != "" && !scrSaidError(cur.baseEntries, view.Error) {
				scrMono(app, view.Error, func() s.Color { return app.Palette.Get().Error })
			}
			for i, block := range blocks {
				screenBlockView(app, m, block, details[i], i)
			}
			if view.Menu != nil && cur.screen.watch != nil {
				w := cur.screen.watch
				screenMenuView(app, view.Menu, func(keys string) {
					w.send(keys, func(err error) { m.toast(errorText(err)) })
				})
			}
			if view.Working && view.Menu == nil {
				label := func() string {
					if view.Status != nil && view.Status.Text != "" {
						return view.Status.Text
					}
					return i18n.T("chat.screenWorking")
				}
				ui.Row().Style(s.Gap(8), s.Align(s.Center)).Children(func() {
					dotsView(app, "chat-screen-working", label)
					ui.Text(label).Style(s.FontSize(metaSize(app)), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
				})
			}
		})
	})
}

// scrSaidError: the transcript already says it, or says the turn was stopped.
func scrSaidError(entries []*Entry, text string) bool {
	if len(entries) == 0 {
		return false
	}
	last := entries[len(entries)-1]
	return last.Marker == "interrupted" || (last.Role == "system" && last.Text.Peek() == text)
}

func scrMono(app *state.App, text string, color func() s.Color) {
	ui.Text(text).Selectable().Style(s.Font("monospace"), s.FontSize(metaSize(app)), s.LineHeight(1.45), s.Wrap(true), s.TextColor(color))
}

func screenBlockView(app *state.App, m *Model, block scrBlock, detail scrDetail, i int) {
	muted := func() s.Color { return app.Palette.Get().Muted }
	dot := func(state string) {
		if state == "running" {
			dotsView(app, fmt.Sprintf("chat-screen-dots:%d", i), func() string { return block.Name })
			return
		}
		ui.Box().Style(s.Width(6), s.Height(6), s.Radius(999), s.Shrink(0), s.Background(func() s.Color {
			if state == "failed" {
				return app.Palette.Get().Error
			}
			return app.Palette.Get().Muted
		}))
	}
	switch block.Kind {
	case "note":
		if len(detail.tools) == 0 && len(detail.thoughts) == 0 {
			ui.Row().Style(s.Gap(8), s.Align(s.Center), s.MinHeight(28)).Children(func() {
				dot("ok")
				scrMono(app, block.Text, muted)
			})
			return
		}
		open := ui.NewSignal(false)
		co := ui.CollapsibleBase(open)
		co.Trigger.Key(fmt.Sprintf("chat-screen-note:%d", i)).Label(block.Text).Style(s.Gap(8), s.Align(s.Center), s.MinHeight(28), s.Padding(0)).Children(func() {
			icons.Icon("chevron-right").Style(s.Width(13), s.Height(13), s.TextColor(muted), s.Dynamic(func() s.Attr {
				if open.Get() {
					return s.Rotate(90)
				}
				return s.Attr{}
			}))
			scrMono(app, block.Text, muted)
		})
		co.Panel(func(panel ui.Element) {
			panel.Style(s.Width(s.Fill), s.Padding(0, 0, 4, 24), s.Gap(2))
			for _, thought := range detail.thoughts {
				scrMono(app, thought, func() s.Color { return app.Palette.Get().Subtle })
			}
			for _, t := range detail.tools {
				renderToolItem(app, m, t, false)
			}
		})
	case "tool":
		ui.Column().Style(s.Width(s.Fill), s.Gap(2)).Children(func() {
			ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.MinHeight(28)).Children(func() {
				dot(block.State)
				if block.Name != "" {
					scrMono(app, block.Name, muted)
				}
				ui.Text(block.Arg).Style(s.Font("monospace"), s.FontSize(metaSize(app)), s.Grow(1), s.MinWidth(0), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
			})
			if len(block.Result) > 0 {
				ui.Box().Style(s.PaddingLeft(14)).Children(func() {
					scrMono(app, strings.Join(block.Result, "\n"), muted)
				})
			}
			if len(block.Diff) > 0 {
				ui.Column().Style(s.Width(s.Fill), s.PaddingLeft(14)).Children(func() {
					for _, line := range block.Diff {
						sign := map[string]string{"add": "+", "del": "-"}[line.Kind]
						scrMono(app, fmt.Sprintf("%4s %1s %s", line.No, sign, line.Text), func() s.Color {
							p := app.Palette.Get()
							switch line.Kind {
							case "add":
								return p.Success
							case "del":
								return p.Error
							}
							return p.Muted
						})
					}
				})
			}
		})
	case "user":
		ui.Column().Style(s.Width(s.Fill), s.Align(s.End)).Children(func() {
			ui.Box().Style(s.MaxWidth(s.Percent(88)), s.Padding(8, 16), s.Radius(12),
				s.Opacity(func() float32 {
					if block.Queued {
						return 0.6
					}
					return 1
				}),
				s.Background(func() s.Color { return app.Palette.Get().Inset })).Children(func() {
				markdown.View(func() string { return scrMarkdown(block.Parts) }, &m.md)
			})
		})
	default:
		ui.Column().Style(s.Width(s.Fill)).Children(func() {
			markdown.View(func() string { return scrMarkdown(block.Parts) }, &m.md)
		})
	}
}

func screenMenuView(app *state.App, menu *scrMenu, answer func(string)) {
	ink := func() s.Color { return app.Palette.Get().Ink }
	muted := func() s.Color { return app.Palette.Get().Muted }
	ui.Column().Key("chat-screen-menu").Label(menu.Title).Style(
		s.Width(s.Fill), s.MaxWidth(560), s.Gap(4), s.Padding(12), s.Radius(12),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
	).Children(func() {
		if len(menu.Tabs) > 0 {
			ui.Row().Style(s.Gap(2), s.Padding(2), s.Radius(10), s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line })).Children(func() {
				for i, tab := range menu.Tabs {
					label := tab.Label
					if tab.Done {
						label = "✓ " + label
					}
					ui.Button(label).Key(fmt.Sprintf("chat-screen-tab:%d", i)).OnClick(func() {
						if tab.Keys != "" {
							answer(tab.Keys)
						}
					}).Style(s.FontSize(metaSize(app)), s.Height(24), s.Padding(0, 12), s.Radius(8), s.BorderWidth(0),
						s.Background(func() s.Color {
							if tab.Current {
								return app.Palette.Get().Menu
							}
							return s.Transparent
						}))
				}
			})
		}
		ui.Row().Style(s.Width(s.Fill), s.Gap(4), s.Align(s.Start)).Children(func() {
			ui.Text(menu.Title).Style(s.FontSize(bodySize(app)), s.FontWeight(s.Semibold), s.Grow(1), s.Wrap(true), s.TextColor(ink))
			skip := func() string { return i18n.T("chat.askSkip") }
			ui.Button("").Key("chat-screen-skip").Label(skip).Tooltip(skip).OnClick(func() { answer("\x1b") }).
				Style(s.Width(28), s.Height(28), s.Padding(0), s.Radius(999), s.BorderWidth(0), s.Background(s.Transparent), s.Hover(s.Background(s.Palette.SurfaceHover))).
				Children(func() { icons.Icon("close").Style(s.Width(14), s.Height(14), s.TextColor(muted)) })
		})
		if len(menu.Body) > 0 {
			scrMono(app, strings.Join(menu.Body, "\n"), muted)
		}
		for i, option := range menu.Options {
			text, best := askOptionLabel(option.Label)
			b := ui.Button("").Key(fmt.Sprintf("chat-screen-option:%d", i)).Label(option.Label).OnClick(func() { answer(option.Keys) })
			if option.Checked != nil {
				b.Role(ui.RoleCheckBox).Checked(*option.Checked)
			}
			b.Style(s.Width(s.Fill), s.MinHeight(37), s.Padding(8), s.Gap(8), s.Radius(8), s.Align(s.Center), s.BorderWidth(0),
				s.Background(s.Transparent), s.Hover(s.Background(s.Palette.SurfaceHover))).Children(func() {
				ui.Box().Style(s.Width(24), s.Height(24), s.Radius(999), s.Shrink(0), s.Align(s.Center), s.Justify(s.Center),
					s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line })).Children(func() {
					ui.Text(string(rune('A'+i))).Style(s.FontSize(metaSize(app)), s.TextColor(muted))
				})
				ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2), s.Align(s.Start)).Children(func() {
					ui.Row().Style(s.Gap(8), s.Align(s.Center)).Children(func() {
						if option.Checked != nil {
							mark := "☐"
							if *option.Checked {
								mark = "☑"
							}
							ui.Text(mark).Style(s.TextColor(ink))
						}
						if best {
							icons.Icon("star-filled").Style(s.Width(14), s.Height(14), s.TextColor(func() s.Color { return app.Palette.Get().Accent }))
						}
						weight := s.Regular
						if best {
							weight = s.Semibold
						}
						ui.Text(text).Style(s.FontSize(bodySize(app)), s.FontWeight(weight), s.Wrap(true), s.TextColor(ink))
					})
					if option.Detail != "" {
						ui.Text(option.Detail).Style(s.FontSize(metaSize(app)), s.Wrap(true), s.TextColor(muted))
					}
				})
				if option.Checked == nil {
					icons.Icon("chevron-right").Style(s.Width(14), s.Height(14), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
				}
			})
		}
	})
}
