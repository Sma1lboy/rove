package shell

import (
	"context"
	"fmt"
	"log"
	"math"
	"slices"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/keys"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type usageWindow struct {
	Kind     string   `json:"kind"`
	Label    string   `json:"label"`
	Percent  float64  `json:"percent"`
	ResetsAt *float64 `json:"resetsAt"`
}

type usageRow struct {
	Vendor   string        `json:"vendor"`
	Name     string        `json:"name"`
	Windows  []usageWindow `json:"windows"`
	Via      string        `json:"via"`
	Accounts []any         `json:"accounts"`
}

type usageReply struct {
	Usage []usageRow `json:"usage"`
}

type usageSlotView struct {
	Vendor    string
	Name      string
	Label     string
	Percent   float64
	PercentTx string
	Tone      string
}

func usageSlot(rows []usageRow, engineID string) (usageSlotView, bool) {
	var pick *usageRow
	for i := range rows {
		if len(rows[i].Windows) == 0 {
			continue
		}
		if rows[i].Vendor == engineID {
			pick = &rows[i]
			break
		}
		if pick == nil {
			pick = &rows[i]
		}
	}
	if pick == nil {
		return usageSlotView{}, false
	}
	var window *usageWindow
	for i := range pick.Windows {
		w := &pick.Windows[i]
		if window == nil || w.Percent > window.Percent {
			window = w
		}
	}
	if window == nil {
		return usageSlotView{}, false
	}
	name := pick.Name
	if name == "" {
		name = pick.Vendor
	}
	tone := "ok"
	switch {
	case window.Percent >= 95:
		tone = "crit"
	case window.Percent >= 75:
		tone = "warn"
	}
	pct := math.Round(window.Percent)
	if pct < 0 {
		pct = 0
	}
	if pct > 100 {
		pct = 100
	}
	return usageSlotView{
		Vendor: pick.Vendor, Name: name, Label: window.Label,
		Percent: window.Percent, PercentTx: fmt.Sprintf("%.0f%%", pct), Tone: tone,
	}, true
}

func watchUsage(app *state.App, c *ui.Context) *ui.Signal[[]usageRow] {
	sig := ui.NewSignalFunc([]usageRow(nil), func(a, b []usageRow) bool {
		if len(a) != len(b) {
			return false
		}
		for i := range a {
			if a[i].Vendor != b[i].Vendor || a[i].Name != b[i].Name || len(a[i].Windows) != len(b[i].Windows) {
				return false
			}
			for j := range a[i].Windows {
				if a[i].Windows[j] != b[i].Windows[j] {
					return false
				}
			}
		}
		return true
	})
	fetch := func() {
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
			defer cancel()
			var reply usageReply
			if err := app.Client.Request(ctx, "usage.get", map[string]any{}, &reply); err != nil {
				log.Printf("[rove-native] usage.get: %v", err)
				return
			}
			app.Post(func() { sig.Set(reply.Usage) })
		}()
	}
	app.Client.OnOpen(fetch)
	var again func()
	again = func() {
		c.After(10*time.Second, func() {
			fetch()
			again()
		})
	}
	again()
	return sig
}

func selectedEngine(app *state.App) string {
	id := app.Selected.Get()
	for _, t := range app.Tasks.Get() {
		if t.ID == id && t.Engine != nil {
			return t.Engine.ID
		}
	}
	return ""
}

func selectedEnginePeek(app *state.App) string {
	id := app.Selected.Peek()
	for _, t := range app.Tasks.Peek() {
		if t.ID == id && t.Engine != nil {
			return t.Engine.ID
		}
	}
	return ""
}

func footerHints(app *state.App, sz theme.TypeScale) {
	store := keys.For(app)
	if store == nil {
		return
	}
	hints := []struct{ id, label string }{
		{"palette.open", i18n.Peek("shell.hintPalette")},
		{"help.open", i18n.Peek("shell.hintHelp")},
		{"chat.tab.new", i18n.Peek("shell.hintNew")},
	}
	ui.Row().Style(
		s.Width(s.Fill), s.Padding(4, 8, 2, 8), s.Gap(8), s.Align(s.Center),
	).Key("rail-hints").Children(func() {
		ui.Dynamic(func() {
			first := true
			for _, hint := range hints {
				text := store.ShortcutText(hint.id)
				if text == "" {
					continue
				}
				if !first {
					ui.Text("·").Style(
						s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight),
						s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
					)
				}
				first = false
				h := hint
				capText := text
				ui.Row().Style(s.Gap(4), s.Align(s.Center), s.NoShrink(true)).Children(func() {
					ui.Text(func() string { return capText }).Style(
						s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
					ui.Text(func() string { return h.label }).Style(
						s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
					)
				})
			}
		})
	})
}

func barTone(p theme.Palette, tone string) s.Color {
	switch tone {
	case "crit":
		return p.Error
	case "warn":
		return p.Warning
	default:
		return p.Success
	}
}

