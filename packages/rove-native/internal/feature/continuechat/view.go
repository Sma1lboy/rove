package continuechat

import (
	"fmt"
	"strings"
	"unicode/utf8"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

const formWidth = 748

func (p *page) view() {
	p.ctx = ui.Current()
	app := p.app
	app.Attach(p.ctx)
	ui.Watch(app.Continue.Get, func(c, _ state.Continue) { p.show(c) })
	ui.AfterFrame(func() { p.show(app.Continue.Peek()) })

	root := ui.Box().Key("continue-page").Style(
		s.Width(s.Fill), s.Height(s.Fill),
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
	)
	root.OverlayShortcut(0, ui.KeyEscape, p.leave)
	root.OverlayShortcut(ui.Cmd, ui.KeyE, p.cycle)
	root.OnFileDrop(func(paths []string) {
		if f := p.current(); f != nil && f.kind() != state.ContinueRunAgain && !f.busy.Peek() {
			p.hooks.Drop(app, p.handle(f), paths)
		}
	})
	root.Children(func() {
		ui.DynamicOn(func() string {
			key := p.key.Get()
			f := p.forms[key]
			if f == nil {
				return ""
			}
			_, found := p.task(f.c.TaskID)
			return fmt.Sprintf("%s|%t", key, found)
		}, func(string) {
			f := p.current()
			if f == nil {
				p.empty()
				return
			}
			if _, found := p.task(f.c.TaskID); !found {
				p.empty()
				return
			}
			ui.ScrollView().Style(s.Width(s.Fill), s.Height(s.Fill)).Children(func() {
				ui.Column().Style(s.Width(s.Fill), s.MinHeight(s.Fill), s.Padding(16), s.Align(s.Center)).Children(func() {
					p.hero(f)
					ui.Column().Style(s.Width(s.Fill), s.MaxWidth(formWidth), s.Gap(8)).
						Busy(f.busy.Get).IgnoreInput(f.busy.Get).
						Children(func() { p.body(f) })
				})
			})
		})
	})
}

func (p *page) cycle() {
	if f := p.current(); f != nil && f.kind() != state.ContinueRunAgain && !f.busy.Peek() {
		f.picker.Cycle()
	}
}

func (p *page) empty() {
	kit.Empty(p.app, kit.EmptyProps{
		Live:       func() string { return i18n.T("continuechat.gone") },
		Retry:      p.cancel,
		RetryLabel: func() string { return i18n.T("continuechat.back") },
		Error:      " ",
		Key:        "continue-back",
	})
}

func titleKey(k state.ContinueKind) string {
	switch k {
	case state.ContinueRunAgain:
		return "continuechat.runAgainTitle"
	case state.ContinueHandoff:
		return "continuechat.handoffTitle"
	case state.ContinueRetry:
		return "continuechat.retryTitle"
	}
	return "continuechat.forkTitle"
}

func (p *page) hero(f *form) {
	app, sz := p.app, kit.Type(p.app)
	ui.Column().Style(s.Width(s.Fill), s.Grow(1), s.Align(s.Center), s.Justify(s.Center), s.Gap(8), s.Padding(0, 0, 16, 0)).Children(func() {
		p.hooks.Plate(app)
		ui.Text(func() string { return i18n.T(titleKey(f.kind())) }).Role(ui.RoleHeading).Level(1).Style(
			s.FontSize(sz.Title), s.FontWeight(s.Semibold), s.TextAlign(s.Center),
			s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
		)
	})
}

// header says where the conversation comes from and where it goes.
func (p *page) header(f *form) {
	app, sz := p.app, kit.Type(p.app)
	muted := func() s.Color { return app.Palette.Get().Muted }
	lead, badge := "git-fork", "continuechat.ownFolder"
	switch f.kind() {
	case state.ContinueRunAgain:
		lead = "player-play"
	case state.ContinueHandoff:
		lead, badge = "arrows-exchange", "continuechat.sameFolder"
	case state.ContinueRetry:
		lead, badge = "edit-box", "continuechat.editedBrief"
	}
	source := func() string {
		if f.kind() == state.ContinueHandoff && f.source != "" {
			_ = f.loading.Get()
			return f.source
		}
		t, _ := p.task(f.c.TaskID)
		return t.Name()
	}
	target := func() string {
		switch f.kind() {
		case state.ContinueHandoff, state.ContinueRetry:
			if name := f.picker.Name(); name != "" {
				return name
			}
			return i18n.T("composer.chooseEngine")
		case state.ContinueRunAgain:
			if b := f.brief.Get(); b != nil && b.BaseRef != "" {
				return b.BaseRef
			}
			return i18n.T("continuechat.ownFolder")
		}
		if base := f.base.Get(); base != "" {
			return base
		}
		t, _ := p.task(f.c.TaskID)
		return branchOf(t)
	}
	ui.Column().Style(s.Width(s.Fill), s.Gap(4)).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center), s.Wrap(true)).Children(func() {
			ui.Row().Style(
				s.Gap(4), s.Align(s.Center), s.Padding(3, 10), s.Radius(8),
				s.Background(func() s.Color { return app.Palette.Get().AccentSoft }),
			).Children(func() {
				icons.Icon(lead).Style(s.Width(14), s.Height(14), s.TextColor(func() s.Color { return app.Palette.Get().Accent }))
				ui.Text(func() string { return i18n.T(badge) }).Style(
					s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
				)
			})
			ui.Text(source).Key("continue-source").Style(s.FontSize(sz.Meta), s.SingleLine(true), s.Shrink(1), s.MinWidth(0), s.TextColor(muted))
			icons.Icon("arrow-right").Style(s.Width(14), s.Height(14), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
			ui.Text(target).Key("continue-target").Style(
				s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.SingleLine(true), s.MaxWidth(s.Percent(50)),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
		})
		if f.kind() == state.ContinueRetry {
			return
		}
		ui.Text(func() string {
			switch f.kind() {
			case state.ContinueRunAgain:
				return i18n.T("continuechat.runAgainHint")
			case state.ContinueHandoff:
				if f.loading.Get(); f.replace {
					return i18n.T("continuechat.handoffReplace")
				}
				return i18n.T("continuechat.handoffReview")
			}
			return i18n.T("continuechat.forkHint")
		}).Style(s.FontSize(sz.Meta), s.LineHeight(1.4), s.Wrap(true), s.TextColor(muted))
	})
}

