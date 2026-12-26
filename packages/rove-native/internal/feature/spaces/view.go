package spaces

import (
	"encoding/json"

	"github.com/egoist/mygo"
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/desktop"
	"rove-native/internal/editorui"
	"rove-native/internal/feature"
	"rove-native/internal/icons"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

var svgs = map[string]*ui.SVG{}

func spaceIcon(raw json.RawMessage) ui.Element {
	var icon struct {
		Name string `json:"name"`
		SVG  string `json:"svg"`
	}
	_ = json.Unmarshal(raw, &icon)
	if icon.SVG != "" {
		svg, ok := svgs[icon.SVG]
		if !ok {
			svg, _ = ui.ParseSVG([]byte(icon.SVG))
			svgs[icon.SVG] = svg
		}
		if svg != nil {
			return ui.Icon(svg)
		}
	}
	if svg, ok := icons.Lookup(icon.Name); ok {
		return ui.Icon(svg)
	}
	return icons.Icon("planet")
}

func navRows(app *state.App, m *Model) []feature.NavRow {
	if win := mygo.CurrentWindow(); win != nil {
		m.win = win
	}
	m.rev.Get()
	var rows []feature.NavRow
	for _, sp := range m.spaces {
		rows = append(rows, feature.NavRow{
			Key:   "space:" + sp.Space,
			Label: sp.Title,
			Mark:  func() ui.Element { return spaceIcon(sp.Icon) },
			Active: func() bool {
				m.rev.Get()
				return app.Page.Get() == "spaces" && m.selected == sp.Space
			},
			Click: func() {
				m.selected = sp.Space
				m.bump()
				app.Page.Set("spaces")
			},
		})
	}
	return rows
}

func pageView(app *state.App, m *Model) {
	if win := mygo.CurrentWindow(); win != nil {
		m.win = win
	}
	ctx := ui.Current()
	ui.OnCleanup(func() {
		m.shareOpen.Set(false)
		m.versionsOpen.Set(false)
	})
	ui.Watch(app.Palette.Get, func(_, _ theme.Palette) { m.retheme() })
	ui.DynamicOn(func() string {
		m.rev.Get()
		if _, ok := m.spaceInfo(m.selected); ok {
			return m.selected
		}
		if m.listed {
			return "\x00gone"
		}
		return "\x00pending"
	}, func(key string) {
		switch key {
		case "\x00pending":
			editorui.PendingRows(app, 4, 12, 16, 12, 16)
		case "\x00gone":
			emptyState(app, func() string { return tr("spaces.gone") }, nil)
		default:
			spaceView(app, m, key)
		}
	})
	shareDialog(app, m, ctx)
	versionsDialog(app, m, ctx)
}

func emptyState(app *state.App, msg func() string, again func()) {
	sz := editorui.TypeScale(app)
	ui.Column().Style(s.Grow(1), s.Width(s.Fill), s.MinHeight(0), s.Align(s.Center), s.Justify(s.Center), s.Gap(8), s.Padding(24)).Children(func() {
		ui.Text(msg).Selectable().Style(
			s.FontSize(sz.Meta), s.LineHeight(1.5), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
		if again != nil {
			ui.Button(func() string { return tr("spaces.again") }).Key("space-again").
				OnClick(again).Style(editorui.ButtonStyle(app, 26)...)
		}
	})
}

func spaceView(app *state.App, m *Model, space string) {
	sz := editorui.TypeScale(app)
	o := m.mountSpace(space)
	ui.OnCleanup(o.close)
	app.Post(o.sync)
	info := func() SpaceInfo {
		m.rev.Get()
		o.rev.Get()
		one, _ := m.spaceInfo(space)
		return one
	}
	ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
		ui.Row().Style(
			s.Width(s.Fill), s.Height(38), s.Padding(4, 12), s.Gap(6), s.Align(s.Center), s.NoShrink(true),
		).Children(func() {
			ui.Text(func() string { return info().Title }).Style(
				s.FontSize(sz.Title), s.FontWeight(s.Medium), s.Grow(1), s.MinWidth(0), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
			editorui.IconButton(app, "history", "spaces.versions.name", "space-versions-open", func() {
				m.openVersions(space)
			})
			editorui.IconButton(app, "share", "spaces.share.button", "space-share-open", func() {
				m.openShare(space)
			})
		})
		ui.DynamicOn(func() string {
			o.rev.Get()
			i := info()
			switch {
			case o.unsupported != "":
				return o.unsupported
			case o.shown == 0 && o.nextVersion(i) == 0:
				return "empty"
			}
			return "stage"
		}, func(mode string) {
			switch mode {
			case "old":
				emptyState(app, func() string { return tr("spaces.tooOld") }, nil)
			case "cut":
				emptyState(app, func() string { return tr("spaces.cut") }, func() {
					o.unsupported = ""
					o.sync()
				})
			case "empty":
				why := func() string {
					i := info()
					if broke, ok := o.firstError(i.Version); ok {
						return fill(tr("spaces.broken"), "error", broke)
					}
					if o.live.failed != "" {
						return o.live.failed
					}
					if i.Error != "" {
						return i.Error
					}
					return tr("spaces.empty")
				}
				ui.DynamicOn(func() bool { _, bad := o.firstError(info().Version); return bad }, func(bad bool) {
					var again func()
					if bad {
						again = o.retryBroken
					}
					emptyState(app, why, again)
				})
			default:
				stageView(app, o, info)
			}
		})
	})
}

func lineStyle() []s.Attr {
	return []s.Attr{s.Width(s.Fill), s.Padding(0, 12, 8, 12), s.Gap(12), s.Align(s.Center), s.Wrap(true), s.NoShrink(true)}
}

func stageView(app *state.App, o *openSpace, info func() SpaceInfo) {
	sz := editorui.TypeScale(app)
	errorInk := s.TextColor(func() s.Color { return editorui.ErrorInk(app) })
	why := func() string {
		if failed := o.live.failed; failed != "" {
			info()
			return failed
		}
		return info().Error
	}
	ui.Show(func() bool { return why() != "" }, func() {
		ui.Row().Style(lineStyle()...).Children(func() {
			ui.Text(why).Selectable().Style(s.FontSize(sz.Meta), s.Grow(1), s.MinWidth(0), s.Wrap(true), errorInk)
		})
	})
	ui.Show(func() bool { _, bad := o.firstError(info().Version); return bad && o.shown != 0 }, func() {
		ui.Row().Style(lineStyle()...).Children(func() {
			ui.Text(func() string {
				broke, _ := o.firstError(info().Version)
				return fill(tr("spaces.kept"), "error", broke)
			}).Selectable().Style(s.FontSize(sz.Meta), s.Grow(1), s.MinWidth(0), s.Wrap(true), errorInk)
			ui.Button(func() string { return tr("spaces.again") }).Key("space-again").
				OnClick(o.retryBroken).Style(editorui.ButtonStyle(app, 26)...)
		})
	})
	ui.Show(func() bool { o.rev.Get(); return o.address != "" }, func() {
		ui.Row().Style(lineStyle()...).Children(func() {
			ui.Text(func() string {
				o.rev.Get()
				return fill(tr("spaces.wantsOpen"), "address", o.address)
			}).Selectable().Style(s.FontSize(sz.Meta), s.Grow(1), s.MinWidth(0), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
			dismiss := func() {
				o.address = ""
				o.bump()
			}
			ui.Button(func() string { return tr("spaces.cancel") }).Key("space-open-cancel").
				OnClick(dismiss).Style(editorui.ButtonStyle(app, 26)...)
			ui.Button(func() string { return tr("spaces.open") }).Key("space-open-confirm").OnClick(func() {
				if o.address != "" {
					_ = desktop.OpenURL(o.address)
					dismiss()
				}
			}).Style(editorui.PrimaryButtonStyle(app, 26)...)
		})
	})
	ui.DynamicOn(func() int {
		o.rev.Get()
		if o.asks.now == nil {
			return 0
		}
		return o.asks.now.id
	}, func(id int) {
		if id != 0 && o.asks.now != nil {
			runLine(o, o.asks.now)
		}
	})
	ui.Column().Style(
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Position(s.Relative),
		s.BorderWidth(1, 0, 0, 0), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	).Children(func() {
		ui.Show(func() bool { o.rev.Get(); return o.shown == 0 }, func() {
			editorui.PendingRows(app, 4, 16, 16, 16, 16)
		})
		ui.For(o.frames, func(f *frame) int { return f.version }, func(f *frame) {
			ui.WebView(f.page.View()).Style(
				s.Position(s.Absolute), s.Top(0), s.Left(0), s.Width(s.Fill), s.Height(s.Fill),
				s.Opacity(func() float32 {
					o.rev.Get()
					if f.version == o.shown || f.version == o.leaving {
						return 1
					}
					return 0
				}),
				s.ZIndex(func() int {
					o.rev.Get()
					switch f.version {
					case o.shown:
						return 2
					case o.leaving:
						return 1
					}
					return 0
				}),
			)
		})
	})
}
