package newsession

import (
	"fmt"
	"rove-native/internal/feature/composer"
	"rove-native/internal/kit"
	"rove-native/internal/linkbadge"
	"strings"
	"unicode/utf8"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func composerCardView(app *state.App, ns *session) ui.Element {
	dragOver := ui.NewSignal(false)
	card := ui.Column().Style(
		s.Width(s.Fill), s.Radius(12), s.Gap(8),
		s.Padding(8, 12, 8, 12),
		s.BorderWidth(0.5),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.FocusWithin(s.BorderColor(s.Palette.Accent)),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			return p.Paper.Mix(p.Surface, 0.65)
		}),
	)
	card.OnFileDragOver(dragOver.Set)
	card.OnFileDrop(func(files []string) {
		dragOver.Set(false)
		ns.handleDroppedFiles(files)
	})
	card.Children(func() {
		attachmentsArea(app, ns)
		voice := composer.NewVoice(app, composer.VoiceField{
			Draft: ns.prompt.Peek,
			Insert: func(text string) {
				if ns.editor == nil || !ns.editor.Valid() {
					ns.prompt.Set(ns.prompt.Peek() + text)
					return
				}
				start, end := ns.editor.TextSelection()
				ns.editor.ReplaceText(start, end, text)
				at := start + utf8.RuneCountInString(text)
				ns.editor.SetTextSelection(at, at)
			},
			Caret: func() int {
				if ns.editor == nil || !ns.editor.Valid() {
					return utf8.RuneCountInString(ns.prompt.Peek())
				}
				start, _ := ns.editor.TextSelection()
				return start
			},
			Focus: func() {
				if ns.editor != nil && ns.editor.Valid() {
					ns.editor.Focus()
				}
			},
		})
		voice.Keys(card)
		voice.Pill()
		promptArea(app, ns)
		ui.Row().Style(s.Width(s.Fill), s.Gap(4), s.Align(s.Center)).Children(func() {
			attachButton(app, ns)
			ui.Box().Style(s.Grow(1))
			voice.Button()
			startButton(app, ns)
		})
		ui.Show(dragOver, func() {
			ui.Box().Style(
				s.Position(s.Absolute), s.Top(0), s.Right(0), s.Bottom(0), s.Left(0),
				s.Radius(12), s.Align(s.Center), s.Justify(s.Center),
				s.BorderWidth(2), s.BorderColor(s.Palette.Accent),
				s.Background(func() s.Color {
					p := app.Palette.Get()
					return p.Surface.Mix(p.Paper, 0.12)
				}),
			).Children(func() {
				ui.Text(func() string { return i18n.T("newsession.dropHint") }).Style(
					s.FontSize(kit.Type(app).Body), s.TextColor(s.Palette.Accent),
				)
			})
		}, func() {})
	})
	return card
}

func promptArea(app *state.App, ns *session) {
	ta := ui.TextAreaBase(ns.prompt)
	ns.editor = ta
	// Once, when it appears: focusing every frame took the keys from the sidebar.
	ta.AutoFocus()
	badges := linkbadge.New(app, ns.prompt)
	ta.OnPaste(func(text string) bool { return !ns.shellActive() && badges.Paste(ta, text) })
	ta.TextRanges(func() []ui.TextRange { return badges.Ranges(ns.prompt.Get()) })
	ta.Lines(1, 10).
		Placeholder(func() string {
			if ns.shellActive() {
				return i18n.T("newsession.shellPlaceholder")
			}
			return i18n.T("newsession.placeholder")
		}).
		OnTextKey(func(k ui.TextKey) bool {
			if ns.editor != nil && ns.editor.Valid() && ns.editor.Composing() {
				return false
			}
			if badges.Key(ta, k) {
				return true
			}
			text := k.Text()
			if k.Key == ui.KeyEscape && k.Mods == 0 {
				return false
			}
			if k.Key == ui.KeyV && k.Mods == ui.Cmd {
				png, files := ns.clip()
				if len(files) > 0 {
					ns.attachPaths(files)
					return true
				}
				if len(png) > 0 {
					ns.attachImage("pasted-image.png", png)
					return true
				}
				return false
			}
			if k.Key != ui.KeyEnter {
				return false
			}
			if k.Mods&(ui.Cmd|ui.Ctrl) != 0 && k.Mods&ui.Alt == 0 {
				ns.start(nil)
				return true
			}
			if k.Mods&(ui.Cmd|ui.Ctrl|ui.Alt) != 0 || k.Mods == ui.Shift {
				return false
			}
			if k.Mods != 0 {
				return false
			}
			caret := utf8.RuneCountInString(text)
			if ns.editor != nil && ns.editor.Valid() {
				start, _ := ns.editor.TextSelection()
				caret = start
			}
			if insideFence(text, caret) {
				return false
			}
			ns.start(nil)
			return true
		}).
		Disabled(func() bool { return ns.busy.Get() }).
		Style(
			s.Width(s.Fill), s.MinHeight(func() float32 { return kit.Type(app).Meta() * 4.5 }), s.Padding(2, 0, 2, 0),
			s.FontSize(kit.Type(app).Meta), s.LineHeight(1.5),
			s.TextColor(s.Palette.Text),
			s.PlaceholderColor(func() s.Color { return app.Palette.Get().Muted }),
			s.Background(s.Transparent), s.BorderWidth(0), s.Radius(0),
		).
		Key("newsession-prompt").
		Label(func() string { return i18n.T("newsession.placeholder") }).
		Ref(&ns.editorEl)
	ui.Watch(ns.prompt.Get, func(v, _ string) { ns.markDirty() })
}

