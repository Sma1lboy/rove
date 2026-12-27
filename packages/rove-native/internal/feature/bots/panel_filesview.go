package bots

import (
	"fmt"
	"strings"
	"unicode/utf8"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func pnFilesSection(app *state.App, p *panelState, id string) {
	b := p.bot(id)
	ui.DynamicOn(func() string {
		return p.key(b.files.has, b.files.failed, b.files.val.Files == nil)
	}, func(string) {
		if b.files.has && b.files.val.Files == nil {
			return
		}
		pnSection(app, i18n.T("botpanel.files"), 0, func() {
			if !b.files.has {
				pnPending(app, &b.files, "botpanel-files-retry", 2, func() { p.loadFiles(id) })
				return
			}
			ui.Column().Style(s.Width(s.Fill), s.Gap(4), s.Opacity(func() float32 {
				p.rev.Get()
				if b.files.stale {
					return 0.5
				}
				return 1
			})).Children(func() {
				for _, name := range pnDocNames {
					pnDocCard(app, p, id, p.doc(id, name))
				}
			})
		})
	})
}

func pnDocCard(app *state.App, p *panelState, id string, d *pnDoc) {
	sz := kit.Type(app)
	ui.Column().Style(
		s.Width(s.Fill), s.Gap(4), s.Padding(8, 16), s.Radius(10), s.BorderWidth(1),
		s.BorderColor(pnColor(app, func(pal theme.Palette) s.Color { return pal.Line })),
		s.Background(pnColor(app, func(pal theme.Palette) s.Color { return pal.Sidebar })),
	).Key("botpanel-doc:" + d.name).Children(func() {
		ui.DynamicOn(func() string {
			p.rev.Get()
			return p.key(d.mode, d.conflict != nil, strings.TrimSpace(d.added()) != "", d.open, p.docText(id, d), d.busy)
		}, func(string) {
			ui.Row().Style(s.Width(s.Fill), s.MinHeight(28), s.Gap(8), s.Align(s.Center)).Children(func() {
				pnText(app, d.name, sz.Mono, pnInk, s.Font(theme.MonoFont), s.Grow(1))
				if d.mode == "" {
					ask := fmt.Sprintf(i18n.T("botpanel.fileAsk"), d.name)
					edit := fmt.Sprintf(i18n.T("botpanel.fileEdit"), d.name)
					kit.IconButton(app, kit.IconButtonProps{Key: "botpanel-ask:" + d.name, SVG: pnSparkles,
						Label: func() string { return ask }, OnClick: func() { d.mode, d.focus = "ask", true; p.bump() }})
					kit.IconButton(app, kit.IconButtonProps{Key: "botpanel-edit:" + d.name, Icon: "pencil",
						Label: func() string { return edit }, Disabled: func() bool { return d.busy }, OnClick: func() { p.editDoc(id, d) }})
				}
			})
			switch d.mode {
			case "ask":
				pnDocAsk(app, p, id, d)
			case "edit":
				pnDocEdit(app, p, id, d)
			default:
				pnDocPreview(app, p, id, d)
			}
		})
	})
}

func pnAreaStyle(app *state.App, minH float32, font string, size func() float32) []s.Attr {
	attrs := []s.Attr{
		s.Width(s.Fill), s.MinHeight(minH), s.Padding(8, 12), s.Radius(8), s.BorderWidth(1), s.FontSize(size), s.LineHeight(1.5),
		s.TextColor(pnColor(app, pnInk)),
		s.Background(pnColor(app, func(p theme.Palette) s.Color { return p.Paper })),
		s.BorderColor(pnColor(app, func(p theme.Palette) s.Color { return p.Line })),
		s.PlaceholderColor(pnColor(app, pnSubtle)),
	}
	if font != "" {
		attrs = append(attrs, s.Font(font))
	}
	return attrs
}

func pnDocAsk(app *state.App, p *panelState, id string, d *pnDoc) {
	sz := kit.Type(app)
	label := fmt.Sprintf(i18n.T("botpanel.fileAsk"), d.name)
	hint := "botpanel.fileAskMemory"
	if d.name == "SOUL.md" {
		hint = "botpanel.fileAskSoul"
	}
	area := ui.TextArea(d.ask).Lines(3, 8).Placeholder(func() string { return i18n.T(hint) })
	area.OnTextKey(func(k ui.TextKey) bool {
		switch {
		case k.Key == ui.KeyEscape && k.Mods == 0:
			p.leaveAsk(d)
			return true
		case k.Key == ui.KeyEnter && k.Mods&ui.Shift == 0:
			p.sendAsk(id, d)
			return true
		}
		return false
	})
	area.Style(pnAreaStyle(app, 64, "", sz.Body)...).Key("botpanel-ask-field:" + d.name).Label(func() string { return label })
	if d.focus {
		d.focus = false
		area.Focus()
	}
	pnDocActions(app, func() {
		kit.Button(app, kit.ButtonProps{Key: "botpanel-ask-cancel:" + d.name, Label: func() string { return i18n.T("botpanel.cancel") }, OnClick: func() { p.cancelAsk(d) }})
		kit.Button(app, kit.ButtonProps{Key: "botpanel-ask-send:" + d.name, Label: func() string { return i18n.T("botpanel.fileAskSend") }, Tone: kit.Primary,
			Disabled: func() bool { return strings.TrimSpace(d.ask.Get()) == "" }, OnClick: func() { p.sendAsk(id, d) }})
	})
}

func (p *panelState) leaveAsk(d *pnDoc) {
	d.mode = ""
	p.bump()
}

func pnDocActions(app *state.App, body func()) {
	ui.Row().Style(s.Width(s.Fill), s.Justify(s.End), s.Gap(4)).Children(body)
}

func pnDocEdit(app *state.App, p *panelState, id string, d *pnDoc) {
	sz := kit.Type(app)
	area := ui.TextArea(d.draft).Lines(12, 24)
	area.OnTextKey(func(k ui.TextKey) bool {
		switch {
		case k.Key == ui.KeyEscape && k.Mods == 0:
			p.leaveDoc(d)
			return true
		case k.Key == ui.KeyEnter && (k.Mods == ui.Cmd || k.Mods == ui.Ctrl) && d.conflict == nil:
			p.saveDoc(id, d)
			return true
		}
		return false
	})
	area.ReadOnly(d.busy).Style(pnAreaStyle(app, 192, theme.MonoFont, sz.Mono)...).Key("botpanel-draft:" + d.name).Label(func() string { return d.name })
	if d.focus {
		d.focus = false
		area.Focus()
		n := utf8.RuneCountInString(d.draft.Peek())
		area.SetTextSelection(n, n)
	}
	if d.conflict != nil {
		if added := strings.TrimSpace(d.added()); added != "" {
			ui.Column().Style(s.Width(s.Fill), s.Gap(8), s.Padding(12), s.Radius(10), s.BorderWidth(1),
				s.BorderColor(pnColor(app, func(pal theme.Palette) s.Color { return pal.Warning.Mix(pal.Line, 0.6) }))).Children(func() {
				pnText(app, i18n.T("botpanel.fileAdded"), sz.Meta, pnMuted, s.Wrap(true)).Role(ui.RoleAlert)
				pnText(app, added, sz.Meta, pnMuted, s.Wrap(true))
				ui.Row().Children(func() {
					kit.Button(app, kit.ButtonProps{Key: "botpanel-add:" + d.name, Label: func() string { return i18n.T("botpanel.fileAddAdded") }, Tone: kit.Primary,
						Disabled: func() bool { return d.busy }, OnClick: func() { p.mergeAdded(d) }})
				})
			})
		} else {
			pnText(app, i18n.T("botpanel.fileConflict"), sz.Meta, pnSubtle, s.Wrap(true)).Role(ui.RoleAlert)
			latest := ui.NewSignal(*d.conflict)
			ui.TextArea(latest).Lines(3, 8).ReadOnly(true).Style(pnAreaStyle(app, 64, theme.MonoFont, sz.Mono)...).Label(func() string { return i18n.T("botpanel.fileLatest") })
		}
	}
	pnDocActions(app, func() {
		kit.Button(app, kit.ButtonProps{Key: "botpanel-cancel:" + d.name, Label: func() string { return i18n.T("botpanel.cancel") },
			Disabled: func() bool { return d.busy }, OnClick: func() { p.cancelDoc(d) }})
		label := "botpanel.save"
		if d.conflict != nil {
			label = "botpanel.fileReplace"
		}
		kit.Button(app, kit.ButtonProps{Key: "botpanel-save:" + d.name, Label: func() string { return i18n.T(label) }, Tone: kit.Primary,
			Disabled: func() bool { return d.busy || d.draft.Get() == d.latest() }, OnClick: func() { p.saveDoc(id, d) }})
	})
}

func pnDocPreview(app *state.App, p *panelState, id string, d *pnDoc) {
	sz := kit.Type(app)
	text := strings.TrimSpace(p.docText(id, d))
	clipped := strings.Count(text, "\n") > 2 || utf8.RuneCountInString(text) > 110
	if d.open && d.name == "MEMORY.md" {
		label := i18n.T("botpanel.filterMemory")
		ui.TextInput(d.query).Placeholder(func() string { return label }).Label(func() string { return label }).
			Style(s.Width(s.Fill), s.Height(32), s.Padding(0, 10), s.Radius(8), s.BorderWidth(1), s.FontSize(sz.Meta),
				s.TextColor(pnColor(app, pnInk)), s.PlaceholderColor(pnColor(app, pnSubtle)),
				s.Background(pnColor(app, func(p theme.Palette) s.Color { return p.Inset })),
				s.BorderColor(pnColor(app, func(p theme.Palette) s.Color { return p.Line }))).Key("botpanel-filter")
	}
	body := func() string {
		term := strings.ToLower(strings.TrimSpace(d.query.Get()))
		if term == "" {
			if text == "" {
				return i18n.T("botpanel.fileEmpty")
			}
			return text
		}
		var hit []string
		for _, line := range strings.Split(text, "\n") {
			if strings.Contains(strings.ToLower(line), term) {
				hit = append(hit, line)
			}
		}
		if len(hit) == 0 {
			return i18n.T("botpanel.noMemoryMatch")
		}
		return strings.Join(hit, "\n")
	}
	style := []s.Attr{s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.Wrap(true), s.TextColor(pnColor(app, pnMuted))}
	if d.open {
		ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(288)).Children(func() { ui.Text(body).Style(style...).Selectable() })
	} else {
		ui.Text(body).Style(append(style, s.MaxLines(3))...)
	}
	if d.open || clipped {
		key := "botpanel.expand"
		if d.open {
			key = "botpanel.collapse"
		}
		pnFold(app, "botpanel-fold:"+d.name, fmt.Sprintf(i18n.T(key), d.name), d.open, func() {
			d.query.Set("")
			d.open = !d.open
			p.bump()
		}, sz.Meta)
	}
}
