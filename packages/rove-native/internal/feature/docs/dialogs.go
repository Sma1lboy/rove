package docs

import (
	"fmt"
	"net/url"
	"os"
	"strings"

	"github.com/egoist/mygo"
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/desktop"
	"rove-native/internal/editorui"
	"rove-native/internal/state"
)

const shareSetupURL = "https://github.com/Sma1lboy/rove/blob/main/docs/SHARING.md#setting-up-the-page-server"

func styleDialog(panel ui.Element, width float32) {
	panel.Style(
		s.Width(width), s.MaxWidth(s.Percent(92)), s.MaxHeight(s.Percent(86)),
		s.Padding(16), s.Gap(10),
	)
}

func dialogHeading(app *state.App, text func() string) ui.Element {
	sz := editorui.TypeScale(app)
	return ui.Text(text).Style(
		s.FontSize(sz.Title), s.FontWeight(s.Bold),
		s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
	)
}

func dialogHint(app *state.App, text func() string) ui.Element {
	sz := editorui.TypeScale(app)
	return ui.Text(text).Style(
		s.FontSize(sz.Meta), s.LineHeight(1.5), s.Wrap(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
	)
}

func dialogErrorText(app *state.App, msg func() string) {
	sz := editorui.TypeScale(app)
	ui.Show(func() bool { return strings.TrimSpace(msg()) != "" }, func() {
		ui.Text(msg).Selectable().Style(
			s.FontSize(sz.Meta), s.Wrap(true),
			s.TextColor(func() s.Color { return editorui.ErrorInk(app) }),
		)
	}, func() {})
}

func dialogActions(app *state.App, children func()) ui.Element {
	return ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Justify(s.End), s.Align(s.Center)).Children(children)
}

func fieldLabel(app *state.App, text func() string) ui.Element {
	sz := editorui.TypeScale(app)
	return ui.Text(text).Style(
		s.FontSize(sz.Meta), s.FontWeight(s.Medium),
		s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
	)
}

func newDocDialog(app *state.App, m *Model) {
	sz := editorui.TypeScale(app)
	ui.Dialog(m.newOpen, func(panel ui.Element) {
		styleDialog(panel, 420)
		dialogHeading(app, func() string { return tr("docs.newTitle") })
		fieldLabel(app, func() string { return tr("docs.nameHint") })
		in := ui.TextInput(m.newName)
		in.Placeholder(func() string { return tr("docs.nameHint") }).
			OnSubmit(func() { m.submitNew() }).
			Label(func() string { return tr("docs.newTitle") }).
			Key("doc-new-name").
			Style(editorui.InputStyle(app, sz)...)
		in.Focus()
		dialogErrorText(app, func() string { return m.newErr.Get() })
		dialogActions(app, func() {
			ui.Button(func() string { return tr("docNotes.cancel") }).Key("doc-new-cancel").
				OnClick(func() { m.newOpen.Set(false) }).Style(editorui.ButtonStyle(app, 28)...)
			ui.Button(func() string { return tr("docs.create") }).Key("doc-new-create").
				Disabled(func() bool {
					return m.newBusy.Get() || strings.TrimSpace(m.newName.Get()) == ""
				}).
				OnClick(func() { m.submitNew() }).Style(editorui.PrimaryButtonStyle(app, 28)...)
		})
	})
}

func renameDocDialog(app *state.App, m *Model) {
	sz := editorui.TypeScale(app)
	ui.Dialog(m.renameOpen, func(panel ui.Element) {
		styleDialog(panel, 420)
		dialogHeading(app, func() string { return tr("docs.renameTitle") })
		in := ui.TextInput(m.renameName)
		in.Placeholder(func() string { return tr("docs.nameHint") }).
			OnSubmit(func() { m.submitRename() }).
			Label(func() string { return tr("docs.renameTitle") }).
			Key("doc-rename-name").
			Style(editorui.InputStyle(app, sz)...)
		in.Focus()
		dialogErrorText(app, func() string { return m.renameErr.Get() })
		dialogActions(app, func() {
			ui.Button(func() string { return tr("docNotes.cancel") }).Key("doc-rename-cancel").
				OnClick(func() { m.renameOpen.Set(false) }).Style(editorui.ButtonStyle(app, 28)...)
			ui.Button(func() string { return tr("docs.renameSubmit") }).Key("doc-rename-submit").
				Disabled(func() bool {
					return m.renameBusy.Get() || strings.TrimSpace(m.renameName.Get()) == ""
				}).
				OnClick(func() { m.submitRename() }).Style(editorui.PrimaryButtonStyle(app, 28)...)
		})
	})
}

