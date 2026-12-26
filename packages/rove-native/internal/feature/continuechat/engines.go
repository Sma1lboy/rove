package continuechat

import (
	"context"
	"log"
	"slices"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
)

type engineChoice struct {
	ID   string
	Name string
	Icon icons.EngineIcon
}

func (d *dialogState) loadEngines(want string) {
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	var reply struct {
		Engines []struct {
			ID        string               `json:"id"`
			Name      string               `json:"name"`
			Enabled   *bool                `json:"enabled"`
			Installed *bool                `json:"installed"`
			Ready     *bool                `json:"ready"`
			Icon      *icons.RawEngineIcon `json:"icon"`
		} `json:"engines"`
		Preferred string `json:"preferred"`
	}
	if err := d.request(ctx, "engines.list", nil, &reply); err != nil {
		log.Printf("[rove-native] engines.list: %v", err)
		return
	}
	var list []engineChoice
	fallback := ""
	for _, e := range reply.Engines {
		if (e.Enabled != nil && !*e.Enabled) || (e.Installed != nil && !*e.Installed) {
			continue
		}
		name := e.Name
		if name == "" {
			name = e.ID
		}
		list = append(list, engineChoice{ID: e.ID, Name: name, Icon: icons.ParseEngineIcon(e.Icon)})
		if fallback == "" && (e.Ready == nil || *e.Ready) {
			fallback = e.ID
		}
	}
	d.post(func() {
		d.engines.Set(list)
		offered := func(id string) bool {
			return slices.ContainsFunc(d.engines.Peek(), func(e engineChoice) bool { return e.ID == id })
		}
		for _, id := range []string{d.engine.Peek(), want, reply.Preferred, fallback} {
			if offered(id) {
				d.engine.Set(id)
				return
			}
		}
		d.engine.Set("")
	})
}

func (d *dialogState) cycleEngine() {
	list := d.engines.Peek()
	if len(list) == 0 {
		return
	}
	at := slices.IndexFunc(list, func(e engineChoice) bool { return e.ID == d.engine.Peek() })
	d.engine.Set(list[(at+1)%len(list)].ID)
}

func engineMark(app *state.App, icon icons.EngineIcon) {
	var img ui.Element
	switch {
	case icon.Img != nil:
		src := icon.Img
		img = ui.Image(func() ui.ImageSource { return src }).Fit(ui.Contain).Element
	case icon.SVG != nil:
		img = ui.Image(icon.SVG).Fit(ui.Contain).Element
	default:
		return
	}
	img.Style(
		s.Width(16), s.Height(16), s.NoShrink(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
	)
}

func enginePicker(app *state.App, d *dialogState) {
	ui.Dynamic(func() {
		list := d.engines.Get()
		current := d.engine.Get()
		at := slices.IndexFunc(list, func(e engineChoice) bool { return e.ID == current })
		if at < 0 {
			return
		}
		picked := list[at]
		open := ui.NewSignal(false)
		anchor := ui.Row().Key("continuechat-engine").
			Label(func() string { return i18n.T("continuechat.engine") + ": " + picked.Name }).
			Focusable().Role(ui.RoleButton).OnClick(func() { open.Set(!open.Peek()) })
		anchor.Style(
			s.Height(32), s.Padding(0, 10), s.Gap(6), s.Align(s.Center), s.Radius(8), s.Cursor(s.CursorPointer),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			s.Hover(s.Background(s.Palette.SurfaceHover)),
		).Children(func() {
			engineMark(app, picked.Icon)
			text(app, picked.Name, body, ink)
			icons.Icon("chevron-down").Style(s.Width(12), s.Height(12),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
		})
		ui.PopoverBase(anchor, open, func(panel ui.Element) {
			panel.Style(
				s.Width(260), s.Padding(4), s.Gap(1), s.Radius(12),
				s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
				s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			)
			ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(420)).Children(func() {
				ui.Column().Style(s.Width(s.Fill), s.Gap(1)).Children(func() {
					for _, e := range list {
						row := ui.Row().Key("continuechat-engine-option:" + e.ID).Label(e.Name).
							Focusable().Role(ui.RoleButton).OnClick(func() {
							d.engine.Set(e.ID)
							open.Set(false)
						})
						row.Style(
							s.Width(s.Fill), s.MinHeight(32), s.Padding(0, 12), s.Gap(8), s.Align(s.Center),
							s.Radius(8), s.Cursor(s.CursorPointer), s.Hover(s.Background(s.Palette.SurfaceHover)),
						).Children(func() {
							engineMark(app, e.Icon)
							text(app, e.Name, body, ink).Style(s.Grow(1))
							if e.ID == current {
								icons.Icon("check").Style(s.Width(14), s.Height(14),
									s.TextColor(func() s.Color { return app.Palette.Get().Accent }))
							}
						})
					}
				})
			})
		}, ui.Placement{Side: ui.SideTop, Align: s.Start, Offset: 8})
	})
}