func (p *page) body(f *form) {
	p.header(f)
	p.problems(f)
	p.card(f)
	switch f.kind() {
	case state.ContinueFork:
		p.forkControls(f)
	case state.ContinueRetry:
		ui.Show(func() bool { return p.startsWorktree(f) }, func() {
			ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() { p.baseField(f) })
		}, func() {})
	}
}

func (p *page) errorLine(key string, text func() string) {
	app := p.app
	ui.Show(func() bool { return text() != "" }, func() {
		ui.Text(text).Key(key).Style(
			s.FontSize(kit.Type(app).Meta), s.LineHeight(1.4), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Error }),
		)
	}, func() {})
}

func (p *page) problems(f *form) {
	app := p.app
	ui.Show(func() bool { return f.status.Get() != "" }, func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.Wrap(true)).Children(func() {
			p.errorLine("continue-status", func() string {
				if f.status.Get() == "missing" {
					return i18n.T("continuechat.handoffMissing")
				}
				return i18n.T("continuechat.handoffFailed")
			})
			ui.Show(func() bool { return f.prompt.Get() == "" }, func() {
				kit.Link(app, "continue-retry", func() string { return i18n.T("continuechat.retry") }, func() { p.load(f) })
			}, func() {})
		})
	}, func() {})
	ui.DynamicOn(f.failure.Get, func(raw string) {
		task, _ := p.task(f.c.TaskID)
		if raw != "" {
			p.hooks.Failure(app, raw, task.Machine == nil)
		}
	})
	p.errorLine("continue-error", func() string {
		// The panel says it better, unless the lock has something to add.
		if f.failure.Get() != "" && !f.uncertain.Get() {
			return ""
		}
		return f.err.Get()
	})
	ui.Show(func() bool {
		return f.kind() == state.ContinueRetry && f.brief.Get() == nil && !f.loading.Get()
	}, func() {
		kit.Link(app, "continue-retry", func() string { return i18n.T("continuechat.retry") }, func() { p.load(f) })
	}, func() {})
	p.errorLine("continue-engines-error", f.picker.Problem)
	ui.Show(p.offline, func() {
		ui.Text(func() string { return i18n.T("continuechat.offline") }).Key("continue-offline").Style(
			s.FontSize(kit.Type(app).Meta), s.TextColor(func() s.Color { return app.Palette.Get().Warning }),
		)
	}, func() {})
}

func cardStyle(app *state.App) s.Attr {
	return s.Of(
		s.Width(s.Fill), s.Radius(12), s.Gap(8), s.Padding(8, 12),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.FocusWithin(s.BorderColor(s.Palette.Accent)),
		s.Background(func() s.Color {
			pal := app.Palette.Get()
			return pal.Paper.Mix(pal.Surface, 0.65)
		}),
	)
}

func (p *page) card(f *form) {
	app := p.app
	ui.Column().Key("continue-card").Style(cardStyle(app)).Children(func() {
		if f.kind() == state.ContinueRunAgain {
			p.briefText(f)
		} else {
			p.hooks.Files(app, p.handle(f))
			p.prompt(f)
		}
		p.actions(f)
	})
}

