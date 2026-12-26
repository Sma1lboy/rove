package settings

import (
	"context"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

type botEndpointData struct {
	BaseURL string `json:"baseUrl"`
	Model   string `json:"model"`
	KeyHint string `json:"keyHint"`
}

type botEndpointState struct {
	load  *loader[botEndpointData]
	url   *ui.Signal[string]
	model *ui.Signal[string]
	key   *ui.Signal[string]
	save  *ui.Signal[bool]
	err   *ui.Signal[string]
}

func botEndpointFor(m *model) *botEndpointState {
	return m.stateOf("botEndpoint", func() any {
		st := &botEndpointState{
			load:  newLoader[botEndpointData](m.app, "bots.endpoint", nil),
			url:   ui.NewSignal(""),
			model: ui.NewSignal(""),
			key:   ui.NewSignal(""),
			save:  ui.NewSignal(false),
			err:   ui.NewSignal(""),
		}
		ui.Watch(st.load.data.Get, func(v, _ botEndpointData) {
			if st.url.Peek() != v.BaseURL {
				st.url.Set(v.BaseURL)
			}
			if st.model.Peek() != v.Model {
				st.model.Set(v.Model)
			}
		}, func(a, b botEndpointData) bool { return a == b })
		return st
	}).(*botEndpointState)
}

func (st *botEndpointState) set(app *state.App, args map[string]string) {
	if st.save.Peek() {
		return
	}
	st.save.Set(true)
	st.err.Set("")
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var out botEndpointData
		err := app.Client.Request(ctx, "bots.endpointSet", args, &out)
		app.Post(func() {
			st.save.Set(false)
			if err != nil {
				st.err.Set(errorText(err))
				return
			}
			st.load.data.Set(out)
			st.load.loaded.Set(1)
			st.url.Set(out.BaseURL)
			st.model.Set(out.Model)
			st.key.Set("")
		})
	}()
}

func botEndpointView(app *state.App, m *model) {
	st := botEndpointFor(m)
	st.load.ensure()
	ui.Show(func() bool { return st.load.loaded.Get() == 1 }, func() {
		sz := typeScale(app)
		ui.Column().Style(s.Width(s.Fill), s.Gap(6)).Children(func() {
			settingGroupFoot(app, "settings.engines.botEndpoint", tr("settings.engines.botEndpointHint"), func() {
				settingRow(app, "engines.botEndpoint.url", tr("settings.engines.botEndpointUrl"), tr("settings.engines.botEndpointUrlHint"), func() {
					input := ui.TextInput(st.url)
					input.Placeholder("http://127.0.0.1:3425")
					commit := func() {
						val := strings.TrimSpace(st.url.Peek())
						if val == st.load.data.Peek().BaseURL {
							return
						}
						st.set(app, map[string]string{"baseUrl": val})
					}
					input.OnSubmit(commit)
					input.OnFocus(func(in bool) {
						if !in {
							commit()
						}
					})
					input.Key("setting-input:engines.botEndpoint.url").Label(tr("settings.engines.botEndpointUrl")).
						Style(s.Of(inputStyle(app), s.Width(220)))
				})
				settingRow(app, "engines.botEndpoint.key", tr("settings.engines.botEndpointKey"), tr("settings.engines.botEndpointKeyHint"), func() {
					input := ui.TextInput(st.key)
					input.Password(true)
					if hint := st.load.data.Get().KeyHint; hint != "" {
						input.Placeholder(tf("settings.engines.botEndpointKeySaved", "hint", hint))
					}
					commit := func() {
						val := strings.TrimSpace(st.key.Peek())
						if val == "" {
							return
						}
						st.set(app, map[string]string{"token": val})
					}
					input.OnSubmit(commit)
					input.OnFocus(func(in bool) {
						if !in {
							commit()
						}
					})
					input.Key("setting-input:engines.botEndpoint.key").Label(tr("settings.engines.botEndpointKey")).
						Style(s.Of(inputStyle(app), s.Width(220)))
				})
				settingRow(app, "engines.botEndpoint.model", tr("settings.engines.botEndpointModel"), tr("settings.engines.botEndpointModelHint"), func() {
					input := ui.TextInput(st.model)
					commit := func() {
						val := strings.TrimSpace(st.model.Peek())
						if val == st.load.data.Peek().Model {
							return
						}
						st.set(app, map[string]string{"model": val})
					}
					input.OnSubmit(commit)
					input.OnFocus(func(in bool) {
						if !in {
							commit()
						}
					})
					input.Key("setting-input:engines.botEndpoint.model").Label(tr("settings.engines.botEndpointModel")).
						Style(s.Of(inputStyle(app), s.Width(220)))
				})
				ui.Show(func() bool { return st.err.Get() != "" }, func() {
					ui.Text(func() string { return st.err.Get() }).Style(
						s.FontSize(sz.Meta), s.Padding(0, 14, 8, 14), s.Wrap(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Error }),
					)
				}, func() {})
			})
		})
	}, func() {
		ui.Text(func() string { return i18n.T("settings.loading") }).Style(
			s.FontSize(typeScale(app).Body),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
	})
}
