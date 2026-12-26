package spaces

import (
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/egoist/mygo"
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/desktop"
	"rove-native/internal/editorui"
	"rove-native/internal/icons"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func sidebarView(app *state.App, m *Model) {
	sz := editorui.TypeScale(app)
	ui.Show(func() bool { m.rev.Get(); return len(m.spaces) > 0 }, func() {
		ui.Dynamic(func() {
			m.rev.Get()
			if len(m.spaces) == 0 {
				return
			}
			ui.Column().Style(s.Width(s.Fill), s.Padding(2, 8, 6, 8), s.Gap(1)).Children(func() {
				for _, info := range m.spaces {
					sp := info
					hover := ui.NewSignal(false)
					active := func() bool {
						return app.Page.Get() == "spaces" && m.selected == sp.Space
					}
					row := ui.ButtonBase().Key("space-row:"+sp.Space).Role(ui.RoleButton).
						Label(func() string { return sp.Title }).
						Tooltip(func() string { return sp.Space }).
						OnHover(hover.Set).
						OnClick(func() {
							m.selected = sp.Space
							m.bump()
							app.Page.Set("spaces")
							m.ensureLive(sp.Space)
						}).Style(
						s.Width(s.Fill), s.Height(28), s.Padding(0, 8), s.Gap(6), s.Align(s.Center), s.Justify(s.Start),
						s.Radius(8), s.Cursor(s.CursorPointer),
						s.Background(func() s.Color {
							if active() {
								return app.Palette.Get().AccentSoft
							}
							if hover.Get() {
								return app.Palette.Get().Hover
							}
							return s.Transparent
						}),
					)
					row.Children(func() {
						icons.Icon("planet").Style(
							s.Width(14), s.Height(14),
							s.TextColor(func() s.Color {
								if active() {
									return app.Palette.Get().Accent
								}
								return app.Palette.Get().Muted
							}),
						)
						ui.Text(sp.Title).Style(
							s.FontSize(sz.Meta), s.Grow(1), s.MinWidth(0), s.SingleLine(true), s.Justify(s.Start),
							s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
						)
					})
				}
			})
		})
	}, func() {})
}

func pageView(app *state.App, m *Model) {
	if c := ui.Current(); c != nil {
		m.ctx = c
	}
	ui.Watch(app.Palette.Get, func(_, _ theme.Palette) {
		for _, l := range m.live {
			if l.host != nil && l.host.started {
				l.emit(map[string]any{"type": "theme", "theme": l.theme()})
			}
		}
	})
	ui.DynamicOn(func() string {
		m.rev.Get()
		return m.selected
	}, func(space string) {
		if space == "" {
			editorui.PlaceholderLine(app, func() string { return tr("spaces.noSpaces") })
			return
		}
		l := m.ensureLive(space)
		spaceView(app, m, l)
	})
	shareDialog(app, m)
	versionsDialog(app, m)
}

func spaceView(app *state.App, m *Model, l *liveSpace) {
	sz := editorui.TypeScale(app)
	ui.AfterFrame(func() {
		if !l.opened && !l.loading {
			l.open()
		}
	})
	ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
		ui.Row().Style(
			s.Width(s.Fill), s.Height(38), s.Padding(4, 12), s.Gap(6), s.Align(s.Center),
			s.BorderWidth(0, 0, 1, 0),
			s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		).Children(func() {
			ui.Text(func() string {
				if l.info.Title != "" {
					return l.info.Title
				}
				return l.space
			}).Style(s.FontSize(sz.Title), s.FontWeight(s.Medium), s.Grow(1), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
			editorui.IconButton(app, "repeat", "spaces.versions.name", "space-versions-open", func() {
				m.openVersions(l.space)
			})
			editorui.IconButton(app, "send", "spaces.share.button", "space-share-open", func() {
				m.openShare(l.space)
			})
		})
		ui.Show(func() bool {
			l.revSig.Get()
			return l.failed != ""
		}, func() {
			editorui.ErrorRow(app, func() string {
				l.revSig.Get()
				return l.failed
			}, func() {
				l.triedGood = false
				l.open()
			}, "space-retry", 8, 12, 8, 12)
		}, func() {})
		ui.Show(func() bool {
			h := l.host
			return h != nil && h.pendingOpen.Get() != ""
		}, func() {
			ui.Row().Style(
				s.Width(s.Fill), s.Padding(6, 12), s.Gap(8), s.Align(s.Center),
				s.Background(func() s.Color { return app.Palette.Get().Warning.Alpha(0.12) }),
			).Children(func() {
				ui.Text(func() string {
					return fill(tr("spaces.wantsOpen"), "address", l.host.pendingOpen.Get())
				}).Style(s.FontSize(sz.Meta), s.Grow(1), s.Wrap(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
				ui.Button(func() string { return tr("docNotes.cancel") }).OnClick(func() {
					l.host.pendingOpen.Set("")
				}).Style(editorui.ButtonStyle(app, 26)...)
				ui.Button(func() string { return tr("spaces.open") }).OnClick(func() {
					u := l.host.pendingOpen.Peek()
					l.host.pendingOpen.Set("")
					_ = desktop.OpenURL(u)
				}).Style(editorui.PrimaryButtonStyle(app, 26)...)
			})
		}, func() {})
		ui.Show(func() bool {
			h := l.host
			return h != nil && h.runConfirm.Get() != nil
		}, func() {
			ui.Column().Style(
				s.Width(s.Fill), s.Padding(8, 12), s.Gap(6),
				s.Background(func() s.Color { return app.Palette.Get().Inset }),
				s.BorderWidth(0, 0, 1, 0),
				s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			).Children(func() {
				cf := func() *runConfirm {
					if l.host == nil {
						return nil
					}
					return l.host.runConfirm.Get()
				}
				ui.Text(func() string {
					c := cf()
					if c == nil {
						return ""
					}
					return fill(tr("spaces.runAsk"), "job", c.Job.Label)
				}).Style(s.FontSize(sz.Meta), s.FontWeight(s.Medium),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
				ui.Text(func() string { return tr("spaces.runWhy") }).Style(
					s.FontSize(sz.Meta), s.Wrap(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
				ui.Text(func() string {
					c := cf()
					if c == nil {
						return ""
					}
					return c.Prompt
				}).Selectable().Style(s.FontSize(sz.Meta), s.Wrap(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
				ui.Row().Style(s.Width(s.Fill), s.Gap(6)).Children(func() {
					ui.Button(func() string { return tr("spaces.run") }).Key("space-run-confirm").OnClick(func() {
						l.host.confirmRun()
					}).Style(editorui.PrimaryButtonStyle(app, 26)...)
					ui.Button(func() string { return tr("docNotes.cancel") }).Key("space-run-cancel").OnClick(func() {
						l.host.runConfirm.Set(nil)
					}).Style(editorui.ButtonStyle(app, 26)...)
				})
			})
		}, func() {})
		ui.Show(func() bool {
			h := l.host
			return h != nil && h.pageErr.Get() != ""
		}, func() {
			ui.Column().Style(s.Width(s.Fill), s.Padding(4, 12), s.Gap(4)).Children(func() {
				editorui.ErrorRow(app, func() string {
					return fill(tr("spaces.broken"), "error", l.host.pageErr.Get())
				}, func() {
					l.host.pageErr.Set("")
					l.host.errs = nil
					l.host.reported = false
					l.triedGood = false
					l.loadPage(l.version)
				}, "space-page-retry", 0, 0, 0, 0)
			})
		}, func() {})
		ui.Show(func() bool {
			l.revSig.Get()
			return l.html != ""
		}, func() {
			ui.DynamicOn(func() string {
				return fmt.Sprintf("%s|%d|%d", l.space, l.version, len(l.html))
			}, func(key string) {
				mountSpaceHost(app, l)
			})
		}, func() {
			ui.Show(func() bool {
				l.revSig.Get()
				return l.version == 0 && l.failed == ""
			}, func() {
				editorui.PendingRows(app, 6, 12, 16, 12, 16)
			}, func() {})
		})
	})
}

func mountSpaceHost(app *state.App, l *liveSpace) {
	win := mygo.CurrentWindow()
	if win == nil {
		editorui.PlaceholderLine(app, func() string { return tr("spaces.empty") })
		return
	}
	view, err := win.NewWebView(mygo.WebViewOptions{
		Page: mygo.PageOptions{
			RuntimeName:    "__roveSpaceRuntime",
			PreloadScript:  spacePreload,
			TrustedOrigins: []string{},
			Session:        mygo.NewEphemeralSession(),
			DevTools:       mygo.DevToolsDisabled,
		},
	})
	if err != nil {
		editorui.PlaceholderLine(app, func() string { return tr("artifact.windowOnly") })
		return
	}
	page := view.Page()
	hostsMu.Lock()
	host := l.host
	host.view = view
	host.page = page
	host.started = false
	host.errs = nil
	host.reported = false
	hosts[page] = host
	hostsMu.Unlock()
	ui.OnCleanup(func() {
		hostsMu.Lock()
		delete(hosts, page)
		hostsMu.Unlock()
		view.Destroy()
		if host.docPath != "" {
			_ = os.RemoveAll(filepath.Dir(host.docPath))
			host.docPath = ""
		}
		host.view = nil
		host.page = nil
		host.started = false
		if host.timer != nil {
			host.timer.Stop()
			host.timer = nil
		}
	})
	page.SetWindowOpenHandler(func(mygo.WindowOpenRequest) *mygo.WindowOptions { return nil })
	page.SetPermissionHandler(func(mygo.PermissionRequest) bool { return false })
	page.OnWillNavigate(func(e *mygo.NavigateEvent) {
		if e.URL == "about:blank" || isOwnPage(e.URL, host.docPath) {
			return
		}
		e.PreventDefault()
	})
	mode := "light"
	if app.Palette.Peek().Dark {
		mode = "dark"
	}
	doc := l.html
	if !strings.Contains(strings.ToLower(doc), "<!doctype") {
		doc = "<!doctype html>" + doc
	}
	doc = `<style>:where(html,body){color-scheme:` + mode + `;background:canvas;color:canvastext}</style>` + doc
	ui.AfterFrame(func() {
		if host.docPath != "" {
			return
		}
		dir, err := os.MkdirTemp("", "rove-space-page-")
		if err != nil {
			return
		}
		if real, err := filepath.EvalSymlinks(dir); err == nil {
			dir = real
		}
		path := filepath.Join(dir, "index.html")
		if err := os.WriteFile(path, []byte(doc), 0o600); err != nil {
			_ = os.RemoveAll(dir)
			return
		}
		host.docPath = path
		_ = page.LoadFile(path)
	})
	ui.WebView(view).Style(s.Grow(1), s.Width(s.Fill), s.MinHeight(0))
}

func isOwnPage(raw, docPath string) bool {
	u, err := url.Parse(raw)
	return err == nil && docPath != "" && u.Scheme == "file" && filepath.Clean(u.Path) == docPath
}

func shareDialog(app *state.App, m *Model) {
	sz := editorui.TypeScale(app)
	ui.Dialog(m.shareOpen, func(panel ui.Element) {
		panel.Style(
			s.Width(560), s.MaxWidth(s.Percent(92)), s.MaxHeight(s.Percent(86)),
			s.Padding(16), s.Gap(10),
		)
		ui.Text(func() string { return tr("spaces.share.title") }).Style(
			s.FontSize(sz.Title), s.FontWeight(s.Bold),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		ui.Text(func() string { return tr("spaces.share.lead") }).Style(
			s.FontSize(sz.Meta), s.Wrap(true), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		ui.Text(func() string {
			m.shareFreshSig.Get()
			if l := m.live[m.shareSpace]; l != nil && len(l.sessions) > 0 {
				titles := make([]string, 0, len(l.sessions))
				for _, session := range l.sessions {
					titles = append(titles, session.Title)
				}
				return fill(tr("spaces.share.sessions"), "titles", strings.Join(titles, tr("spaces.share.comma")))
			}
			return tr("spaces.share.anySession")
		}).Style(s.FontSize(sz.Meta), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
		ui.Show(func() bool { return m.shareLoading.Get() }, func() {
			editorui.PendingRows(app, 4, 4, 0, 4, 0)
		}, func() {
			ui.Show(func() bool { return m.shareErr.Get() != "" && len(m.shareLinks.Get()) == 0 }, func() {
				editorui.ErrorRow(app, func() string { return m.shareErr.Get() }, func() { m.openShare(m.shareSpace) },
					"space-share-retry", 0, 0, 0, 0)
			}, func() {
				ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(380)).Children(func() {
					ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
						ui.Dynamic(func() {
							m.shareFreshSig.Get()
							links := append([]SpaceLink(nil), m.shareLinks.Get()...)
							roles := []string{"view", "operate"}
							for _, role := range roles {
								r := role
								var link *SpaceLink
								for i := range links {
									if links[i].Role == r {
										one := links[i]
										link = &one
										break
									}
								}
								fresh := m.shareFresh[r]
								ui.Column().Style(
									s.Width(s.Fill), s.Padding(8, 10), s.Gap(4), s.Radius(8),
									s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
								).Children(func() {
									ui.Text(func() string { return tr("spaces.share." + r) }).Style(
										s.FontSize(sz.Body), s.FontWeight(s.Medium),
										s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
									)
									ui.Text(func() string {
										if link == nil {
											return tr("spaces.share." + r + "Hint")
										}
										if link.OpenedAt == nil {
											return tr("spaces.share.unopened")
										}
										return fill(tr("spaces.share.opened"), "time", clockOf(*link.OpenedAt))
									}).Style(s.FontSize(sz.Meta),
										s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
									if fresh != "" {
										ui.Text(fresh).Selectable().Style(
											s.FontSize(sz.Meta), s.Height(28), s.Padding(4, 8), s.Radius(6),
											s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
											s.SingleLine(true),
											s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
										)
									} else if link != nil {
										ui.Text(func() string { return tr("guest.remakeHint") }).Style(
											s.FontSize(sz.Meta),
											s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
										)
									}
									ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center)).Children(func() {
										if link != nil {
											ui.Button(func() string { return tr("guest.stop") }).Key("space-share-stop:" + r).
												Disabled(func() bool { return m.shareBusy.Get() }).
												OnClick(func() { m.stopShare(r) }).
												Style(editorui.LinkButtonStyle(app, sz)...)
										}
										if fresh != "" {
											ui.Button(func() string { return tr("guest.copy") }).Key("space-share-copy:" + r).
												OnClick(func() {
													if c := ui.Current(); c != nil {
														c.Clipboard().SetText(fresh)
														c.Toast(trPeek("spaces.copied"))
													}
												}).Style(editorui.PrimaryButtonStyle(app, 26)...)
										} else {
											label := "guest.make"
											if link != nil {
												label = "guest.remake"
											}
											ui.Button(func() string { return tr(label) }).Key("space-share-make:" + r).
												Disabled(func() bool { return m.shareBusy.Get() }).
												OnClick(func() { m.makeShare(r) }).
												Style(editorui.ButtonStyle(app, 26)...)
										}
									})
								})
							}
						})
					})
				})
			})
		})
		ui.Show(func() bool { return m.shareErr.Get() != "" }, func() {
			ui.Text(func() string { return m.shareErr.Get() }).Style(
				s.FontSize(sz.Meta), s.Wrap(true),
				s.TextColor(func() s.Color { return editorui.ErrorInk(app) }),
			)
		}, func() {})
	})
}

func clockOf(ms int64) string {
	if ms <= 0 {
		return ""
	}
	return time.UnixMilli(ms).Format("15:04")
}

func versionsDialog(app *state.App, m *Model) {
	sz := editorui.TypeScale(app)
	ui.Dialog(m.versionsOpen, func(panel ui.Element) {
		panel.Style(
			s.Width(520), s.MaxWidth(s.Percent(92)), s.MaxHeight(s.Percent(86)),
			s.Padding(16), s.Gap(10),
		)
		ui.Text(func() string { return tr("spaces.versions.name") }).Style(
			s.FontSize(sz.Title), s.FontWeight(s.Bold),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		ui.Show(func() bool { return m.versionsLoading.Get() && len(m.versionsList.Get()) == 0 }, func() {
			editorui.PendingRows(app, 4, 4, 0, 4, 0)
		}, func() {
			ui.Show(func() bool { return m.versionsErr.Get() != "" && len(m.versionsList.Get()) == 0 }, func() {
				editorui.ErrorRow(app, func() string { return m.versionsErr.Get() }, func() { m.loadVersions() },
					"space-versions-retry", 0, 0, 0, 0)
			}, func() {
				ui.Show(func() bool { return len(m.versionsList.Get()) == 0 }, func() {
					editorui.PlaceholderLine(app, func() string { return tr("spaces.versions.none") })
				}, func() {
					ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(380)).Children(func() {
						ui.Column().Style(s.Width(s.Fill), s.Gap(4)).Children(func() {
							ui.Dynamic(func() {
								m.versionsRev.Get()
								versions := append([]SpaceVersion(nil), m.versionsList.Get()...)
								info, _ := m.spaceInfo(m.versionsSpace)
								for i, one := range versions {
									v := one
									newest := i == 0
									current := v.Version == info.Good
									ui.Column().Style(
										s.Width(s.Fill), s.Padding(6, 8), s.Gap(4), s.Radius(8),
										s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
									).Children(func() {
										ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center)).Children(func() {
											ui.Text(fill(tr("spaces.versions.one"), "n", fmt.Sprint(v.Version))).Style(
												s.FontSize(sz.Meta), s.FontWeight(s.Medium),
												s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
											)
											if current {
												ui.Text(func() string { return tr("spaces.versions.current") }).Style(
													s.FontSize(sz.Meta),
													s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
												)
											}
											if !v.Good {
												ui.Text(func() string { return tr("spaces.versions.notGoodYet") }).Style(
													s.FontSize(sz.Meta),
													s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
												)
											}
											ui.Box().Style(s.Grow(1))
											ui.Text(func() string { return ageOfMillis(v.At) }).Style(
												s.FontSize(sz.Meta),
												s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
											)
										})
										ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Wrap(true)).Children(func() {
											if !newest {
												ui.Button(func() string { return tr("spaces.versions.back") }).
													Key(fmt.Sprintf("space-version-page-%d", v.Version)).
													Disabled(func() bool { return m.versionsBusy.Get() }).
													OnClick(func() { m.restoreSpace(v.Version, false) }).
													Style(editorui.ButtonStyle(app, 24)...)
											}
											if v.Rev != nil {
												ui.Button(func() string { return tr("spaces.versions.both") }).
													Key(fmt.Sprintf("space-version-both-%d", v.Version)).
													Disabled(func() bool { return m.versionsBusy.Get() }).
													OnClick(func() { m.restoreSpace(v.Version, true) }).
													Style(editorui.ButtonStyle(app, 24)...)
											}
										})
									})
								}
							})
						})
					})
				})
			})
			ui.Show(func() bool {
				info, _ := m.spaceInfo(m.versionsSpace)
				return info.Shared
			}, func() {
				ui.Column().Style(s.Width(s.Fill), s.Padding(6, 0, 0, 0), s.Gap(6)).Children(func() {
					ui.Text(func() string { return tr("spaces.versions.clear") }).Style(
						s.FontSize(sz.Meta), s.FontWeight(s.Medium),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
					ui.Text(func() string { return tr("spaces.versions.clearBody") }).Style(
						s.FontSize(sz.Meta), s.Wrap(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
					ui.Row().Style(s.Width(s.Fill), s.Gap(6)).Children(func() {
						ui.Button(func() string { return tr("spaces.versions.clear") }).
							Disabled(func() bool { return m.versionsBusy.Get() }).
							OnClick(func() { m.clearShared("before") }).
							Style(editorui.ButtonStyle(app, 24)...)
						ui.Button(func() string { return tr("spaces.versions.empty") }).
							Disabled(func() bool { return m.versionsBusy.Get() }).
							OnClick(func() { m.clearShared("empty") }).
							Style(editorui.ButtonStyle(app, 24)...)
					})
				})
			}, func() {})
		})
		ui.Show(func() bool { return m.versionsErr.Get() != "" }, func() {
			ui.Text(func() string { return m.versionsErr.Get() }).Style(
				s.FontSize(sz.Meta), s.Wrap(true),
				s.TextColor(func() s.Color { return editorui.ErrorInk(app) }),
			)
		}, func() {})
		ui.Show(func() bool { return m.versionsMsg.Get() != "" }, func() {
			ui.Text(func() string { return m.versionsMsg.Get() }).Style(
				s.FontSize(sz.Meta), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		}, func() {})
	})
}

func ageOfMillis(ms int64) string {
	if ms <= 0 {
		return ""
	}
	return time.UnixMilli(ms).Format("01-02 15:04")
}