func (p *page) prompt(f *form) {
	app, sz := p.app, kit.Type(p.app)
	// As rove-web: a handoff and a retry send on Enter, a fork on Cmd+Enter.
	enterSends := f.kind() != state.ContinueFork
	ta := ui.TextAreaBase(f.prompt)
	f.message = *ta
	ta.Lines(3, 14).
		OnTextKey(func(k ui.TextKey) bool {
			switch {
			case ta.Composing():
				return false
			case k.Key == ui.KeyTab && f.kind() == state.ContinueFork:
				return p.tabFrom(f, stopMessage, k.Mods)
			case k.Key == ui.KeyE && k.Mods == ui.Cmd:
				p.cycle()
				return true
			case k.Key == ui.KeyV && k.Mods == ui.Cmd:
				return p.hooks.Paste(app, p.handle(f))
			case k.Key != ui.KeyEnter:
				return false
			case k.Mods == ui.Cmd || enterSends && k.Mods == 0 && strings.Count(f.prompt.Peek(), "```")%2 == 0:
				p.submit(f)
				return true
			}
			return false
		}).
		Placeholder(func() string {
			if f.loading.Get() && f.kind() == state.ContinueRetry {
				return i18n.T("continuechat.runAgainLoading")
			}
			if f.loading.Get() {
				return i18n.T("continuechat.handoffLoading")
			}
			return i18n.T("continuechat.placeholder")
		}).
		Disabled(f.loading.Get).
		OnChange(func() {
			f.waiting.Set(false)
			if !f.uncertain.Peek() {
				f.err.Set("")
			}
		}).
		Style(
			s.Width(s.Fill), s.Padding(2, 0), s.FontSize(sz.Meta), s.LineHeight(1.5),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			s.PlaceholderColor(func() s.Color { return app.Palette.Get().Muted }),
			s.Background(s.Transparent), s.BorderWidth(0), s.Radius(0),
		).
		Key("continue-prompt").
		Label(func() string { return i18n.T("continuechat.placeholder") })
	if f.kind() != state.ContinueHandoff {
		ta.Focus()
	}
}