func footer(app *state.App, reg *feature.Registry, usage *ui.Signal[[]usageRow]) {
	sz := typeScale(app)
	settingsPage, hasSettings := reg.Page("settings")
	settingsTitle := func() string {
		if hasSettings && settingsPage.Title != nil {
			return settingsPage.Title()
		}
		return i18n.T("shell.settings")
	}
	gap := ui.NewSignalFunc([]string(nil), slices.Equal)
	fetchGap := func() {
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
			defer cancel()
			var reply struct {
				Engines []string `json:"engines"`
			}
			if err := app.Client.Request(ctx, "skill.missing", map[string]any{}, &reply); err != nil {
				return
			}
			app.Post(func() { gap.Set(reply.Engines) })
		}()
	}
	app.Client.OnOpen(fetchGap)
	slot := func() (usageSlotView, bool) { return usageSlot(usage.Get(), selectedEngine(app)) }
	slotPeek := func() (usageSlotView, bool) { return usageSlot(usage.Peek(), selectedEnginePeek(app)) }
	hasSlot := func() bool {
		_, ok := slot()
		return ok
	}
	ui.Show(func() bool { return hasSettings || hasSlot() || app.Prefs.Get().KeyHints }, func() {
		ui.Column().Style(
			s.Width(s.Fill), s.Padding(8, 8, 8, 8), s.Gap(0),
			s.BorderWidth(1, 0, 0, 0),
			s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		).Children(func() {
			ui.Show(func() bool { return app.Prefs.Get().KeyHints }, func() {
				footerHints(app, sz)
			}, func() {})
			ui.Show(hasSlot, func() {
				ui.Row().Style(
					s.Width(s.Fill), s.Padding(8, 8, 4, 8), s.Gap(8), s.Align(s.Center),
					s.Cursor(s.CursorPointer),
				).OnClick(func() {
					if _, ok := reg.Page("usage"); ok {
						app.Page.Set("usage")
					}
				}).Key("rail-usage").Label(func() string {
					sl, _ := slot()
					return strings.TrimSpace(sl.Name + " " + sl.Label + " " + sl.PercentTx)
				}).Children(func() {
					ui.Text(func() string {
						sl, _ := slot()
						return sl.Name
					}).Style(
						s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true), s.Shrink(1), s.MinWidth(0),
						s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
					)
					ui.Box().Style(s.Grow(1), s.MinHeight(3), s.Height(3)).Draw(func(p *ui.Painter, r ui.Rect) {
						sl, ok := slotPeek()
						if !ok {
							return
						}
						pal := app.Palette.Peek()
						tone := barTone(pal, sl.Tone)
						p.Fill(r, tone.Alpha(0.18), r.H/2)
						w := r.W * float32(math.Max(0, math.Min(100, sl.Percent))/100)
						p.Fill(ui.Rect{X: r.X, Y: r.Y, W: w, H: r.H}, tone, r.H/2)
					})
					ui.Row().Style(s.Gap(4), s.Align(s.Center), s.NoShrink(true)).Children(func() {
						ui.Text(func() string {
							sl, _ := slot()
							return sl.Label
						}).Style(
							s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
						)
						ui.Text(func() string {
							sl, _ := slot()
							return sl.PercentTx
						}).Style(
							s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true),
							s.TextColor(func() s.Color {
								p := app.Palette.Get()
								sl, ok := slot()
								if !ok {
									return p.Muted
								}
								switch sl.Tone {
								case "crit":
									return p.Error
								case "warn":
									return p.Warning
								default:
									return p.Muted
								}
							}),
						)
					})
				})
			}, func() {})
			ui.Show(func() bool { return hasSettings }, func() {
				hovered := ui.NewSignal(false)
				ui.Row().Style(
					s.Height(32), s.Width(s.Fill), s.Radius(8), s.Padding(0, 8), s.Gap(8), s.Align(s.Center),
					s.Cursor(s.CursorPointer),
					s.Background(func() s.Color {
						p := app.Palette.Get()
						if app.Page.Get() == "settings" {
							return p.Menu
						}
						if hovered.Get() {
							return p.Hover
						}
						return s.Transparent
					}),
				).OnHover(hovered.Set).OnClick(func() { app.Page.Set("settings") }).
					Key("rail-settings").Role(ui.RoleButton).Label(settingsTitle).Children(func() {
					active := func() bool { return app.Page.Get() == "settings" }
					icons.Icon("settings").Style(
						s.Width(16), s.Height(16), s.NoShrink(true),
						s.TextColor(func() s.Color {
							p := app.Palette.Get()
							if active() || hovered.Get() {
								return p.Ink
							}
							return p.Muted
						}),
					)
					ui.Text(settingsTitle).Style(
						s.FontSize(sz.Body), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true),
						s.TextColor(func() s.Color {
							p := app.Palette.Get()
							if active() || hovered.Get() {
								return p.Ink
							}
							return p.Muted
						}),
					)
					ui.Show(func() bool { return len(gap.Get()) > 0 }, func() {
						ui.Text(func() string { return i18n.T("shell.skillCue") }).Style(
							s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true),
							s.MarginLeft(8), s.Shrink(1), s.MinWidth(0),
							s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
						)
					}, func() {})
					ui.Box().Style(s.Grow(1))
				})
			}, func() {})
		})
	}, func() {})
}
