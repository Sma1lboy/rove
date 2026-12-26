package chat

import (
	"fmt"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func (m *Model) rewindDialog(app *state.App) {
	st := m.Rewind
	ui.Dialog(st.open, func(panel ui.Element) {
		panel.Key("rewind-dialog").Label(func() string { return i18n.T("chat.rewind.title") }).Style(
			s.Width(620), s.MaxWidth(s.Percent(94)), s.MaxHeight(s.Percent(88)),
			s.Padding(20), s.Gap(12), s.Radius(12), s.Overflow(s.Clip),
			s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		)
		panel.OverlayShortcut(0, ui.KeyEscape, func() { st.open.Set(false) })
		panel.Children(func() {
			ui.Text(i18n.T("chat.rewind.title")).Style(
				s.FontSize(16), s.FontWeight(s.Semibold), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			ui.Text(func() string { return st.quote.Get() }).Style(
				s.FontSize(bodySize(app)), s.LineHeight(1.4), s.Wrap(true), s.MaxLines(2),
				s.PaddingLeft(8), s.BorderWidth(0, 0, 0, 2),
				s.BorderColor(func() s.Color { return app.Palette.Get().LineActive }),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			ui.Show(func() bool { return st.loading.Get() }, func() {
				ui.Row().Style(s.Width(s.Fill), s.Padding(16), s.Gap(8), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
					ui.Spinner()
					ui.Text(i18n.T("chat.rewind.loading")).Style(
						s.FontSize(metaSize(app)), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				})
			}, func() {
				ui.Show(func() bool { return st.failed.Get() != "" }, func() {
					ui.Column().Style(s.Gap(8)).Children(func() {
						ui.Text(func() string { return st.failed.Get() }).Style(
							s.FontSize(bodySize(app)), s.Wrap(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Error }),
						)
						ui.Button(i18n.T("chat.retry")).Key("rewind-retry").
							OnClick(m.loadRewind).
							Style(s.Height(28), s.Padding(0, 12), s.Radius(8))
					})
				}, func() {
					p := st.preview.Get()
					if p == nil {
						return
					}
					choices := rewindChoices(p)
					part := st.part.Get()
					if !containsString(choices, part) && len(choices) > 0 {
						part = choices[0]
					}
					files := p.Files.Available && part != "conversation"
					idle := rewindIdle(p, part, st.hand.Get())
					ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(360)).Children(func() {
						ui.Column().Style(s.Width(s.Fill), s.Gap(10)).Children(func() {
							if len(choices) > 1 {
								ui.Column().Style(s.Gap(4)).Children(func() {
									ui.Text(i18n.T("chat.rewind.what")).Style(
										s.FontSize(metaSize(app)), s.FontWeight(s.Medium),
										s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
									)
									ui.Row().Style(s.Gap(6), s.Align(s.Center)).Children(func() {
										for _, choice := range choices {
											c := choice
											ui.Button(func() string { return i18n.T("chat.rewind." + c) }).
												Key("rewind-part:"+c).
												Label(func() string { return i18n.T("chat.rewind." + c) }).
												OnClick(func() { st.part.Set(c) }).
												Style(
													s.Height(30), s.Padding(0, 12), s.Radius(8), s.FontSize(12),
													s.Background(func() s.Color {
														if st.part.Get() == c {
															return app.Palette.Get().Accent
														}
														return app.Palette.Get().Paper
													}),
													s.TextColor(func() s.Color {
														if st.part.Get() == c {
															return app.Palette.Get().Paper
														}
														return app.Palette.Get().Muted
													}),
													s.BorderWidth(1),
													s.BorderColor(func() s.Color {
														if st.part.Get() == c {
															return app.Palette.Get().Accent
														}
														return app.Palette.Get().Line
													}),
												)
										}
									})
								})
							}
							if !p.Conversation.Available {
								rewindNote(app, rewindWhy(p.Conversation.Reason), "ink")
							}
							if !p.Files.Available {
								rewindNote(app, rewindWhy(p.Files.Reason), "ink")
							}
							if p.Files.Available && !containsString(choices, "files") {
								rewindNote(app, i18n.T("chat.rewind.noFiles"), "ink")
							}
							if files {
								rewindFilePlan(app, st, p.Files)
							}
							if p.Running {
								rewindNote(app, i18n.T("chat.rewind.stops"), "ink")
							}
							if p.Commands && (p.Running || part != "files") {
								rewindNote(app, i18n.T("chat.rewind.stopsCommands"), "ink")
							}
							rewindNote(app, i18n.T("chat.rewind.outside"), "subtle")
						})
					})
					ui.Show(func() bool { return st.err.Get() != "" }, func() {
						ui.Text(func() string { return st.err.Get() }).Key("rewind-error").Style(
							s.FontSize(bodySize(app)), s.Wrap(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Error }),
						)
					}, func() {})
					ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Justify(s.End), s.Align(s.Center)).Children(func() {
						ui.Button(func() string { return i18n.T("continuechat.cancel") }).Key("rewind-cancel").
							OnClick(func() { st.open.Set(false) }).
							Style(
								s.Height(30), s.Padding(0, 12), s.Radius(8), s.FontSize(13),
								s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
								s.Background(func() s.Color { return app.Palette.Get().Paper }),
								s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
							)
						ui.Button(func() string {
							if st.busy.Get() {
								return i18n.T("chat.rewind.going")
							}
							return i18n.T("chat.rewind.act")
						}).Key("rewind-submit").
							Disabled(func() bool { return st.busy.Get() || len(choices) == 0 || (part == "files" && idle) }).
							OnClick(func() { m.submitRewind() }).
							Style(
								s.Height(30), s.Padding(0, 14), s.Radius(8), s.FontSize(13), s.FontWeight(s.Medium),
								s.TextColor(func() s.Color { return app.Palette.Get().Paper }),
								s.Background(func() s.Color { return app.Palette.Get().Accent }),
							)
					})
				})
			})
		})
	})
}

