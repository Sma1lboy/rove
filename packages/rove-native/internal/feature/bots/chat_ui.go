package bots

import (
	"math"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/markdown"

	"rove-native/internal/avatar"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

const chatColumn = 768

func chatSVG(paths string, filled bool) *ui.SVG {
	paint := `fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"`
	if filled {
		paint = `fill="currentColor" stroke="none"`
	}
	return ui.MustParseSVG([]byte(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" ` + paint + `>` + paths + `</svg>`))
}

var (
	chatArrowUp    = chatSVG(`<path d="M12 5v14M18 11l-6-6M6 11l6-6"/>`, false)
	chatArrowDown  = chatSVG(`<path d="M12 5v14M18 13l-6 6M6 13l6 6"/>`, false)
	chatStopSVG    = chatSVG(`<rect x="6" y="6" width="12" height="12" rx="2"/>`, true)
	chatClockSVG   = chatSVG(`<path d="M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M12 7v5l3 3"/>`, false)
	chatFlagSVG    = chatSVG(`<path d="M5 14h13l-2-4.5 2-4.5H5v16"/>`, false)
	chatLinkSVG    = chatSVG(`<path d="M9 15l6-6M11 6l.5-.5a4 4 0 0 1 6 6l-.5.5M13 18l-.5.5a4 4 0 0 1-6-6L7 12"/>`, false)
	chatPointSVG   = chatSVG(`<circle cx="12" cy="12" r="5"/>`, true)
	chatEveryone   = chatSVG(`<path d="M10 13a2 2 0 1 0 4 0a2 2 0 0 0-4 0M8 21v-1a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v1M15 5a2 2 0 1 0 4 0a2 2 0 0 0-4 0M17 10h2a2 2 0 0 1 2 2v1M5 5a2 2 0 1 0 4 0a2 2 0 0 0-4 0M3 13v-1a2 2 0 0 1 2-2h2"/>`, false)
	chatChevronSVG = chatSVG(`<path d="M15 6l-6 6 6 6"/>`, false)
)

func chatInk(app *state.App) func() s.Color { return func() s.Color { return app.Palette.Get().Ink } }
func chatMute(app *state.App) func() s.Color {
	return func() s.Color { return app.Palette.Get().Muted }
}
func chatSub(app *state.App) func() s.Color {
	return func() s.Color { return app.Palette.Get().Subtle }
}

func chatText(app *state.App, size func() float32, color func() s.Color, text func() string, attrs ...s.Attr) ui.Element {
	all := append([]s.Attr{s.FontSize(size), s.LineHeight(theme.BodyLineHeight), s.TextColor(color)}, attrs...)
	return ui.Text(text).Style(all...)
}

func chatHint(app *state.App, text func() string, attrs ...s.Attr) ui.Element {
	return chatText(app, kit.Type(app).Meta, chatSub(app), text, append([]s.Attr{s.Wrap(true)}, attrs...)...)
}

func chatMark(app *state.App, svg *ui.SVG, size float32, color func() s.Color) ui.Element {
	return ui.Icon(svg).Style(s.Width(size), s.Height(size), s.NoShrink(true), s.TextColor(color))
}

func chatErrorLine(app *state.App, text func() string) ui.Element {
	return chatText(app, kit.Type(app).Meta, func() s.Color { return app.Palette.Get().Error }, text, s.Wrap(true))
}

func chatT(key string) func() string { return func() string { return i18n.T(key) } }

func chatTone(app *state.App, members []GroupMember, taskID string) s.Color {
	p := app.Palette.Get()
	tones := []s.Color{p.SyntaxFunction, p.SyntaxType, p.SyntaxString, p.SyntaxNumber, p.Info, p.SyntaxOperator}
	for i, m := range members {
		if m.TaskID == taskID {
			return tones[i%len(tones)]
		}
	}
	return p.Ink
}

func chatMemberTask(m *Model, member GroupMember) (Task, bool) {
	p := m.Payload.Get()
	for _, t := range p.Tasks {
		if t.ID == member.TaskID {
			return t, true
		}
	}
	return Task{ID: member.TaskID, Repo: member.ID, Title: member.Name, Connector: "bot"}, false
}

func chatFace(app *state.App, m *Model, member GroupMember, size float32, working bool) {
	task, ok := chatMemberTask(m, member)
	ui.Box().Style(s.Width(size), s.Height(size), s.NoShrink(true)).Children(func() {
		if working {
			avatar.View(avatar.Props{Repo: task.Repo, Look: m.Look(task.ID), Pose: avatar.Working, Size: size, Ring: app.Palette.Peek().Paper})
			return
		}
		if !ok {
			ui.Box().Style(s.Opacity(0.5)).Children(func() {
				avatar.View(avatar.Props{Repo: task.Repo, Look: m.Look(task.ID), Pose: avatar.Asleep, Size: size, Ring: app.Palette.Peek().Paper, Still: true})
			})
			return
		}
		botAvatar(app, m, task, size, false)
	})
}

func chatFaceStack(app *state.App, m *Model, members []GroupMember, size float32) {
	ui.Row().Style(s.NoShrink(true), s.Align(s.Center), s.Padding(0, 0, 0, 2)).Children(func() {
		for i, member := range members {
			if i == 3 {
				break
			}
			margin := float32(0)
			if i > 0 {
				margin = -size / 2
			}
			ui.Box().Style(
				s.Width(size+4), s.Height(size+4), s.Radius(999), s.Align(s.Center), s.Justify(s.Center),
				s.Margin(0, 0, 0, margin), s.Background(func() s.Color { return app.Palette.Get().Paper }),
			).Children(func() { chatFace(app, m, member, size, false) })
		}
		if n := len(members) - 3; n > 0 {
			chatHint(app, func() string { return "+" + itoa(n) }, s.Padding(0, 0, 0, 2))
		}
	})
}

func chatOwnerFace(app *state.App, m *Model, size float32, follow bool) {
	ui.Box().Style(s.Width(size), s.Height(size), s.NoShrink(true)).Children(func() {
		ui.Dynamic(func() {
			p := botsideOwnerProps(botside(m).owner.look.Get(), size, app.Palette.Get().Paper)
			p.Still, p.Lively, p.Follow = !follow, follow, follow
			avatar.View(p)
		})
	})
}

func chatDots(app *state.App, color func() s.Color) {
	el := ui.Box().Style(s.Width(18), s.Height(10), s.NoShrink(true), s.TextColor(color))
	el.Draw(func(p *ui.Painter, r ui.Rect) {
		ink := color()
		now := p.Now()
		t := float64(now.UnixMilli())
		for i, delay := range []float64{0, 160, 320} {
			phase := math.Mod(t-delay+1000, 1000) / 1000
			alpha := float32(0.25)
			switch {
			case p.ReduceMotion():
				alpha = 0.6
			case phase < 0.4:
				alpha = 0.25 + 0.75*float32(phase/0.4)
			default:
				alpha = 1 - 0.75*float32((phase-0.4)/0.6)
			}
			var path ui.Path
			path.Circle(r.X+2+float32(i)*7, r.Y+r.H/2, 2)
			p.FillPath(&path, ink.Alpha(alpha))
		}
		if !p.ReduceMotion() {
			p.RepaintAfter(50 * time.Millisecond)
		}
	})
}

func chatMD(app *state.App) *markdown.Options {
	pal := app.Palettes.Peek()
	th := theme.MarkdownTheme(pal.Light, pal.Dark)
	th.FontSize = ui.Untrack(kit.Type(app).Body)
	th.LineHeight = 1.5
	th.Text = s.LightDark(pal.Light.Ink, pal.Dark.Ink)
	th.Strong = th.Text
	th.Muted = s.LightDark(pal.Light.LineActive, pal.Dark.LineActive)
	th.Link = s.LightDark(pal.Light.Accent, pal.Dark.Accent)
	th.QuoteText = s.LightDark(pal.Light.Muted, pal.Dark.Muted)
	th.StrongWeight = s.Bold
	th.LinkWeight = 0
	th.LinkUnderline = true
	th.BlockSpacing = 8.0 / 13.0
	th.ItemSpacing = 2.0 / 13.0
	th.ListIndent = 24.0 / 13.0
	th.TableBorder = s.LightDark(pal.Light.Line, pal.Dark.Line)
	th.TableHeader = s.LightDark(pal.Light.Inset, pal.Dark.Inset)
	th.CodeBackground = s.LightDark(pal.Light.Inset, pal.Dark.Inset)
	th.CodeBlockBackground = th.CodeBackground
	th.CodeBlockBorder = th.TableBorder
	th.CodeBlockPadding = 8.0 / 13.0
	th.CodeBlockRadius = 6
	return &markdown.Options{Theme: th}
}

func chatCentered(fn func()) {
	ui.Column().Style(s.Width(s.Fill), s.Align(s.Center)).Children(func() {
		ui.Column().Style(s.Width(s.Fill), s.MaxWidth(chatColumn)).Children(fn)
	})
}

func (m *Model) chatToast(kind, msg string) { kit.Toast(m.ctx, kind, msg) }

func chatSide(m *Model, tab string) {
	if !m.SideOpen.Peek() || m.SideTab.Peek() != tab {
		openSide(m, tab)
	}
}
