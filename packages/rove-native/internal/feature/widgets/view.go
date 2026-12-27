package widgets

import (
	"slices"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/editorui"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

// dialogWidth is rove-web's DialogShell, where the desktop shows this.
const dialogWidth = 440

func pageView(app *state.App, m *model) {
	if c := ui.Current(); c != nil {
		m.ctx = c
	}
	ui.AfterFrame(m.open)
	ui.OnCleanup(m.close)
	sz := kit.Type(app)
	muted := func() s.Color { return app.Palette.Get().Muted }
	status := func(key string) {
		ui.Text(func() string { return tr(key) }).Selectable().Style(
			s.Width(s.Fill), s.Padding(12, 0), s.FontSize(sz.Body), s.LineHeight(theme.BodyLineHeight),
			s.TextColor(muted),
		)
	}
	ui.ScrollView().Style(
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill),
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
	).Children(func() {
		ui.Column().Style(s.Width(s.Fill), s.Align(s.Center), s.Padding(24, 20)).Children(func() {
			ui.Column().Style(s.Width(s.Fill), s.MaxWidth(dialogWidth), s.Gap(12)).Children(func() {
				ui.Text(func() string { return tr("widgets.dialog") }).Style(
					s.FontSize(sz.Title), s.FontWeight(s.Semibold),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				ui.Dynamic(func() {
					m.rev.Get()
					pal := app.Palette.Get()
					switch {
					case !m.loaded && m.failed:
						editorui.ErrorRow(app, func() string { return fill(tr("widgets.loadFailed"), "error", m.err) },
							m.retry, "widgets-retry", 12, 0, 12, 0)
					case !m.loaded:
						editorui.PendingRows(app, 3, 6, 0, 6, 0)
					case len(m.rows) == 0:
						status("widgets.none")
					default:
						for _, row := range m.rows {
							widgetGroup(app, m, row, pal, sz)
						}
					}
				})
				status("widgets.addOnPhone")
			})
		})
	})
}

// previewSizes are the sizes the row draws, in rove-web's order.
func previewSizes(row widgetRow) []string {
	var sizes []string
	if row.Home != nil {
		for _, size := range []string{"medium", "small", "large"} {
			if _, ok := row.Home.Layouts[size]; ok {
				sizes = append(sizes, size)
			}
		}
	}
	if row.Lock != nil {
		sizes = append(sizes, "lock")
	}
	return sizes
}

func preview(app *state.App, m *model, row widgetRow, pal theme.Palette, now time.Time) {
	sizes := previewSizes(row)
	if len(sizes) == 0 {
		sizes = []string{"medium"}
	}
	key := row.Widget + "|" + strings.Join(sizes, ",")
	pick := m.picked[key]
	if pick == nil {
		pick = ui.NewSignal(0) // medium leads when the row has it
		m.picked[key] = pick
	}
	ui.Column().Style(s.Width(s.Fill), s.Gap(12), s.Padding(12, 16), s.Align(s.Center)).Children(func() {
		ui.Column().Style(
			s.Width(s.Fill), s.MinHeight(192), s.Padding(16), s.Radius(12),
			s.Align(s.Center), s.Justify(s.Center), s.Background(pal.Inset),
		).Children(func() {
			ui.Dynamic(func() {
				size := sizes[min(max(pick.Get(), 0), len(sizes)-1)]
				face := row.Home
				if size == "lock" {
					face = row.Lock
				}
				faceView(app, pal, face, size, row.At, now)
			})
		})
		if len(sizes) > 1 {
			key := "widget-size:" + row.Widget
			picks := make([]kit.Pick, len(sizes))
			for i, size := range sizes {
				picks[i] = kit.Pick{Value: size, Label: func() string { return tr("widgets.sizes." + size) }}
			}
			ui.Dynamic(func() {
				current := sizes[min(max(pick.Get(), 0), len(sizes)-1)]
				kit.Segmented(app, key, current, picks, func(size string) { pick.Set(slices.Index(sizes, size)) }).
					Key(key).Label(func() string { return tr("widgets.size") })
			})
		}
	})
}

// widgetGroup is rove-web's settings Group: a title, one bordered card and the
// mod's name under it.
func widgetGroup(app *state.App, m *model, row widgetRow, pal theme.Palette, sz theme.TypeScale) {
	now := time.Now()
	ui.Column().Style(s.Width(s.Fill)).Children(func() {
		if row.Title != "" {
			ui.Text(row.Title).Style(
				s.Padding(0, 16, 8, 16), s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.TextColor(pal.Subtle),
			)
		}
		ui.Column().Style(
			s.Width(s.Fill), s.Radius(12), s.BorderWidth(1), s.BorderColor(pal.Line), s.Background(pal.Surface),
			s.Overflow(s.Clip),
		).Children(func() {
			if row.Home != nil || row.Lock != nil {
				preview(app, m, row, pal, now)
				ui.Box().Style(s.Width(s.Fill), s.Padding(0, 16)).Children(func() {
					ui.Box().Style(s.Width(s.Fill), s.Height(1), s.Background(pal.Line.Alpha(0.6)))
				})
			}
			syncedRow(app, m, row, pal, sz, now)
		})
		if row.Mod != "" && row.Mod != row.Title {
			ui.Text(row.Mod).Selectable().Style(
				s.Padding(8, 16, 0, 16), s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.TextColor(pal.Subtle),
			)
		}
	})
}

func syncedRow(app *state.App, m *model, row widgetRow, pal theme.Palette, sz theme.TypeScale, now time.Time) {
	hint := tr("widgets.never")
	if row.At != nil {
		hint = clock(time.UnixMilli(*row.At))
		if row.ExpiresAt != nil && *row.ExpiresAt <= now.UnixMilli() {
			hint += " · " + tr("widgets.stale")
		}
	}
	ui.Row().Style(s.Width(s.Fill), s.MinHeight(48), s.Padding(12, 16), s.Gap(24), s.Align(s.Center)).Children(func() {
		ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(4)).Children(func() {
			ui.Text(tr("widgets.synced")).Style(s.FontSize(sz.Body), s.FontWeight(s.Medium), s.TextColor(pal.Ink))
			ui.Text(hint).Style(s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.TextColor(pal.Muted))
			if row.Error != "" {
				ui.Text(fill(tr("widgets.failed"), "error", row.Error)).Selectable().Style(
					s.MarginTop(8), s.FontSize(sz.Meta), s.Wrap(true), s.TextColor(editorui.ErrorInk(app)),
				)
			}
		})
		busy := m.busy[row.Widget]
		label := tr("widgets.refresh")
		if busy {
			label = tr("widgets.refreshing")
		}
		kit.Button(app, kit.ButtonProps{Key: "widget-refresh:" + row.Widget, Height: 32, Label: kit.Fixed(label),
			Disabled: func() bool { return busy },
			OnClick:  func() { m.refresh(row.Widget) }})
	})
}