func importDocDialog(app *state.App, m *Model) {
	sz := editorui.TypeScale(app)
	ui.Dialog(m.importOpen, func(panel ui.Element) {
		styleDialog(panel, 560)
		dialogHeading(app, func() string { return tr("docs.importTitle") })
		dialogHint(app, func() string { return tr("docs.importLead") })
		fieldLabel(app, func() string { return tr("docs.importPath") })
		pathIn := ui.TextInput(m.importPath)
		pathIn.Placeholder(func() string { return tr("docs.importHint") }).
			OnSubmit(func() { m.submitImport() }).
			Label(func() string { return tr("docs.importPath") }).
			Key("doc-import-path").
			Style(editorui.InputStyle(app, sz)...)
		pathIn.Focus()
		ui.Column().Style(
			s.Width(s.Fill), s.MaxHeight(180), s.BorderWidth(1), s.Radius(8),
			s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		).Children(func() {
			ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(176)).Children(func() {
				ui.Column().Style(s.Width(s.Fill), s.Padding(4), s.Gap(2)).Children(func() {
					ui.Show(func() bool { return m.importFilesLoad.Get() }, func() {
						editorui.PendingRows(app, 3, 4, 4, 4, 4)
					}, func() {
						ui.Show(func() bool { return m.importFilesErr.Get() != "" }, func() {
							dialogErrorText(app, func() string { return m.importFilesErr.Get() })
						}, func() {
							rows := func() []string {
								q := strings.ToLower(strings.TrimSpace(m.importPath.Get()))
								if q != "" {
									q = strings.ToLower(nameFromPath(q))
									if i := strings.LastIndexAny(strings.ToLower(strings.TrimSpace(m.importPath.Get())), "/\\"); i >= 0 {
										q = strings.ToLower(strings.TrimSpace(m.importPath.Get()))
									}
								}
								var out []string
								for _, f := range m.importFiles.Get() {
									low := strings.ToLower(f)
									if !strings.HasSuffix(low, ".md") && !strings.HasSuffix(low, ".markdown") {
										continue
									}
									if q != "" && !strings.Contains(low, q) {
										continue
									}
									out = append(out, f)
									if len(out) >= 100 {
										break
									}
								}
								return out
							}
							ui.Show(func() bool {
								_ = m.importFiles.Get()
								m.importPath.Get()
								return len(rows()) == 0
							}, func() {
								editorui.PlaceholderLine(app, func() string {
									if strings.TrimSpace(m.importPath.Peek()) != "" {
										return tr("docs.importNoMatch")
									}
									return tr("docs.importNone")
								})
							}, func() {
								for _, file := range rows() {
									f := file
									sel := func() bool {
										return strings.TrimSpace(m.importPath.Get()) == f
									}
									ui.Button(f).Key("doc-import-file:"+f).
										OnClick(func() { m.importPath.Set(f) }).
										Style(
											s.Width(s.Fill), s.Height(26), s.Padding(0, 8), s.Justify(s.Start),
											s.FontSize(sz.Meta), s.SingleLine(true), s.Radius(6),
											s.Background(func() s.Color {
												if sel() {
													return app.Palette.Get().AccentSoft
												}
												return s.Transparent
											}),
											s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
											s.BorderWidth(0),
										)
								}
							})
						})
					})
				})
			})
		})
		fieldLabel(app, func() string { return tr("docs.importName") })
		nameIn := ui.TextInput(m.importName)
		nameIn.Placeholder(func() string { return nameFromPath(m.importPath.Peek()) }).
			OnSubmit(func() { m.submitImport() }).
			Label(func() string { return tr("docs.importName") }).
			Key("doc-import-name").
			Style(editorui.InputStyle(app, sz)...)
		dialogErrorText(app, func() string { return m.importErr.Get() })
		dialogActions(app, func() {
			ui.Button(func() string { return tr("docNotes.cancel") }).Key("doc-import-cancel").
				OnClick(func() { m.importOpen.Set(false) }).Style(editorui.ButtonStyle(app, 28)...)
			ui.Button(func() string { return tr("docs.import") }).Key("doc-import-submit").
				Disabled(func() bool {
					return m.importBusy.Get() || strings.TrimSpace(m.importPath.Get()) == ""
				}).
				OnClick(func() { m.submitImport() }).Style(editorui.PrimaryButtonStyle(app, 28)...)
		})
	})
}

