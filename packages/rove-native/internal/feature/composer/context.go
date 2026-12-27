package composer

import (
	"fmt"
	"math"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/meter"
	"rove-native/internal/state"
)

func contextChip(app *state.App, r *feature.Registry, h feature.ComposerHandle, hooks Hooks) {
	sc := stateOf(app)
	sc.bind(h)
	percent, body := hooks.Context(app, r, h.TabID)
	ui.Show(func() bool {
		_, ok := percent()
		return ok
	}, func() {
		active := func() bool { return sc.contextOpen.Get() }
		label := func() string {
			n, _ := percent()
			return strings.ReplaceAll(i18n.T("composer.contextOpen"), "{percent}", fmt.Sprintf("%d", int(math.Round(n))))
		}
		var ring ui.Element
		btn := ui.Button("").Key("composer-context").Label(label).Tooltip(label).
			KeepFocus().
			OnClick(func() {
				if sc.contextOpen.Peek() {
					sc.contextOpen.Set(false)
					return
				}
				sc.closeMenus()
				sc.contextOpen.Set(true)
			}).
			Style(iconToolStyle(app), s.Background(func() s.Color {
				if active() {
					return app.Palette.Get().Hover
				}
				return s.Transparent
			})).Children(func() {
			ring = ui.Box().Style(s.Width(18), s.Height(18)).
				Draw(func(p *ui.Painter, rect ui.Rect) {
					n := ui.Untrack(func() float64 { n, _ := percent(); return n })
					pal := app.Palette.Peek()
					meter.DrawRing(p, rect, n, meter.Tone(pal, n, pal.Ink))
				})
		})
		ui.Watch(func() float64 {
			n, _ := percent()
			return n
		}, func(_, _ float64) {
			if ring.Valid() {
				ring.Repaint()
			}
		})
		ui.PopoverBase(btn, sc.contextOpen, func(panel ui.Element) {
			popoverPanel(app, panel)
			panel.Style(s.Width(384), s.MaxWidth(384), s.Padding(0), s.Gap(0))
			body(func() { sc.contextOpen.Set(false) })
		}, ui.Placement{Side: ui.SideTop, Align: s.End, Offset: 6})
	}, func() {})
}
