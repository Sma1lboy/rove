package spaces

import (
	"time"

	"encoding/json"

	"github.com/egoist/mygo"
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/desktop"
	"rove-native/internal/editorui"
	"rove-native/internal/feature"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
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
			kit.Empty(app, kit.EmptyProps{Live: func() string { return tr("spaces.gone") }})
		default:
			spaceView(app, m, key)
		}
	})
	shareDialog(app, m, ctx)
	versionsDialog(app, m, ctx)
}

func spaceView(app *state.App, m *Model, space string) {
	sz := kit.Type(app)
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
			kit.IconButton(app, kit.IconButtonProps{Key: "space-versions-open", Icon: "history", IconSize: 14,
				Label:   func() string { return tr("spaces.versions.name") },
				OnClick: func() { m.openVersions(space) }})
			kit.IconButton(app, kit.IconButtonProps{Key: "space-share-open", Icon: "share", IconSize: 14,
				Label:   func() string { return tr("spaces.share.button") },
				OnClick: func() { m.openShare(space) }})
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
				kit.Empty(app, kit.EmptyProps{Live: func() string { return tr("spaces.tooOld") }})
			case "cut":
				kit.Empty(app, kit.EmptyProps{Live: func() string { return tr("spaces.cut") }, Key: "space-again", RetryLabel: againLabel, Retry: func() {
					o.unsupported = ""
					o.sync()
				}})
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
					kit.Empty(app, kit.EmptyProps{Live: why, Key: "space-again", RetryLabel: againLabel, Retry: again})
				})
			default:
				stageView(app, o, info)
			}
		})
	})
}

func againLabel() string { return tr("spaces.again") }

// arrive is rove-web's Arrive for a line that appears over the page: it folds
// in from above, unless the desktop asks for less motion.
func arrive() s.Attr {
	if c := ui.Current(); c != nil && c.Preferences().ReduceMotion {
		return s.Of()
	}
	return s.Of(
		ui.Animate(&ui.Transition{Animation: ui.Animation{Duration: 180 * time.Millisecond}, Opacity: true, Pose: true}),
		s.Enter(s.Opacity(0), s.Y(-8)),
	)
}

// crossfade is rove-web's 150ms swap between two versions of a page.
func crossfade() s.Attr {
	if c := ui.Current(); c != nil && c.Preferences().ReduceMotion {
		return s.Of()
	}
	return ui.Animate(&ui.Transition{Animation: ui.Animation{Duration: 150 * time.Millisecond}, Opacity: true})
}

func lineStyle() []s.Attr {
	return []s.Attr{s.Width(s.Fill), s.Padding(0, 12, 8, 12), s.Gap(12), s.Align(s.Center), s.Wrap(true), s.NoShrink(true)}
}

func stageView(app *state.App, o *openSpace, info func() SpaceInfo) {
	sz := kit.Type(app)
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
		ui.Row().Style(append(lineStyle(), arrive())...).Children(func() {
			ui.Text(func() string {
				broke, _ := o.firstError(info().Version)
				return fill(tr("spaces.kept"), "error", broke)
			}).Selectable().Style(s.FontSize(sz.Meta), s.Grow(1), s.MinWidth(0), s.Wrap(true), errorInk)
			kit.Button(app, kit.ButtonProps{Key: "space-again", Height: 26, Label: againLabel, OnClick: o.retryBroken})
		})
	})
	ui.Show(func() bool { o.rev.Get(); return o.address != "" }, func() {
		ui.Row().Style(append(lineStyle(), arrive())...).Children(func() {
			ui.Text(func() string {
				o.rev.Get()
				return fill(tr("spaces.wantsOpen"), "address", o.address)
			}).Selectable().Style(s.FontSize(sz.Meta), s.Grow(1), s.MinWidth(0), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
			dismiss := func() {
				o.address = ""
				o.bump()
			}
			kit.Button(app, kit.ButtonProps{Key: "space-open-cancel", Height: 26, Label: func() string { return tr("spaces.cancel") }, OnClick: dismiss})
			kit.Button(app, kit.ButtonProps{Key: "space-open-confirm", Height: 26, Tone: kit.Primary, Label: func() string { return tr("spaces.open") }, OnClick: func() {
				if o.address != "" {
					_ = desktop.OpenURL(o.address)
					dismiss()
				}
			}})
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
			ui.WebView(f.page.View()).Style(crossfade(),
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
