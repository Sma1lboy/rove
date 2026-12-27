package settings

import (
	"context"
	"rove-native/internal/kit"
	"strconv"
	"time"
	"unicode/utf16"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

type authStatus struct {
	Mode        string   `json:"mode"`
	Modes       []string `json:"modes"`
	HasPassword bool     `json:"hasPassword"`
	MinPassword int      `json:"minPassword"`
}

type signInState struct {
	m        *model
	auth     *loader[authStatus]
	asking   *ui.Signal[bool]
	password *ui.Signal[string]
	err      *ui.Signal[string]
	busy     *ui.Signal[bool]
}

func signInFor(m *model) *signInState {
	return m.stateOf("about.signIn", func() any {
		return &signInState{
			m:        m,
			auth:     newLoader[authStatus](m.app, "auth.status", nil),
			asking:   ui.NewSignal(false),
			password: ui.NewSignal(""),
			err:      ui.NewSignal(""),
			busy:     ui.NewSignal(false),
		}
	}).(*signInState)
}

func (st *signInState) shown() string {
	if st.asking.Get() {
		return "password"
	}
	return st.auth.data.Get().Mode
}

func (st *signInState) pick(mode string) {
	if st.busy.Peek() {
		return
	}
	cur := st.auth.data.Peek()
	switch {
	case mode == cur.Mode:
		st.asking.Set(false)
	case mode == "password" && !cur.HasPassword:
		st.asking.Set(true)
	default:
		st.set(mode, "")
	}
}

func (st *signInState) short(password string) bool {
	return len(utf16.Encode([]rune(password))) < max(st.auth.data.Peek().MinPassword, 1)
}

func (st *signInState) savePassword() {
	if password := st.password.Peek(); !st.busy.Peek() && !st.short(password) {
		st.set("password", password)
	}
}

func (st *signInState) set(mode, password string) {
	st.busy.Set(true)
	st.err.Set("")
	args := map[string]any{"mode": mode}
	if password != "" {
		args["password"] = password
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		var reply struct {
			Token string `json:"token"`
		}
		err := st.m.app.Client.Request(ctx, "auth.setMode", args, &reply)
		st.m.app.Post(func() {
			st.busy.Set(false)
			st.auth.reload()
			if err != nil {
				st.err.Set(errorText(err))
				kit.Toast(st.m.ctx, "error", errorText(err))
				return
			}
			st.asking.Set(false)
			st.password.Set("")
			if reply.Token != "" && st.m.ctx != nil {
				st.m.ctx.AddToast(ui.Toast{ID: "about-reopen", Title: i18n.Peek("settings.about.reopen"), Timeout: -1})
			}
		})
	}()
}

func signInRows(app *state.App, m *model) {
	st := signInFor(m)
	st.auth.ensure()
	settingGroup(app, "settings.about.access", func() {
		ui.Show(func() bool { return st.auth.loaded.Get() == 1 }, func() {
			settingRow(app, "about.signIn", tr("settings.about.signIn"), func() string {
				return i18n.T("settings.about.signInHint_" + st.shown())
			}, func() {
				segmentedChoice(app, "about.signIn", func() []string { return st.auth.data.Get().Modes },
					labelOfT("settings.about.signIn_"), st.shown, st.pick)
			})
			ui.Show(func() bool { return st.shown() == "password" }, func() {
				rowDivider(app)
				passwordRow(app, st)
			}, func() {})
		}, func() {
			ui.Column().Style(s.Padding(10, 14)).Children(func() {
				loaderStatus(app, st.auth, "about-auth", "settings.about.loadFailed", st.auth.reset)
			})
		})
	})
}

func passwordRow(app *state.App, st *signInState) {
	settingRow(app, "about.password", func() string {
		if st.auth.data.Get().HasPassword {
			return i18n.T("settings.about.passwordChange")
		}
		return i18n.T("settings.about.passwordSet")
	}, func() string {
		return tf("settings.about.passwordHint", "min", strconv.Itoa(st.auth.data.Get().MinPassword))
	}, func() {
		input := ui.TextInput(st.password)
		input.Password(true)
		input.Placeholder(tr("settings.about.passwordField"))
		input.OnSubmit(st.savePassword)
		input.Label(tr("settings.about.passwordField")).Key("about-password").
			Style(s.Of(inputStyle(app), s.Width(180)))
		settingButton(app, "about-password-save", tr("settings.about.passwordSave"), false,
			func() bool { return st.busy.Get() || st.short(st.password.Get()) }, st.savePassword)
	})
	ui.Show(func() bool { return st.err.Get() != "" }, func() {
		ui.Text(st.err.Get).Style(
			s.FontSize(typeScale(app).Meta), s.Padding(0, 14, 10, 14), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Error }),
		)
	}, func() {})
}