func rewindNote(app *state.App, text, tone string) {
	ui.Text(text).Style(
		s.FontSize(metaSize(app)), s.LineHeight(1.45), s.Wrap(true),
		s.TextColor(func() s.Color {
			p := app.Palette.Get()
			switch tone {
			case "warning":
				return p.Warning
			case "muted":
				return p.Muted
			case "subtle":
				return p.Subtle
			}
			return p.Ink
		}),
	)
}

func rewindFilePlan(app *state.App, st *rewindState, files rewindFiles) {
	groups := map[string][]rewindFile{}
	for _, f := range files.List {
		groups[f.Owner] = append(groups[f.Owner], f)
	}
	section := func(owner, title string, tone string) {
		list := groups[owner]
		if len(list) == 0 {
			return
		}
		rewindNote(app, fmt.Sprintf(i18n.T("chat.rewind."+title), len(list)), tone)
		for _, f := range list {
			line := f.Path
			if f.Change == "added" {
				line += " · " + i18n.T("chat.rewind.wasAdded")
			} else if f.Change == "deleted" {
				line += " · " + i18n.T("chat.rewind.wasDeleted")
			}
			if f.Added != nil {
				line += fmt.Sprintf(" +%d", *f.Added)
			}
			if f.Removed != nil {
				line += fmt.Sprintf(" −%d", *f.Removed)
			}
			ui.Text(line).Style(
				s.Font("monospace"), s.FontSize(metaSize(app)), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		}
	}
	section("mine", "goBack", "muted")
	if len(groups["mine"]) > 0 {
		rewindNote(app, i18n.T("chat.rewind.whileWorking"), "subtle")
	}
	section("mixed", "mixed", "warning")
	if len(groups["hand"]) > 0 {
		ui.Row().Key("rewind-hand").Role(ui.RoleCheckBox).Focusable().
			Checked(func() bool { return st.hand.Get() }).
			Label(func() string { return fmt.Sprintf(i18n.T("chat.rewind.hand"), len(groups["hand"])) }).
			OnClick(func() { st.hand.Set(!st.hand.Get()) }).
			Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.Cursor(s.CursorPointer)).Children(func() {
			ui.Box().Style(
				s.Width(16), s.Height(16), s.NoShrink(true), s.Radius(3), s.BorderWidth(1),
				s.Align(s.Center), s.Justify(s.Center),
				s.Background(func() s.Color {
					if st.hand.Get() {
						return app.Palette.Get().Accent
					}
					return app.Palette.Get().Inset
				}),
				s.BorderColor(func() s.Color {
					if st.hand.Get() {
						return app.Palette.Get().Accent
					}
					return app.Palette.Get().Line
				}),
			).Children(func() {
				ui.Show(func() bool { return st.hand.Get() }, func() {
					ui.Text("✓").Style(s.FontSize(metaSize(app)), s.TextColor(func() s.Color { return app.Palette.Get().Paper }))
				}, func() {})
			})
			ui.Text(fmt.Sprintf(i18n.T("chat.rewind.hand"), len(groups["hand"]))).Style(
				s.FontSize(metaSize(app)), s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
		})
		rewindNote(app, i18n.T("chat.rewind.handKept"), "subtle")
		section("hand", "hand", "ink")
	}
	section("missing", "missing", "muted")
	if kept := append(append(groups["other"], groups["upstream"]...), groups["ignored"]...); len(kept) > 0 {
		groups["kept"] = kept
		open := st.kept
		co := ui.CollapsibleBase(open)
		label := func() string { return fmt.Sprintf(i18n.T("chat.rewind.kept"), len(kept)) }
		co.Trigger.Key("rewind-kept").Label(label).Style(s.Width(s.Fill), s.Padding(0), s.Gap(4), s.Align(s.Center)).Children(func() {
			ui.Text(func() string {
				if open.Get() {
					return "▾ " + label()
				}
				return "▸ " + label()
			}).Style(s.FontSize(metaSize(app)), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
		})
		co.Panel(func(panel ui.Element) {
			panel.Style(s.Width(s.Fill))
			for _, f := range kept {
				ui.Text(f.Path).Style(
					s.Font("monospace"), s.FontSize(metaSize(app)), s.Wrap(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			}
		})
	}
	for _, f := range files.List {
		if f.Staged {
			rewindNote(app, i18n.T("chat.rewind.staged"), "warning")
			break
		}
	}
	if files.Old {
		rewindNote(app, i18n.T("chat.rewind.old"), "warning")
	}
	if files.Large != nil && files.Large.Count > 0 {
		names := strings.Join(files.Large.Names, ", ")
		if files.Large.Count > len(files.Large.Names) {
			names = fmt.Sprintf(i18n.T("chat.rewind.andMore"), names, files.Large.Count-len(files.Large.Names))
		}
		rewindNote(app, fmt.Sprintf(i18n.T("chat.rewind.large"), names), "muted")
	}
	if len(files.Repos) > 0 {
		rewindNote(app, fmt.Sprintf(i18n.T("chat.rewind.repos"), strings.Join(files.Repos, ", ")), "muted")
	}
	if files.Cut != nil {
		rewindNote(app, fmt.Sprintf(i18n.T("chat.rewind.cut"), *files.Cut), "warning")
	}
	if len(files.Aside) > 0 {
		rewindNote(app, fmt.Sprintf(i18n.T("chat.rewind.aside"), len(files.Aside)), "muted")
		ui.Text(strings.Join(files.Aside, "\n")).Style(
			s.Font("monospace"), s.FontSize(metaSize(app)), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
	}
	if files.Commits > 0 {
		if files.Pushed > 0 {
			rewindNote(app, fmt.Sprintf(i18n.T("chat.rewind.commitsPushed"), files.Commits, files.Pushed), "muted")
		} else {
			rewindNote(app, fmt.Sprintf(i18n.T("chat.rewind.commits"), files.Commits), "muted")
		}
	}
}
