package artifacts

import (
	"encoding/base64"
	"fmt"
	"net/url"
	"os"
	"regexp"
	"strings"

	"github.com/egoist/mygo"
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/markdown"

	"rove-native/internal/kit"
	"rove-native/internal/pagebundle"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type notebookView struct {
	app        *state.App
	ctx        *ui.Context
	taskID     string
	path       string
	loader     *fileLoader
	rev        *ui.Signal[int]
	book       *notebook
	paletteSeq int
	alive      bool
}

var ansiRe = regexp.MustCompile("\x1b(?:\\[[0-9;:]*[@-~]|\\][^\x07\x1b]*(?:\x07|\x1b\\\\)|[@-Z\\\\^_])")

func notebookBody(app *state.App, ctx *ui.Context, taskID, path string) {
	v := &notebookView{
		app: app, ctx: ctx, taskID: taskID, path: path,
		rev:   ui.NewSignal(0),
		alive: true,
	}
	v.loader = newFileLoader(app, ctx, taskID, path)
	v.loader.onChange = v.bump
	v.loader.onParts = func(parts *fileParts) {
		whole := parts.whole
		bytes := parts.bytes
		goAsync(func() {
			text, _ := decodeBytes(bytes, "auto")
			book := parseNotebook(text)
			if !whole && len(book.cells) > 0 {
				book.fault = nil
			}
			postToUI(app, func() {
				if !v.alive {
					return
				}
				v.book = book
				v.bump()
			})
		})
	}
	ui.OnCleanup(func() { v.alive = false })
	ui.WatchFunc(app.Palettes.Get, func(_, _ theme.Palettes) {
		if v.alive {
			v.paletteSeq++
			v.bump()
		}
	}, nil)
	v.loader.start()
	v.render()
}

func (v *notebookView) bump() { v.rev.Update(func(n int) int { return n + 1 }) }

func (v *notebookView) markdownOptions() *markdown.Options {
	pals := v.app.Palettes.Peek()
	md := theme.MarkdownTheme(pals.Light, pals.Dark)
	md.FontSize = kit.Type(v.app).Body()
	return &markdown.Options{Theme: md}
}

func (v *notebookView) render() {
	app := v.app
	sz := kit.Type(app)
	ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.MinWidth(0)).Children(func() {
		ui.Show(func() bool { v.rev.Get(); return v.loader.loading && v.loader.parts == nil }, func() {
			ui.Show(func() bool {
				v.rev.Get()
				return v.loader.progressRead > 0 && v.loader.progressRead < v.loader.progressTotal
			}, func() {
				noteLine(app, func() string {
					return fill(tr("dataView.reading"), "read", sizeText(v.loader.progressRead), "total", sizeText(v.loader.progressTotal))
				})
			}, func() {})
			pendingRows(app, 8, 8, 12, 8, 12)
		}, func() {
			ui.Show(func() bool { v.rev.Get(); return v.loader.errTxt != "" && v.loader.parts == nil }, func() {
				errorRow(app, func() string { return v.loader.errTxt }, func() { v.loader.retry() }, "notebook-retry", 10, 12, 10, 12)
			}, func() {
				v.renderBody()
			})
		})
	})
	_ = sz
}

