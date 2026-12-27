package docs

import (
	"fmt"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/egoist/mygo"
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/desktop"
	"rove-native/internal/editorui"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

func shareDocDialog(app *state.App, m *Model) {
	sz := kit.Type(app)
	kit.Dialog(m.shareOpen, func(panel ui.Element) {
		panel.Style(kit.Panel(app, 680), s.MaxHeight(s.Percent(86)))
		dialogHeading(app, m.shareOpen, func() string {
			return fill(tr("docs.shareTitle"), "name", m.shareName)
		})
		ui.Show(func() bool { return m.shareLoading.Get() && m.sharePreview.Get() == nil }, func() {
			editorui.PendingRows(app, 5, 0, 0, 0, 0)
		}, func() {
			ui.Show(func() bool { return m.shareFailed.Get() != "" && m.sharePreview.Get() == nil }, func() {
				dialogErrorText(app, func() string { return m.shareFailed.Get() })
				dialogActions(app, func() {
					kit.Button(app, kit.ButtonProps{Key: "doc-share-retry", Label: func() string { return tr("docs.shareCheckAgain") }, OnClick: func() { m.loadSharePreview() }})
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
						kit.Link(app, "doc-share-setup-link", func() string { return tr("docs.shareSetupLink") }, func() { _ = desktop.OpenURL(shareSetupURL) }, kit.Muted)
						dialogActions(app, func() {
							kit.Button(app, kit.ButtonProps{Key: "doc-share-check", Label: func() string { return tr("docs.shareCheckAgain") }, OnClick: func() { m.loadSharePreview() }})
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
								kit.Button(app, kit.ButtonProps{Key: "doc-share-copy", Label: func() string { return tr("docs.shareCopy") }, OnClick: func() {
									if p := page(); p != nil {
										m.copyText(p.URL, m.shareName)
									}
								}})
							})
							dialogHint(app, func() string {
								p := page()
								if p == nil {
									return ""
								}
								return fillMap(tr("docs.shareRound"), map[string]string{"round": fmt.Sprint(p.Round), "time": shareTime(p.PublishedAt)})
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
								kit.Button(app, kit.ButtonProps{Key: "doc-share-done", Label: func() string { return tr("docs.shareDone") }, OnClick: func() { m.shareOpen.Set(false) }})
							}, func() {
								kit.Button(app, kit.ButtonProps{Key: "doc-share-publish", Label: func() string {
									if page() != nil {
										return tr("docs.shareUpdate")
									}
									return tr("docs.sharePublish")
								}, Tone: kit.Primary, Disabled: func() bool {
									p := pv()
									return m.shareBusy.Get() || m.shareLoading.Get() || m.shareFailed.Get() != "" || p == nil
								}, OnClick: func() { m.publishShare() }})
							})
						})
					})
				}, func() {})
			})
		})
	})
}

func shareTime(iso string) string {
	at, err := time.Parse(time.RFC3339, iso)
	if err != nil {
		return iso
	}
	return at.Local().Format("01-02 15:04")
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
