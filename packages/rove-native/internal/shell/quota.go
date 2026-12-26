package shell

import (
	"context"
	"encoding/json"
	"log"
	"reflect"
	"strconv"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/feature/usage"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

const quotaEvery = 10 * time.Second

type quotaPrefs struct {
	show   string
	masked bool
}

type quotaSignals struct {
	rows  *ui.Signal[[]usage.QuotaUsage]
	prefs *ui.Signal[quotaPrefs]
}

func watchQuota(app *state.App, c *ui.Context) quotaSignals {
	q := quotaSignals{
		rows:  ui.NewSignalFunc([]usage.QuotaUsage(nil), func(a, b []usage.QuotaUsage) bool { return reflect.DeepEqual(a, b) }),
		prefs: ui.NewSignal(quotaPrefs{show: "used"}),
	}
	request := func(op string, out any, done func()) {
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
			defer cancel()
			if err := app.Client.Request(ctx, op, map[string]any{}, out); err != nil {
				log.Printf("[rove-native] %s: %v", op, err)
				return
			}
			app.Post(done)
		}()
	}
	fetch := func() {
		var reply usage.UsageReply
		request("usage.get", &reply, func() { q.rows.Set(reply.Usage) })
	}
	fetchPrefs := func() {
		var reply bridge.PrefsReply
		request("prefs.get", &reply, func() {
			next := quotaPrefs{show: reply.String("usageShow")}
			if raw, ok := reply.Prefs["usageMaskNames"]; ok {
				_ = json.Unmarshal(raw, &next.masked)
			}
			q.prefs.Set(next)
		})
	}
	app.Client.OnOpen(func() {
		fetch()
		fetchPrefs()
	})
	app.Client.On("prefs", func(json.RawMessage) { fetchPrefs() })
	everyVisible(c, quotaEvery, func() {
		if app.IsOpen() {
			fetch()
		}
	})
	return q
}

func (q quotaSignals) slot(app *state.App) (usage.Slot, bool) {
	engine, id := "", app.Selected.Get()
	for _, t := range app.Tasks.Get() {
		if t.ID == id && t.Engine != nil {
			engine = t.Engine.ID
		}
	}
	return usage.QuotaSlot(q.rows.Get(), engine, q.prefs.Get().show)
}

func quotaText(sz theme.TypeScale, value func() string, color func() s.Color) ui.Element {
	return ui.Text(value).Style(
		s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true), s.TextColor(color),
	)
}

