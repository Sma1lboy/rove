package shell

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func footer(app *state.App, reg *feature.Registry, quota quotaSignals) {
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
	cue := func() {
		ui.Show(func() bool { return len(gap.Get()) > 0 }, func() {
			ui.Text(func() string { return i18n.T("shell.skillCue") }).Style(
				s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true), s.Shrink(1), s.MinWidth(0),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			).Tooltip(func() string { return fmt.Sprintf(i18n.T("shell.skillHint"), strings.Join(gap.Get(), ", ")) })
		}, func() {})
	}
	hasSlot := func() bool {
		_, ok := quota.slot(app)
		return ok
	}
	ui.Show(func() bool { return hasSettings || hasSlot() }, func() {
		ui.Column().Style(
			s.Width(s.Fill), s.Padding(8), s.NoShrink(true),
			s.BorderWidth(1, 0, 0, 0),
			s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		).Children(func() {
			ui.Show(hasSlot, func() { quotaLine(app, reg, quota) }, func() {})
			ui.Show(func() bool { return hasSettings }, func() {
				navRow(app, "rail-settings", settingsTitle, "settings", nil, func() { app.Page.Set("settings") }, "", "settings.open", false, cue)
			}, func() {})
		})
	}, func() {})
}
