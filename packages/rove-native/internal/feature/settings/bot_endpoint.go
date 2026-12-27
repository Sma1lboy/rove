package settings

import (
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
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
	last  botEndpointData
}

func botEndpointFor(m *model) *botEndpointState {
	return m.stateOf("botEndpoint", func() any {
		return &botEndpointState{
			load:  newLoader[botEndpointData](m.app, "bots.endpoint", nil),
			url:   ui.NewSignal(""),
			model: ui.NewSignal(""),
			key:   ui.NewSignal(""),
			save:  ui.NewSignal(false),
			err:   ui.NewSignal(""),
		}
	}).(*botEndpointState)
}

func (st *botEndpointState) set(app *state.App, args map[string]string) {
	if st.save.Peek() {
		return
	}
	st.save.Set(true)
	st.err.Set("")
	kit.Go(app, 15*time.Second, "bots.endpointSet", args, func(out botEndpointData, err error) {
		st.save.Set(false)
		if err != nil {
			st.err.Set(kit.ErrorText(err))
			return
		}
		st.load.data.Set(out)
		st.load.loaded.Set(1)
		if v, ok := args["baseUrl"]; ok && strings.TrimSpace(st.url.Peek()) == v {
			st.url.Set(out.BaseURL)
		}
		if v, ok := args["model"]; ok && strings.TrimSpace(st.model.Peek()) == v {
			st.model.Set(out.Model)
		}
		if v, ok := args["token"]; ok && strings.TrimSpace(st.key.Peek()) == v {
			st.key.Set("")
		}
	})
}

func botEndpointView(app *state.App, m *model) {
	st := botEndpointFor(m)
	st.load.ensure()
	ui.Watch(st.load.data.Get, func(v, _ botEndpointData) {
		if st.url.Peek() == st.last.BaseURL {
			st.url.Set(v.BaseURL)
		}
		if st.model.Peek() == st.last.Model {
			st.model.Set(v.Model)
		}
		st.last = v
	})
	ui.Show(func() bool { return st.load.loaded.Get() == 1 }, func() {
		sz := kit.Type(app)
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
						Style(s.Of(kit.Input(app), s.Width(224)))
				})
				settingRow(app, "engines.botEndpoint.key", tr("settings.engines.botEndpointKey"), tr("settings.engines.botEndpointKeyHint"), func() {
					input := ui.TextInput(st.key)
					input.Password(true)
					input.Disabled(func() bool { return st.load.data.Get().BaseURL == "" })
					input.OnKey(func(k ui.KeyEvent) bool {
						if k.Key == ui.KeyEscape && k.Mods == 0 && st.key.Peek() != "" {
							st.key.Set("")
							return true
						}
						return false
					})
					input.Placeholder(func() string {
						if hint := st.load.data.Get().KeyHint; hint != "" {
							return tf("settings.engines.botEndpointKeySaved", "hint", hint)
						}
						return ""
					})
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
						Style(s.Of(kit.Input(app), s.Width(224)))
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
						Style(s.Of(kit.Input(app), s.Width(224)))
				})
				ui.Show(func() bool { return st.err.Get() != "" }, func() {
					ui.Text(func() string { return st.err.Get() }).Style(
						s.FontSize(sz.Meta), s.Padding(0, 16, 12, 16), s.Wrap(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Error }),
					)
				}, func() {})
			})
		})
	}, func() {
		ui.Text(func() string { return i18n.T("settings.loading") }).Style(
			s.FontSize(kit.Type(app).Body),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
	})
}