func quotaLine(app *state.App, reg *feature.Registry, q quotaSignals) {
	sz := typeScale(app)
	open := ui.NewSignal(false)
	hovered := ui.NewSignal(false)
	slot := func() usage.Slot {
		sl, _ := q.slot(app)
		return sl
	}
	ink := func(rest func(theme.Palette) s.Color) func() s.Color {
		return func() s.Color {
			if hovered.Get() {
				return app.Palette.Get().Ink
			}
			return rest(app.Palette.Get())
		}
	}
	subtle := ink(func(p theme.Palette) s.Color { return p.Subtle })
	line := ui.Row().Style(
		s.Width(s.Fill), s.Padding(8, 8, 4, 8), s.Gap(8), s.Align(s.Center), s.Cursor(s.CursorPointer),
	).OnHover(hovered.Set).OnClick(func() { open.Set(!open.Peek()) }).
		Key("rail-usage").Role(ui.RoleButton).
		Label(func() string {
			sl := slot()
			return strings.NewReplacer("{engine}", sl.Name, "{count}", strconv.Itoa(sl.Accounts)).Replace(i18n.T("usage.quotaDetails"))
		}).
		Tooltip(func() string {
			sl := slot()
			return strings.TrimSpace(sl.Name + " · " + sl.Window.Label + " " + sl.Window.PercentText + " " + sl.Window.ResetText)
		})
	line.Children(func() {
		ui.Row().Style(s.Shrink(1), s.MinWidth(0), s.Align(s.Center)).Children(func() {
			quotaText(sz, func() string { return slot().Name }, subtle)
			quotaText(sz, func() string {
				sl := slot()
				switch {
				case sl.Via != "":
					return " · " + i18n.T("usage.viaMagpie")
				case sl.Accounts > 1:
					return " · " + strings.ReplaceAll(i18n.T("usage.accounts"), "{count}", strconv.Itoa(sl.Accounts))
				}
				return ""
			}, func() s.Color { return app.Palette.Get().Subtle })
		})
		ui.Box().Style(s.Grow(1), s.MinWidth(32)).Children(func() {
			ui.Dynamic(func() { usage.Track(app, slot().Window, 3) })
		})
		ui.Row().Style(s.Gap(4), s.Align(s.Center), s.NoShrink(true)).Children(func() {
			quotaText(sz, func() string { return slot().Window.Label }, subtle)
			quotaText(sz, func() string { return slot().Window.PercentText }, func() s.Color {
				return usage.ToneColor(app.Palette.Get(), slot().Window.Tone)
			})
			ui.Show(func() bool { return q.prefs.Get().show == "left" }, func() {
				quotaText(sz, func() string { return i18n.T("usage.left") }, subtle)
			}, func() {})
		})
	})
	ui.PopoverBase(line, open, func(panel ui.Element) {
		panel.Key("rail-usage-popover").Label(i18n.Peek("usage.quota")).Style(
			s.Width(376), s.MaxHeight(480), s.Radius(12),
			s.Background(func() s.Color { return app.Palette.Get().Menu }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		)
		panel.Children(func() {
			ui.ScrollView().Style(s.Width(s.Fill), s.Shrink(1), s.MinHeight(0)).Children(func() {
				ui.Column().Style(s.Width(s.Fill), s.Padding(8), s.Gap(8)).Children(func() {
					ui.Dynamic(func() { quotaGroups(app, sz, q.rows.Get(), q.prefs.Get()) })
				})
			})
			ui.Box().Style(s.Width(s.Fill), s.Padding(4, 8, 8, 8), s.NoShrink(true)).Children(func() {
				if _, ok := reg.Page("usage"); !ok {
					return
				}
				over := ui.NewSignal(false)
				ui.Box().Style(
					s.Width(s.Fill), s.Height(32), s.Radius(8), s.Align(s.Center), s.Justify(s.Center),
					s.Cursor(s.CursorPointer), s.BorderWidth(1),
					s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
					s.Background(func() s.Color {
						if over.Get() {
							return app.Palette.Get().Hover
						}
						return app.Palette.Get().Surface
					}),
				).OnHover(over.Set).OnClick(func() {
					open.Set(false)
					app.Page.Set("usage")
				}).Key("rail-usage-open").Role(ui.RoleButton).Label(i18n.Peek("shell.openUsage")).Children(func() {
					quotaText(sz, func() string { return i18n.T("shell.openUsage") }, func() s.Color { return app.Palette.Get().Ink })
				})
			})
		})
	}, ui.Placement{Side: ui.SideTop, Align: s.Start, Offset: 4})
}

func quotaGroups(app *state.App, sz theme.TypeScale, rows []usage.QuotaUsage, prefs quotaPrefs) {
	names := map[string]string{}
	for _, row := range rows {
		names[row.Vendor] = row.Name
	}
	ink := func() s.Color { return app.Palette.Get().Ink }
	muted := func() s.Color { return app.Palette.Get().Muted }
	subtle := func() s.Color { return app.Palette.Get().Subtle }
	fixed := func(v string) func() string { return func() string { return v } }
	for _, group := range usage.Groups(rows, prefs.show) {
		name := names[group.Vendor]
		if name == "" {
			name = group.Vendor
		}
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Padding(0, 2), s.Justify(s.SpaceBetween)).Children(func() {
			quotaText(sz, fixed(name), ink).Style(s.FontWeight(s.Semibold))
			if group.Via != "" {
				quotaText(sz, fixed(i18n.Peek("usage.viaMagpie")), subtle)
			}
		})
		for _, account := range group.Accounts {
			dated := false
			for _, w := range account.Windows {
				dated = dated || w.ResetText != ""
			}
			ui.Column().Style(
				s.Width(s.Fill), s.Gap(4), s.Padding(8), s.Radius(8), s.BorderWidth(1),
				s.BorderColor(func() s.Color {
					if account.Active {
						return app.Palette.Get().Line
					}
					return app.Palette.Get().LineFaint
				}),
				s.Background(func() s.Color { return app.Palette.Get().Surface }),
			).Children(func() {
				ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
					color := muted
					if account.Active {
						color = ink
					}
					quotaText(sz, fixed(usage.AccountName(account, prefs.masked)), color).Style(s.Grow(1), s.Shrink(1), s.MinWidth(0))
					tags := usage.AccountTags(account)
					ui.Row().Style(s.NoShrink(true)).Children(func() {
						if account.Active {
							quotaText(sz, fixed(i18n.Peek("usage.inUse")), func() s.Color { return app.Palette.Get().Success })
							if tags != "" {
								tags = " · " + tags
							}
						}
						if tags != "" {
							quotaText(sz, fixed(tags), subtle)
						}
					})
				})
				if account.Error != "" {
					quotaText(sz, fixed(i18n.Peek("usage.readFailedHint")), subtle).Tooltip(account.Error)
				}
				for _, w := range account.Windows {
					ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
						quotaText(sz, fixed(w.Label), subtle).Style(s.Width(64), s.NoShrink(true))
						ui.Box().Style(s.Grow(1), s.MinWidth(32)).Children(func() { usage.Track(app, w, 3) })
						quotaText(sz, fixed(w.PercentText), func() s.Color {
							return usage.ToneColor(app.Palette.Get(), w.Tone)
						}).Style(s.Width(44), s.NoShrink(true), s.TextAlign(s.End))
						if dated {
							quotaText(sz, fixed(w.ResetText), subtle).Style(s.Width(96), s.NoShrink(true), s.TextAlign(s.End))
						}
					})
				}
			})
		}
	}
}