func (v *notebookView) renderBody() {
	app := v.app
	sz := kit.Type(app)
	ui.Show(func() bool { v.rev.Get(); return v.loader.stale }, func() {
		noteLine(app, func() string { return tr("artifact.stale") })
	}, func() {})
	ui.Show(func() bool { v.rev.Get(); return v.loader.errTxt != "" }, func() {
		errorRow(app, func() string { return v.loader.errTxt }, func() { v.loader.retry() }, "notebook-retry", 8, 12, 4, 12)
	}, func() {})
	ui.Show(func() bool { v.rev.Get(); return v.loader.parts != nil && !v.loader.parts.whole }, func() {
		ui.Row().Style(s.Width(s.Fill), s.Padding(0, 12, 4, 12), s.Gap(8), s.Align(s.Center), s.Wrap(true)).Children(func() {
			ui.Text(func() string {
				v.rev.Get()
				p := v.loader.parts
				if p == nil {
					return ""
				}
				return fill(tr("notebook.partly"), "shown", sizeText(int64(len(p.bytes))), "size", sizeText(p.size))
			}).Style(s.FontSize(sz.Meta), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
			ui.Show(func() bool {
				v.rev.Get()
				return v.loader.parts != nil && int64(len(v.loader.parts.bytes)) < mostBytes
			}, func() {
				ui.Button(func() string {
					if v.rev.Get(); v.loader.progressRead > 0 && v.loader.progressRead < v.loader.progressTotal {
						return fill(tr("dataView.reading"), "read", sizeText(v.loader.progressRead), "total", sizeText(v.loader.progressTotal))
					}
					return tr("dataView.readAll")
				}).Key("notebook-read-more").OnClick(func() { v.loader.readMore() }).
					Style(linkButtonStyle(app, sz)...)
			}, func() {})
		})
	}, func() {})
	ui.DynamicOn(func() string {
		v.rev.Get()
		if v.book == nil {
			return ""
		}
		return fmt.Sprintf("%p|%d|%d", v.book, len(v.book.cells), v.paletteSeq)
	}, func(key string) {
		if key == "" || v.book == nil {
			pendingRows(app, 8, 8, 12, 8, 12)
			return
		}
		book := v.book
		place := func() (int, int) {
			if book.fault != nil {
				return jsonPlaceOf(bookSource(v), book.fault.at)
			}
			return 1, 1
		}
		ui.Show(func() bool { v.rev.Get(); return book.problem != "" || len(book.cells) == 0 }, func() {
			placeholderLine(app, func() string {
				v.rev.Get()
				line, col := place()
				switch {
				case book.problem == "json":
					return fill(tr("notebook.broken"), "line", itoa(line), "column", itoa(col))
				case book.problem == "shape":
					return tr("notebook.shape")
				}
				return tr("notebook.empty")
			})
		}, func() {
			ui.Show(func() bool { v.rev.Get(); return book.fault != nil }, func() {
				noteLine(app, func() string {
					v.rev.Get()
					line, col := place()
					return fill(tr("notebook.fault"), "line", itoa(line), "column", itoa(col))
				})
			}, func() {})
			opts := v.markdownOptions()
			ui.ScrollView().Style(
				s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Padding(12, 12, 24, 12),
			).Children(func() {
				ui.Column().Style(s.Width(s.Fill), s.Gap(12)).Children(func() {
					for i := range book.cells {
						cell := book.cells[i]
						n := i + 1
						ui.DynamicOn(func() string { v.rev.Get(); return itoa(n) + "|" + cell.kind }, func(_ string) {
							v.renderCell(app, sz, book, cell, n, opts)
						})
					}
				})
			})
		})
	})
}

func bookSource(v *notebookView) string {
	if v.loader.parts == nil {
		return ""
	}
	text, _ := decodeBytes(v.loader.parts.bytes, "auto")
	return text
}

func (v *notebookView) renderCell(app *state.App, sz theme.TypeScale, book *notebook, cell nbCell, number int, opts *markdown.Options) {
	ui.Row().Style(s.Width(s.Fill), s.Align(s.Start), s.Gap(8)).Children(func() {
		count := "[ ]"
		if cell.kind == "code" && cell.hasCount {
			count = "[" + itoa(cell.count) + "]"
		} else if cell.kind != "code" {
			count = ""
		}
		ui.Text(count).Style(
			s.Width(34), s.NoShrink(true), s.PaddingTop(4), s.TextAlign(s.End),
			s.Font(themeMono()), s.FontSize(sz.Mono),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
		ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(6)).Children(func() {
			source := cell.source
			switch cell.kind {
			case "markdown":
				ui.Column().Style(s.Width(s.Fill)).Children(func() {
					markdown.View(func() string { return source }, opts)
				})
			default:
				ui.Box().Style(
					s.Width(s.Fill), s.Padding(8, 10), s.Radius(8),
					s.Background(func() s.Color { return app.Palette.Get().Inset }),
				).Children(func() {
					ui.Text(source).Selectable().Style(
						s.Font(themeMono()), s.FontSize(sz.Mono), s.LineHeight(1.5),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					)
				})
			}
			for _, out := range cell.outputs {
				v.renderOutput(app, sz, book, cell, out, number)
			}
		})
	})
}

func (v *notebookView) renderOutput(app *state.App, sz theme.TypeScale, book *notebook, cell nbCell, out nbOutput, number int) {
	switch out.kind {
	case "text":
		text := ansiRe.ReplaceAllString(out.text, "")
		ui.Show(func() bool { return true }, func() {
			ui.Column().Style(
				s.Width(s.Fill),
				s.BorderWidth(0, 0, 0, 2),
				s.BorderColor(func() s.Color {
					if out.isError {
						return app.Palette.Get().Error
					}
					return s.Transparent
				}),
				s.PaddingLeft(func() float32 {
					if out.isError {
						return 8
					}
					return 0
				}),
			).Children(func() {
				ui.Text(text).Selectable().Style(
					s.Font(themeMono()), s.FontSize(sz.Mono), s.LineHeight(1.5), s.Wrap(true),
					s.TextColor(func() s.Color {
						if out.isError {
							return errorInk(app)
						}
						return app.Palette.Get().Ink
					}),
				)
			})
		}, func() {})
	case "markdown":
		opts := v.markdownOptions()
		ui.Column().Style(s.Width(s.Fill)).Children(func() {
			markdown.View(func() string { return out.text }, opts)
		})
	case "image":
		v.renderPicture(app, sz, out)
	case "html":
		v.renderHTMLOutput(app, sz, book, out, number)
	case "unknown":
		ui.Text(fill(trPeek("notebook.unknown"), "type", out.mime)).Style(
			s.FontSize(sz.Meta), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
	}
}

func (v *notebookView) renderPicture(app *state.App, sz theme.TypeScale, out nbOutput) {
	raw := out.src
	comma := strings.IndexByte(raw, ',')
	if comma < 0 {
		return
	}
	head := raw[:comma]
	data := raw[comma+1:]
	mime := strings.TrimPrefix(strings.SplitN(strings.TrimPrefix(head, "data:"), ";", 2)[0], "")
	var bytes []byte
	if strings.Contains(head, ";base64") {
		b, err := base64.StdEncoding.DecodeString(data)
		if err != nil {
			return
		}
		bytes = b
	} else {
		s, err := url.PathUnescape(data)
		if err != nil {
			return
		}
		bytes = []byte(s)
	}
	if mime == "image/svg+xml" {
		ui.Text(fill(trPeek("notebook.unknown"), "type", mime)).Style(
			s.FontSize(sz.Meta), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
		return
	}
	bm, err := ui.DecodeBitmap(bytes)
	if err != nil {
		ui.Text(fill(trPeek("notebook.unknown"), "type", mime)).Style(
			s.FontSize(sz.Meta), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
		return
	}
	w, h := 320, 240
	if out.hasSize && out.width > 0 && out.height > 0 {
		w, h = out.width, out.height
	}
	if w > 520 {
		h = h * 520 / w
		w = 520
	}
	ui.Image(bm).Fit(ui.Contain).Style(
		s.Width(float32(w)), s.Height(float32(h)), s.MaxWidth(s.Percent(100)),
		s.Radius(4),
	)
}

func (v *notebookView) renderHTMLOutput(app *state.App, sz theme.TypeScale, book *notebook, out nbOutput, number int) {
	win := mygo.CurrentWindow()
	if win == nil {
		noteLine(app, func() string { return tr("notebook.htmlOutput") })
		return
	}
	setups := []string{}
	if out.setups > 0 && out.setups <= len(book.setups) {
		setups = book.setups[:out.setups]
	}
	box := ui.Box().Style(s.Width(s.Fill), s.Height(240), s.BorderWidth(1),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }), s.Radius(6), s.Overflow(s.Clip))
	box.Children(func() {
		wv, err := win.NewWebView(mygo.WebViewOptions{
			Page: mygo.PageOptions{
				Untrusted: true,
				Session:   mygo.NewEphemeralSession(),
				DevTools:  mygo.DevToolsDisabled,
			},
		})
		if err != nil {
			noteLine(app, func() string { return tr("notebook.htmlOutput") })
			return
		}
		var docPath string
		ui.OnCleanup(func() {
			wv.Destroy()
			if docPath != "" {
				_ = os.Remove(docPath)
			}
		})
		p := wv.Page()
		p.SetWindowOpenHandler(func(mygo.WindowOpenRequest) *mygo.WindowOptions { return nil })
		p.SetPermissionHandler(func(mygo.PermissionRequest) bool { return false })
		p.OnWillNavigate(func(e *mygo.NavigateEvent) {
			if !strings.HasPrefix(strings.ToLower(e.URL), "about:") {
				e.PreventDefault()
			}
		})
		style := `<style>:where(html,body){margin:0;background:transparent;} :where(body){color:canvastext;font:13px/1.45 system-ui,sans-serif;} :where(img,svg){max-width:100%;} :where(pre){margin:0;}</style>`
		report := `<script>(()=>{const r=document.documentElement;const t=()=>{parent.postMessage({rove:"page",scroll:0,place:{"h":[Math.ceil(r.getBoundingClientRect().height),0]}},"*")};addEventListener("load",t);})()</script>`
		doc := style + report + strings.Join(setups, "") + `<div style="overflow-x:auto">` + out.html + `</div>`
		mode := "light"
		if app.Palette.Peek().Dark {
			mode = "dark"
		}
		full := pagebundle.HTMLDocument(doc, mode, pagebundle.LivePolicy)
		ui.AfterFrame(func() {
			if docPath != "" {
				return
			}
			f, err := os.CreateTemp("", "rove-artifact-output-*.html")
			if err != nil {
				return
			}
			path := f.Name()
			_ = f.Close()
			if err := os.WriteFile(path, []byte(full), 0o600); err != nil {
				_ = os.Remove(path)
				return
			}
			docPath = path
			_ = p.LoadFile(path)
		})
		ui.WebView(wv).Style(s.Grow(1), s.Width(s.Fill), s.MinHeight(0))
	})
}
