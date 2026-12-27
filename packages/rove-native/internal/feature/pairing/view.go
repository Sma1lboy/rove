// Package pairing asks before another device may connect to this computer,
// rove-web's relay/pairing-prompt.
package pairing

import (
	"encoding/json"
	"strconv"
	"strings"
	"time"
	"unicode"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/agentua"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

const (
	pollEvery       = 3 * time.Second
	pushedPollEvery = time.Minute
)

func Register(r *feature.Registry) {
	var m *model
	r.AddOverlay(func(app *state.App, _ *feature.Registry) {
		if m == nil || m.app != app {
			m = newModel(app)
		}
		mount(app, m)
	})
}

func mount(app *state.App, m *model) {
	m.ctx = ui.Current()
	ui.OnCleanup(app.Client.On("pairing", func(json.RawMessage) { app.Post(m.load) }))
	ui.WatchFunc(func() bool { return app.Conn.Get().Status == state.Open }, func(_, _ bool) {
		m.load()
	}, func(a, b bool) bool { return a == b })
	m.load()
	ui.DynamicOn(func() bool { return m.pushed.Get() }, func(pushed bool) {
		every := pollEvery
		if pushed {
			every = pushedPollEvery
		}
		kit.EveryVisible(ui.Current(), every, m.load)
	})

	open := ui.NewSignal(false)
	// Only Escape and an answer put the prompt away: a press outside the panel
	// closes the dialog, and this opens it again.
	ui.Effect(func() {
		if want := len(m.waiting()) > 0; open.Get() != want {
			open.Set(want)
		}
	})
	kit.Dialog(open, func(panel ui.Element) {
		panel.Role(ui.RoleAlertDialog).Style(kit.Panel(app, 440))
		ui.Dynamic(func() {
			if waiting := m.waiting(); len(waiting) > 0 {
				prompt(app, m, waiting[0], len(waiting)-1)
			}
		})
	})
}

// plain keeps what the other device chose on one line, as HTML does, and drops
// the characters that reorder or hide text.
func plain(text string) string {
	return strings.Join(strings.Fields(strings.Map(func(r rune) rune {
		if unicode.Is(unicode.Cf, r) {
			return -1
		}
		return r
	}, text)), " ")
}

func askedAt(raw string) string {
	t, err := time.Parse(time.RFC3339, raw)
	if err != nil {
		return raw
	}
	return t.Local().Format("15:04")
}

func prompt(app *state.App, m *model, r request, more int) {
	sz := kit.Type(app)
	agentDevice, agentApp, system := agentua.Describe(r.UserAgent)
	label, _, _ := strings.Cut(agentua.PhoneLabel(r.UserAgent), " · ")
	if label == "" {
		label = agentDevice
	}
	device := plain(r.Name)
	var from []string
	if device == "" {
		device = label
	} else {
		from = append(from, label)
	}
	from = append(from, agentApp)
	if strings.ContainsAny(system, "0123456789") {
		from = append(from, system)
	}
	computer := ""
	if hello := app.Conn.Peek().Hello; hello != nil {
		computer = hello.Name
		if computer == "" {
			computer = hello.Host
		}
	}
	title := fill(i18n.T("pairing.title"), "device", device)
	text := func(value string, color func() s.Color) ui.Element {
		return ui.Text(value).Style(s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.Wrap(true), s.TextColor(color))
	}
	ink := func() s.Color { return app.Palette.Get().Ink }
	muted := func() s.Color { return app.Palette.Get().Muted }
	subtle := func() s.Color { return app.Palette.Get().Subtle }

	// The panel, not a button, takes the focus, anew for each request: no key
	// already on its way can allow a device.
	ui.Column().Key("pairing:"+r.ID).Label(title).Focusable().AutoFocus().Style(s.Width(s.Fill), s.Gap(14)).
		OnKey(func(ev ui.KeyEvent) bool {
			if ev.Key != ui.KeyEscape || ev.Mods != 0 {
				return false
			}
			m.dismiss(r.ID)
			return true
		}).
		Children(func() {
			kit.Title(app, func() string { return title })
			text(fill(i18n.T("pairing.lead"), "computer", computer), muted).Style(s.FontSize(sz.Body))
			ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.GapX(16), s.GapY(8), s.Align(s.Center)).Children(func() {
				digits(app, r.Verify)
				text(i18n.T("pairing.match"), subtle)
			})
			kit.Facts(func() {
				kit.Fact(app, i18n.T("pairing.device"), func() { text(plain(strings.Join(from, " · ")), ink) })
				kit.Fact(app, i18n.T("pairing.network"), func() {
					switch {
					case r.Place != "":
						text(plain(r.Place), ink)
					case r.IP == "":
						text(i18n.T("pairing.relay"), ink)
					}
					if r.IP != "" {
						text(plain(r.IP), subtle).Style(s.Font(theme.MonoFont)).Selectable()
					}
				})
				kit.Fact(app, i18n.T("pairing.requested"), func() { text(askedAt(r.RequestedAt), ink) })
			}).Style(s.Padding(0))
			if more > 0 {
				text(fill(i18n.T("pairing.more"), "count", strconv.Itoa(more)), subtle)
			}
			kit.Actions(func() {
				answer(app, m, r.ID, "pairing-deny:", "pairing.deny", kit.Neutral, false)
				answer(app, m, r.ID, "pairing-allow:", "pairing.allow", kit.Primary, true)
			})
		})
}

// answer is one of the two buttons. The second click of a double click is
// ignored: it would answer the next request, unread.
func answer(app *state.App, m *model, id, key, labelKey string, tone kit.Tone, allow bool) {
	again := false
	kit.Button(app, kit.ButtonProps{Key: key + id, Label: func() string { return i18n.T(labelKey) }, Tone: tone, Height: 32, OnClick: func() {
		if !again {
			m.decide(id, allow)
		}
		again = false
	}}).OnPointer(func(ev ui.PointerEvent) {
		if ev.Kind == ui.PointerPress {
			again = ev.Clicks > 1
		}
	})
}

func digits(app *state.App, verify string) {
	sz := kit.Type(app)
	ui.Row().Style(s.Gap(8), s.NoShrink(true)).Role(ui.RoleImage).Label(i18n.T("pairing.match") + ": " + verify).Children(func() {
		for i, digit := range verify {
			box := ui.Box().Style(
				s.Width(36), s.Height(44), s.Radius(8), s.Align(s.Center), s.Justify(s.Center),
				s.Background(func() s.Color { return app.Palette.Get().Inset }),
			)
			if i == 3 {
				box.Style(s.Margin(0, 0, 0, 8))
			}
			box.Children(func() {
				ui.Text(string(digit)).Style(
					s.Font(theme.MonoFont), s.FontSize(sz.Display), s.FontWeight(s.Medium),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
			})
		}
	})
}
