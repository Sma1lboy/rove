package workspace

import (
	"rove-native/internal/feature/terminal/tabdata"
	"rove-native/internal/kit"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

const (
	faceArchived = "archived"
	faceRemote   = "remote"
)

type paneFace struct {
	ID   string
	Kind string
}

func selectedFace(app *state.App) paneFace {
	id := app.Selected.Get()
	if id == "" || !app.Loaded.Get() {
		return paneFace{ID: id}
	}
	t, ok := app.FindTask(id)
	switch {
	case !ok || t.Deleting:
		return paneFace{}
	case t.Archived:
		return paneFace{ID: id, Kind: faceArchived}
	case t.Machine != nil && t.Machine.Stale:
		return paneFace{ID: id, Kind: faceRemote}
	}
	return paneFace{ID: id}
}

func remoteNotice(app *state.App, r *feature.Registry, taskID string) {
	sz := kit.Type(app)
	line := func(key string) {
		ui.Text(func() string {
			host := ""
			if t, ok := app.FindTask(taskID); ok && t.Machine != nil {
				host = t.Machine.Label
			}
			return strings.ReplaceAll(i18n.T(key), "{host}", host)
		}).Style(
			s.FontSize(sz.Meta), s.LineHeight(1.5), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
	}
	ui.Column().Key("workspace-remote-notice").Style(
		s.Width(s.Fill), s.Height(s.Fill), s.Align(s.Center), s.Justify(s.Center), s.Padding(24),
	).Children(func() {
		ui.Column().Style(s.MaxWidth(480), s.Padding(16), s.Gap(8), s.Align(s.Start)).Children(func() {
			line("workspace.filesElsewhere")
			line("workspace.filesHint")
			if cmd, ok := r.Command("machines.manage"); ok && cmd.Run != nil {
				ui.Button(func() string { return i18n.T("workspace.machines") }).Key("workspace-machines").
					OnClick(func() { cmd.Run(app) }).
					Style(s.FontSize(sz.Meta), s.Height(28), s.Radius(8), s.Padding(0, 12))
			}
		})
	})
}

func (m *Model) engineTabOf(ts *taskState) string {
	if t, ok := m.selectedLive(ts); ok && t.Kind == "engine" {
		return t.ID
	}
	for _, t := range ts.Tabs.Get() {
		if t.Kind == "engine" {
			return t.ID
		}
	}
	return ""
}

func (m *Model) restingPane(app *state.App, r *feature.Registry, taskID string) {
	ctx := ui.Current()
	sz := kit.Type(app)
	ts := m.taskState(taskID)
	m.enterTask(ts)
	ui.WatchFunc(func() []Tab { return ts.Tabs.Get() }, func(tabs, _ []Tab) { m.syncTabs(ts, tabs) }, tabdata.Equal)
	busy := ui.NewSignal(false)
	ui.Column().Style(
		s.Width(s.Fill), s.Height(s.Fill), s.Grow(1), s.MinHeight(0), s.PaddingTop(8),
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
	).Children(func() {
		ui.Row().Style(
			s.Width(s.Fill), s.NoShrink(true), s.Gap(12), s.Align(s.Center), s.Padding(0, 12, 8, 12),
		).Children(func() {
			ui.Text(func() string { return i18n.T("workspace.archived") }).Style(
				s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.Grow(1),
				s.TextColor(func() s.Color { return app.Palette.Get().Warning }),
			)
			ui.PrimaryButton(func() string { return i18n.T("workspace.unarchive") }).Key("workspace-unarchive").
				Disabled(func() bool {
					t, ok := app.FindTask(taskID)
					return busy.Get() || !ok || t.Machine != nil && t.Machine.Stale
				}).
				OnClick(func() {
					if m.hooks.Unarchive == nil || busy.Peek() {
						return
					}
					busy.Set(true)
					m.hooks.Unarchive(app, ctx, taskID, func() { busy.Set(false) })
				}).
				Style(s.FontSize(sz.Meta), s.Height(28), s.Radius(8), s.Padding(0, 12))
		})
		ui.Column().Style(s.Width(s.Fill), s.Grow(1), s.MinHeight(0)).Children(func() {
			ui.DynamicOn(func() string {
				if ts.Rev.Get() == 0 && ts.Err.Get() == "" {
					return "loading"
				}
				return "tab:" + m.engineTabOf(ts)
			}, func(key string) {
				tabID, ready := strings.CutPrefix(key, "tab:")
				if !ready || m.hooks.ChatView == nil {
					return
				}
				m.hooks.ChatView(app, r, taskID, tabID, func() bool { return app.Selected.Peek() == taskID }, nil)
			})
		})
	})
}