func (p *page) briefText(f *form) {
	app, sz := p.app, kit.Type(p.app)
	ui.Show(f.loading.Get, func() {
		ui.Row().Style(s.Width(s.Fill), s.Padding(4, 0), s.Gap(8), s.Align(s.Center)).Children(func() {
			ui.Spinner().Style(s.Width(14), s.Height(14))
			ui.Text(func() string { return i18n.T("continuechat.runAgainLoading") }).Key("continue-loading").Style(
				s.FontSize(sz.Body), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		})
	}, func() {
		ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(260)).Children(func() {
			ui.Text(func() string {
				if b := f.brief.Get(); b != nil {
					return b.Prompt
				}
				return ""
			}).Key("continue-brief").Selectable().Style(
				s.FontSize(sz.Meta), s.LineHeight(1.5), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
		})
		ui.Show(func() bool { return f.brief.Get() == nil }, func() {
			kit.Link(app, "continue-retry", func() string { return i18n.T("continuechat.retry") }, func() { p.load(f) })
		}, func() {})
	})
}

func (p *page) actions(f *form) {
	app, sz := p.app, kit.Type(p.app)
	ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.Wrap(true)).Children(func() {
		if f.kind() != state.ContinueRunAgain {
			p.hooks.Attach(app, p.handle(f))
		}
		if f.kind() == state.ContinueHandoff {
			ui.Text(func() string {
				return fmt.Sprintf(i18n.T("continuechat.handoffCount"), utf8.RuneCountInString(f.prompt.Get()))
			}).Style(s.FontSize(sz.Meta), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
		}
		ui.Box().Style(s.Grow(1))
		cancel := func() string { return i18n.T("continuechat.cancel") }
		kit.Button(app, kit.ButtonProps{Key: "continue-cancel", Label: cancel, Height: 32, OnClick: p.cancel}).Tooltip(cancel)
		if f.kind() != state.ContinueFork {
			ui.Show(func() bool { return f.kind() != state.ContinueRunAgain || f.brief.Get() != nil }, func() {
				f.picker.Chip(f.busy.Get)
			}, func() {})
		}
		label := func() string {
			if f.busy.Get() {
				return i18n.T("continuechat.sending")
			}
			if f.waiting.Get() {
				return i18n.T("continuechat.uploading")
			}
			switch f.kind() {
			case state.ContinueRetry:
				return i18n.T("continuechat.retrySend")
			case state.ContinueRunAgain:
				return i18n.T("continuechat.runAgainSend")
			case state.ContinueHandoff:
				return i18n.T("continuechat.handoffSend")
			}
			return i18n.T("continuechat.forkSend")
		}
		kit.Button(app, kit.ButtonProps{
			Key: "continue-submit", Height: 32, Tone: kit.Primary, Label: label,
			Disabled: func() bool { return p.blocked(f) },
			OnClick:  func() { p.submit(f) },
		}).Label(label).Tooltip(label)
	})
}

// startsWorktree says a retry cuts a branch, so where from can be chosen.
func (p *page) startsWorktree(f *form) bool {
	b := f.brief.Get()
	t, _ := p.task(f.c.TaskID)
	if b == nil || t.Kind == "dir" && t.NoProject {
		return false
	}
	if b.CodeOn != nil {
		return !b.CodeOn.InPlace
	}
	return t.Machine != nil || t.Kind == "task"
}

// The stops Tab goes round on a fork, as rove-web's FORK_STOPS.
const (
	stopMessage = iota
	stopAttempts
	stopEngine
	stopBase
	stopCount
)

func (p *page) tabFrom(f *form, from int, mods ui.Modifiers) bool {
	if mods != 0 && mods != ui.Shift {
		return false
	}
	step := 1
	if mods == ui.Shift {
		step = stopCount - 1
	}
	at := (from + step) % stopCount
	if task, _ := p.task(f.c.TaskID); at == stopAttempts && task.WorkspaceOn != "" {
		at = (at + step) % stopCount
	}
	switch at {
	case stopMessage:
		f.message.Focus()
	case stopAttempts:
		f.attemptEl.Focus()
	case stopEngine:
		f.picker.Focus()
	case stopBase:
		f.baseInput.Focus()
	}
	return true
}

func (p *page) baseField(f *form) {
	app, sz := p.app, kit.Type(p.app)
	task, _ := p.task(f.c.TaskID)
	ui.Row().Style(s.Grow(1), s.MinWidth(220), s.Gap(8), s.Align(s.Center)).Children(func() {
		ui.Text(func() string { return i18n.T("continuechat.forkBase") }).Style(
			s.FontSize(sz.Meta), s.SingleLine(true), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		in := ui.TextInput(f.base)
		f.baseInput = *in
		in.OnTextKey(func(k ui.TextKey) bool {
			return k.Key == ui.KeyTab && f.kind() == state.ContinueFork && p.tabFrom(f, stopBase, k.Mods)
		})
		in.Key("continue-base").
			Placeholder(func() string { return branchOf(task) }).
			Label(func() string { return i18n.T("continuechat.forkBase") }).
			Style(
				s.Grow(1), s.MinWidth(0), s.Height(32), s.Padding(0, 10), s.Radius(8), s.FontSize(sz.Body),
				s.Background(func() s.Color { return app.Palette.Get().Paper }),
				s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
	})
}

func (p *page) forkControls(f *form) {
	app, sz := p.app, kit.Type(p.app)
	task, _ := p.task(f.c.TaskID)
	ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Align(s.Center), s.Wrap(true)).Children(func() {
		ui.Row().OnKey(func(ev ui.KeyEvent) bool {
			return ev.Key == ui.KeyTab && p.tabFrom(f, stopEngine, ev.Mods)
		}).Children(func() { f.picker.Chip(f.busy.Get) })
		p.baseField(f)
		if task.WorkspaceOn != "" {
			return
		}
		ui.Row().Style(s.Gap(4), s.Align(s.Center)).Children(func() {
			ui.Text(func() string { return i18n.T("continuechat.forkAttempts") }).Style(
				s.FontSize(sz.Meta), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			// One Tab stop; the arrows move the choice.
			group := ui.Row().Role(ui.RoleRadioGroup).FocusGroup(ui.Horizontal).
				Label(func() string { return i18n.T("continuechat.forkAttempts") }).Style(s.Gap(4))
			group.OnKey(func(ev ui.KeyEvent) bool {
				switch {
				case ev.Key == ui.KeyTab:
					return p.tabFrom(f, stopAttempts, ev.Mods)
				case ev.Key == ui.KeyEnter && ev.Mods == 0:
					p.submit(f)
					return true
				}
				return false
			})
			group.Children(func() {
				for n := 1; n <= 5; n++ {
					name := func() string { return fmt.Sprintf("%s %d", i18n.T("continuechat.forkAttempts"), n) }
					chip := kit.Button(app, kit.ButtonProps{
						Key: fmt.Sprintf("continue-attempt:%d", n), Label: kit.Fixed(fmt.Sprint(n)), Height: 28,
						Chosen:  func() bool { return f.attempts.Get() == n },
						OnClick: func() { f.attempts.Set(n) },
					}).Label(name).Style(s.Width(28), s.Padding(0)).
						Role(ui.RoleRadio).Checked(func() bool { return f.attempts.Get() == n }).
						OnFocus(func(on bool) {
							if on {
								f.attempts.Set(n)
							}
						})
					if f.attempts.Peek() == n {
						chip.Ref(&f.attemptEl)
					}
				}
			})
		})
	})
}