func exportDocDialog(app *state.App, m *Model) {
	sz := editorui.TypeScale(app)
	ui.Dialog(m.exportOpen, func(panel ui.Element) {
		styleDialog(panel, 620)
		dialogHeading(app, func() string {
			return fill(tr("docs.exportTitle"), "name", m.exportName)
		})
		fieldLabel(app, func() string { return tr("docs.exportPath") })
		in := ui.TextInput(m.exportTyped)
		in.Placeholder(func() string { return tr("docs.exportPath") }).
			OnSubmit(func() { m.submitExport() }).
			Label(func() string { return tr("docs.exportPath") }).
			Key("doc-export-path").
			Style(editorui.InputStyle(app, sz)...)
		in.Focus()
		ui.Watch(m.exportTyped.Get, func(v, _ string) { m.exportDebounce(v) })
		ui.Show(func() bool { return m.exportLoading.Get() }, func() {
			editorui.PendingRows(app, 2, 4, 0, 4, 0)
		}, func() {
			ui.Show(func() bool { return m.exportFailed.Get() != "" }, func() {
				dialogErrorText(app, func() string { return m.exportFailed.Get() })
			}, func() {
				ui.Show(func() bool { return m.exportPreview.Get() != nil }, func() {
					preview := func() *DocExportPreview { return m.exportPreview.Get() }
					same := func() bool {
						p := preview()
						return p != nil && p.Base != nil && *p.Base == p.Rev
					}
					dialogHint(app, func() string {
						p := preview()
						if p == nil {
							return ""
						}
						if same() {
							return tr("docs.exportSame")
						}
						if p.Base == nil {
							return tr("docs.exportNew")
						}
						return tr("docs.exportOver")
					})
					ui.Show(func() bool {
						p := preview()
						return p != nil && !same() && p.Base != nil
					}, func() {
						ui.Show(func() bool {
							p := preview()
							return p != nil && p.Patch != nil
						}, func() {
							ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(300)).Children(func() {
								ui.Column().Style(s.Width(s.Fill)).Children(func() {
									p := preview()
									if p != nil && p.Patch != nil {
										editorui.PatchLines(app, *p.Patch, func() string { return tr("editor.tooDifferent") })
									}
								})
							})
						}, func() {
							editorui.PlaceholderLine(app, func() string { return tr("editor.tooDifferent") })
						})
					}, func() {})
				}, func() {})
			})
		})
		dialogErrorText(app, func() string { return m.exportErr.Get() })
		dialogActions(app, func() {
			ui.Button(func() string { return tr("docNotes.cancel") }).Key("doc-export-cancel").
				OnClick(func() { m.exportOpen.Set(false) }).Style(editorui.ButtonStyle(app, 28)...)
			ui.Button(func() string {
				p := m.exportPreview.Get()
				if p != nil && p.Base != nil && (p.Base == nil || *p.Base != p.Rev) {
					return tr("docs.exportReplace")
				}
				return tr("docs.exportWrite")
			}).Key("doc-export-submit").
				Disabled(func() bool {
					p := m.exportPreview.Get()
					if m.exportBusy.Get() || m.exportLoading.Get() || p == nil {
						return true
					}
					if strings.TrimSpace(m.exportTyped.Get()) != m.exportAsked {
						return true
					}
					return p.Base != nil && *p.Base == p.Rev
				}).
				OnClick(func() { m.submitExport() }).Style(editorui.PrimaryButtonStyle(app, 28)...)
		})
	})
}