func insideFence(text string, caret int) bool {
	runes := []rune(text)
	if caret < 0 {
		caret = 0
	}
	if caret > len(runes) {
		caret = len(runes)
	}
	return strings.Count(string(runes[:caret]), "```")%2 == 1
}

func startButton(app *state.App, ns *session) {
	hovered := ui.NewSignal(false)
	ready := func() bool {
		if ns.blocked.Get() || ns.busy.Get() {
			return false
		}
		return strings.TrimSpace(ns.prompt.Get()) != "" || ns.shellActive() || len(ns.attachments.Get()) > 0
	}
	label := func() string { return i18n.T("newsession.start") }
	btn := ui.Box().Key("newsession-start").Label(label).Tooltip(label).OnHover(hovered.Set)
	composer.BoxButton(btn, func() { ns.start(nil) })
	btn.Disabled(func() bool { return !ready() })
	btn.Style(
		s.Width(32), s.Height(32), s.Radius(999), s.Padding(0), s.Align(s.Center), s.Justify(s.Center),
		s.BorderWidth(0), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if !ready() {
				return p.Inset
			}
			if hovered.Get() {
				return p.AccentHover
			}
			return p.Accent
		}),
		s.Disabled(s.Cursor(s.CursorDefault)),
	).Children(func() {
		icon("arrow-up").Style(
			s.Width(16), s.Height(16),
			s.TextColor(func() s.Color {
				if ready() {
					return app.Palette.Get().Paper
				}
				return app.Palette.Get().Subtle
			}),
		)
	})
}

func composerNote(app *state.App, ns *session) {
	ui.Column().Style(s.Width(s.Fill), s.Gap(4)).Children(func() {
		ui.Show(func() bool { return ns.progress.Get() != "" }, func() {
			ui.Row().Style(s.Gap(8), s.Align(s.Center)).Children(func() {
				ui.Spinner().Style(s.Width(14), s.Height(14))
				ui.Text(func() string { return ns.progress.Get() }).Style(
					s.FontSize(kit.Type(app).Meta), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			})
		}, func() {})
		ui.Show(func() bool { return ns.errMsg.Get() != "" }, func() {
			ui.Row().Style(s.Gap(8), s.Align(s.Center), s.Wrap(true)).Children(func() {
				ui.Text(func() string { return ns.errMsg.Get() }).Style(
					s.FontSize(kit.Type(app).Meta), s.Grow(1), s.MinWidth(0),
					s.TextColor(func() s.Color { return app.Palette.Get().Error }),
				)
				ui.Show(func() bool { return ns.retryable.Get() && !ns.blocked.Get() && !ns.busy.Get() }, func() {
					btn := ui.Button(func() string { return i18n.T("newsession.retry") }).Key("newsession-retry").
						OnClick(func() { ns.retry() })
					btn.Style(s.FontSize(kit.Type(app).Meta), s.FontWeight(s.Medium), s.Height(26), s.Padding(0, 10), s.Radius(7))
				}, func() {})
			})
		}, func() {})
		ui.Show(func() bool {
			if ns.progress.Get() != "" || ns.errMsg.Get() != "" {
				return false
			}
			m := ns.machine.Get()
			if m == "" {
				return false
			}
			list := ns.repoLists.Get()[m]
			if !list.Loaded || ns.remoteProblem(m, list) != "" {
				return false
			}
			path := remoteCheckout(ns.remotePick.Get(), list.Repos)
			if path == "" {
				return false
			}
			return ns.probes.Get()[m+"\x00"+path].Denied
		}, func() {
			ui.Text(func() string {
				return fmt.Sprintf(i18n.T("newsession.remoteFolderDenied"), ns.remoteMachineName(ns.machine.Peek()))
			}).Style(s.FontSize(kit.Type(app).Meta), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
		}, func() {})
		ui.Show(func() bool {
			return ns.progress.Get() == "" && ns.errMsg.Get() == "" && !ns.busy.Get()
		}, func() {
			ui.Show(func() bool { return app.Conn.Get().Status != state.Open }, func() {
				ui.Text(func() string {
					if app.Conn.Get().Status == state.SignedOut {
						return i18n.T("newsession.signedOut")
					}
					return i18n.T("newsession.offlineHint")
				}).Style(s.FontSize(kit.Type(app).Meta), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
			}, func() {})
		}, func() {})
	})
}

func composerNoteVisible(app *state.App, ns *session) bool {
	if ns.progress.Get() != "" || ns.errMsg.Get() != "" {
		return true
	}
	if m := ns.machine.Get(); m != "" {
		list := ns.repoLists.Get()[m]
		if list.Loaded && ns.remoteProblem(m, list) == "" {
			if path := remoteCheckout(ns.remotePick.Get(), list.Repos); path != "" {
				if ns.probes.Get()[m+"\x00"+path].Denied {
					return true
				}
			}
		}
	}
	return !ns.busy.Get() && app.Conn.Get().Status != state.Open
}
