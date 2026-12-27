package docs

import (
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/editorui"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

const shareSetupURL = "https://github.com/Sma1lboy/rove/blob/main/docs/SHARING.md#setting-up-the-page-server"

func dialogHeading(app *state.App, open *ui.Signal[bool], text func() string) {
	sz := kit.Type(app)
	ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
		ui.Text(text).Style(
			s.Grow(1), s.MinWidth(0), s.FontSize(sz.Title), s.FontWeight(s.Bold),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		kit.CloseButton(app, "doc-dialog-close", func() { open.Set(false) })
	})
}

func dialogHint(app *state.App, text func() string) ui.Element {
	sz := kit.Type(app)
	return ui.Text(text).Style(
		s.FontSize(sz.Meta), s.LineHeight(1.5), s.Wrap(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
	)
}

func dialogErrorText(app *state.App, msg func() string) {
	sz := kit.Type(app)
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
	sz := kit.Type(app)
	return ui.Text(text).Style(
		s.FontSize(sz.Meta), s.FontWeight(s.Medium),
		s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
	)
}

func newDocDialog(app *state.App, m *Model) {
	sz := kit.Type(app)
	ui.Dialog(m.newOpen, func(panel ui.Element) {
		panel.Style(kit.Panel(app, 420), s.MaxHeight(s.Percent(86)))
		dialogHeading(app, m.newOpen, func() string { return tr("docs.newTitle") })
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
			kit.Button(app, kit.ButtonProps{Key: "doc-new-cancel", Label: func() string { return tr("docNotes.cancel") }, OnClick: func() { m.newOpen.Set(false) }})
			kit.Button(app, kit.ButtonProps{Key: "doc-new-create", Label: func() string { return tr("docs.create") }, Tone: kit.Primary, Disabled: func() bool {
				return m.newBusy.Get() || strings.TrimSpace(m.newName.Get()) == ""
			}, OnClick: func() { m.submitNew() }})
		})
	})
}

func renameDocDialog(app *state.App, m *Model) {
	sz := kit.Type(app)
	ui.Dialog(m.renameOpen, func(panel ui.Element) {
		panel.Style(kit.Panel(app, 420), s.MaxHeight(s.Percent(86)))
		dialogHeading(app, m.renameOpen, func() string { return tr("docs.renameTitle") })
		in := ui.TextInput(m.renameName)
		in.Placeholder(func() string { return tr("docs.nameHint") }).
			OnSubmit(func() { m.submitRename() }).
			Label(func() string { return tr("docs.renameTitle") }).
			Key("doc-rename-name").
			Style(editorui.InputStyle(app, sz)...)
		in.Focus()
		dialogErrorText(app, func() string { return m.renameErr.Get() })
		dialogActions(app, func() {
			kit.Button(app, kit.ButtonProps{Key: "doc-rename-cancel", Label: func() string { return tr("docNotes.cancel") }, OnClick: func() { m.renameOpen.Set(false) }})
			kit.Button(app, kit.ButtonProps{Key: "doc-rename-submit", Label: func() string { return tr("docs.renameSubmit") }, Tone: kit.Primary, Disabled: func() bool {
				return m.renameBusy.Get() || strings.TrimSpace(m.renameName.Get()) == ""
			}, OnClick: func() { m.submitRename() }})
		})
	})
}

func importDocDialog(app *state.App, m *Model) {
	sz := kit.Type(app)
	ui.Dialog(m.importOpen, func(panel ui.Element) {
		panel.Style(kit.Panel(app, 560), s.MaxHeight(s.Percent(86)))
		dialogHeading(app, m.importOpen, func() string { return tr("docs.importTitle") })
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
			kit.Button(app, kit.ButtonProps{Key: "doc-import-cancel", Label: func() string { return tr("docNotes.cancel") }, OnClick: func() { m.importOpen.Set(false) }})
			kit.Button(app, kit.ButtonProps{Key: "doc-import-submit", Label: func() string { return tr("docs.import") }, Tone: kit.Primary, Disabled: func() bool {
				return m.importBusy.Get() || strings.TrimSpace(m.importPath.Get()) == ""
			}, OnClick: func() { m.submitImport() }})
		})
	})
}

func exportDocDialog(app *state.App, m *Model) {
	sz := kit.Type(app)
	ui.Dialog(m.exportOpen, func(panel ui.Element) {
		panel.Style(kit.Panel(app, 620), s.MaxHeight(s.Percent(86)))
		dialogHeading(app, m.exportOpen, func() string {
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
			kit.Button(app, kit.ButtonProps{Key: "doc-export-cancel", Label: func() string { return tr("docNotes.cancel") }, OnClick: func() { m.exportOpen.Set(false) }})
			kit.Button(app, kit.ButtonProps{Key: "doc-export-submit", Label: func() string {
				p := m.exportPreview.Get()
				if p != nil && p.Base != nil && (p.Base == nil || *p.Base != p.Rev) {
					return tr("docs.exportReplace")
				}
				return tr("docs.exportWrite")
			}, Tone: kit.Primary, Disabled: func() bool {
				p := m.exportPreview.Get()
				if m.exportBusy.Get() || m.exportLoading.Get() || p == nil {
					return true
				}
				if strings.TrimSpace(m.exportTyped.Get()) != m.exportAsked {
					return true
				}
				return p.Base != nil && *p.Base == p.Rev
			}, OnClick: func() { m.submitExport() }})
		})
	})
}