func shareDocDialog(app *state.App, m *Model) {
	sz := editorui.TypeScale(app)
	ui.Dialog(m.shareOpen, func(panel ui.Element) {
		styleDialog(panel, 680)
		dialogHeading(app, func() string {
			return fill(tr("docs.shareTitle"), "name", m.shareName)
		})
		ui.Show(func() bool { return m.shareLoading.Get() && m.sharePreview.Get() == nil }, func() {
			editorui.PendingRows(app, 5, 0, 0, 0, 0)
		}, func() {
			ui.Show(func() bool { return m.shareFailed.Get() != "" && m.sharePreview.Get() == nil }, func() {
				dialogErrorText(app, func() string { return m.shareFailed.Get() })
				dialogActions(app, func() {
					ui.Button(func() string { return tr("docs.shareCheckAgain") }).Key("doc-share-retry").
						OnClick(func() { m.loadSharePreview() }).Style(editorui.ButtonStyle(app, 28)...)
				})
			}, func() {
				ui.Show(func() bool { return m.sharePreview.Get() != nil }, func() {
					pv := func() *DocSharePreview { return m.sharePreview.Get() }
					ui.Show(func() bool {
						p := pv()
						return p != nil && p.Server == nil
					}, func() {
						dialogHint(app, func() string { return tr("docs.shareNoServer") })
						dialogHint(app, func() string { return tr("docs.shareSetup") })
						ui.Button(func() string { return tr("docs.shareSetupLink") }).Key("doc-share-setup-link").
							OnClick(func() { _ = desktop.OpenURL(shareSetupURL) }).
							Style(editorui.LinkButtonStyle(app, sz)...)
						dialogActions(app, func() {
							ui.Button(func() string { return tr("docs.shareCheckAgain") }).Key("doc-share-check").
								OnClick(func() { m.loadSharePreview() }).Style(editorui.ButtonStyle(app, 28)...)
						})
					}, func() {
						serverHost := func() string {
							p := pv()
							if p == nil || p.Server == nil {
								return ""
							}
							if u, err := url.Parse(*p.Server); err == nil && u.Host != "" {
								return u.Host
							}
							return *p.Server
						}
						dialogHint(app, func() string {
							return fill(tr("docs.shareLead"), "server", serverHost())
						})
						dialogHint(app, func() string {
							p := pv()
							if p == nil {
								return ""
							}
							hasPage := p.Page != nil || m.shareMade.Get() != nil
							key := "docs.shareNamedFirst"
							if hasPage {
								key = "docs.shareNamed"
							}
							return fill(tr(key), "title", p.Title)
						})
						ui.Show(func() bool {
							p := pv()
							return p != nil && len(p.Missing) > 0
						}, func() {
							dialogHint(app, func() string {
								p := pv()
								if p == nil {
									return ""
								}
								return fill(tr("docs.shareMissing"), "count", fmt.Sprint(len(p.Missing)))
							})
						}, func() {})
						ui.Show(func() bool {
							p := pv()
							return p != nil && strings.Contains(strings.ToLower(p.HTML), `src="http`)
						}, func() {
							dialogHint(app, func() string { return tr("docs.shareRemote") })
						}, func() {})
						sharePreviewFrame(app, m)
						page := func() *DocSharedPage {
							if made := m.shareMade.Get(); made != nil {
								return made
							}
							p := pv()
							if p != nil {
								return p.Page
							}
							return nil
						}
						ui.Show(func() bool { return page() != nil }, func() {
							ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
								ui.Text(func() string {
									if p := page(); p != nil {
										return p.URL
									}
									return ""
								}).Selectable().Style(
									s.Grow(1), s.MinWidth(0), s.Height(30), s.Padding(6, 10), s.Radius(8),
									s.FontSize(sz.Meta), s.SingleLine(true),
									s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
									s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
								)
								ui.Button(func() string { return tr("docs.shareCopy") }).Key("doc-share-copy").
									OnClick(func() {
										if p := page(); p != nil {
											m.copyText(p.URL, m.shareName)
										}
									}).Style(editorui.ButtonStyle(app, 28)...)
							})
							dialogHint(app, func() string {
								p := page()
								if p == nil {
									return ""
								}
								return fillMap(tr("docs.shareRound"), map[string]string{"round": fmt.Sprint(p.Round), "time": p.PublishedAt})
							})
							dialogHint(app, func() string { return tr("docs.shareLapses") })
						}, func() {})
						dialogErrorText(app, func() string { return m.shareErr.Get() })
						dialogActions(app, func() {
							current := func() bool {
								made := m.shareMade.Get()
								p := pv()
								return made != nil && p != nil && m.shareRev.Get() == p.Rev
							}
							ui.Show(current, func() {
								ui.Button(func() string { return tr("docs.shareDone") }).Key("doc-share-done").
									OnClick(func() { m.shareOpen.Set(false) }).Style(editorui.ButtonStyle(app, 28)...)
							}, func() {
								ui.Button(func() string {
									if page() != nil {
										return tr("docs.shareUpdate")
									}
									return tr("docs.sharePublish")
								}).Key("doc-share-publish").
									Disabled(func() bool {
										p := pv()
										return m.shareBusy.Get() || m.shareLoading.Get() || m.shareFailed.Get() != "" || p == nil
									}).
									OnClick(func() { m.publishShare() }).Style(editorui.PrimaryButtonStyle(app, 28)...)
							})
						})
					})
				}, func() {})
			})
		})
	})
}

func sharePreviewFrame(app *state.App, m *Model) {
	ui.DynamicOn(func() string {
		p := m.sharePreview.Get()
		if p == nil {
			return ""
		}
		return p.Rev + ":" + fmt.Sprint(len(p.HTML))
	}, func(key string) {
		if key == "" {
			return
		}
		win := mygo.CurrentWindow()
		if win == nil {
			editorui.NoteLine(app, func() string { return tr("artifact.windowOnly") })
			return
		}
		wv, err := win.NewWebView(mygo.WebViewOptions{
			Page: mygo.PageOptions{
				Untrusted: true, Session: mygo.NewEphemeralSession(),
				PreloadScript: "", DevTools: mygo.DevToolsDisabled,
			},
		})
		if err != nil {
			editorui.NoteLine(app, func() string { return tr("artifact.windowOnly") })
			return
		}
		var docPath string
		ui.OnCleanup(func() {
			wv.Destroy()
			if docPath != "" {
				_ = os.Remove(docPath)
			}
		})
		page := wv.Page()
		page.SetWindowOpenHandler(func(mygo.WindowOpenRequest) *mygo.WindowOptions { return nil })
		page.SetPermissionHandler(func(mygo.PermissionRequest) bool { return false })
		page.OnWillNavigate(func(e *mygo.NavigateEvent) {
			if !strings.HasPrefix(strings.ToLower(e.URL), "about:") {
				e.PreventDefault()
			}
		})
		preview := m.sharePreview.Peek()
		if preview == nil {
			return
		}
		html := preview.HTML
		ui.AfterFrame(func() {
			if docPath != "" {
				return
			}
			f, err := os.CreateTemp("", "rove-doc-share-*.html")
			if err != nil {
				return
			}
			path := f.Name()
			_ = f.Close()
			if err := os.WriteFile(path, []byte(html), 0o600); err != nil {
				_ = os.Remove(path)
				return
			}
			docPath = path
			_ = page.LoadFile(path)
		})
		ui.WebView(wv).Style(
			s.Width(s.Fill), s.Height(260), s.BorderWidth(1), s.Radius(8),
			s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		)
	})
}
