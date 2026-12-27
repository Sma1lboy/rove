package desktop

import (
	"context"
	"errors"
	"net/url"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

var computersUI = struct {
	open                       *ui.Signal[bool]
	forgetting, code           *ui.Signal[string]
	status, verify             *ui.Signal[string]
	statusError, busy, showing *ui.Signal[bool]
	pairing                    *ui.Signal[*shownPairing]
	showError                  *ui.Signal[string]
	cancel                     context.CancelFunc
}{
	open: ui.NewSignal(false), forgetting: ui.NewSignal(""), code: ui.NewSignal(""),
	status: ui.NewSignal(""), verify: ui.NewSignal(""),
	statusError: ui.NewSignal(false), busy: ui.NewSignal(false), showing: ui.NewSignal(false),
	pairing: ui.NewSignal[*shownPairing](nil), showError: ui.NewSignal(""),
}

type shownPairing struct {
	Code   string `json:"code"`
	Server string `json:"server"`
	Link   string `json:"link"`
	qr     *ui.Bitmap
}

func OpenComputers() {
	u := &computersUI
	u.forgetting.Set("")
	u.code.Set("")
	u.pairing.Set(nil)
	u.showError.Set("")
	setStatus("", false)
	refreshComputers()
	u.open.Set(true)
}

func setStatus(text string, failed bool) {
	computersUI.status.Set(text)
	computersUI.statusError.Set(failed)
	computersUI.verify.Set("")
}

func stopPairing() {
	if computersUI.cancel != nil {
		computersUI.cancel()
		computersUI.cancel = nil
	}
	computersUI.busy.Set(false)
}

func computerLabel(c Computer) string {
	if c.Name != "" {
		return c.Name
	}
	if u, err := url.Parse(c.Server); err == nil && u.Host != "" {
		return u.Host
	}
	return c.Server
}

func relayLink(c Computer) string {
	q := url.Values{}
	q.Set("code", c.Code)
	q.Set("relay", c.Server)
	q.Set("token", c.Token)
	return strings.TrimRight(c.Server, "/") + "/#" + q.Encode()
}

func computersDialog(app *state.App) {
	u := &computersUI
	ui.Watch(u.open.Get, func(open, _ bool) {
		if !open {
			stopPairing()
		}
	})
	kit.Dialog(u.open, func(panel ui.Element) {
		title := func() string { return i18n.T("desktop.computers") }
		panel.Key("computers-dialog").Label(title).Style(kit.Panel(app, 420))
		kit.Title(app, title)
		ui.Dynamic(func() { computerRows(app) })
		ui.Dynamic(func() {
			conn := app.Conn.Get()
			if conn.Hello != nil && conn.Hello.Relay != "" {
				pairForm(app, conn.Hello.Relay)
			}
		})
		showCode(app)
	})
}

func smallText(app *state.App, text func() string, color func(theme.Palette) s.Color) ui.Element {
	sz := kit.Type(app)
	return ui.Text(text).Style(
		s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
		s.TextColor(func() s.Color { return color(app.Palette.Get()) }),
	)
}

func muted(p theme.Palette) s.Color    { return p.Muted }
func errorInk(p theme.Palette) s.Color { return p.Error }

func computerRows(app *state.App) {
	list := SavedComputers()
	if len(list) == 0 {
		return
	}
	sz := kit.Type(app)
	forgetting := computersUI.forgetting.Get()
	ui.Column().Style(s.Width(s.Fill)).Children(func() {
		for _, c := range list {
			name, key := computerLabel(c), c.Server+" "+c.Code
			ui.Row().Style(s.Width(s.Fill), s.MinHeight(36), s.Gap(12), s.Align(s.Center)).Children(func() {
				ui.Text(name).Style(
					s.Grow(1), s.MinWidth(0), s.SingleLine(true), s.Font(theme.MonoFont), s.FontSize(sz.Meta),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				kit.Link(app, "computer-open:"+key, func() string { return i18n.T("desktop.computersOpen") }, func() {
					go func() { _ = OpenComputer(relayLink(c)) }()
				})
				kit.MoreMenu(app, "computer-more:"+key,
					func() string { return strings.ReplaceAll(i18n.T("desktop.computersMore"), "{name}", name) },
					func() []kit.MenuAction {
						return []kit.MenuAction{{Label: i18n.Peek("desktop.computersForget"), Danger: true, Run: func() { computersUI.forgetting.Set(key) }}}
					})
			})
			if forgetting == key {
				ui.Column().Style(s.Width(s.Fill), s.Gap(8), s.Padding(0, 0, 8, 0)).Children(func() {
					ui.Text(func() string { return strings.ReplaceAll(i18n.T("desktop.computersForgetTitle"), "{name}", name) }).Style(
						s.FontSize(sz.Body), s.FontWeight(s.Medium), s.Wrap(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					)
					smallText(app, func() string { return i18n.T("desktop.computersForgetBody") }, muted)
					kit.Actions(func() {
						kit.Button(app, kit.ButtonProps{Key: "computer-forget-cancel", Label: func() string { return i18n.T("desktop.cancel") },
							OnClick: func() { computersUI.forgetting.Set("") }})
						kit.Button(app, kit.ButtonProps{Key: "computer-forget-confirm", Tone: kit.Danger,
							Label:   func() string { return i18n.T("desktop.computersForget") },
							OnClick: func() { forgetComputer(app, c) }})
					})
				})
			}
		}
	})
}

func forgetComputer(app *state.App, c Computer) {
	computersUI.forgetting.Set("")
	kit.Go(app, 15*time.Second, "computers.forget", map[string]any{"server": c.Server, "code": c.Code}, func(out computersReply, err error) {
		if err != nil {
			setStatus(kit.ErrorText(err), true)
			return
		}
		computersList.Set(&out.Computers)
	})
}

func pairForm(app *state.App, relay string) {
	u := &computersUI
	sz := kit.Type(app)
	submit := func() { pair(app, relay) }
	ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
		smallText(app, func() string { return i18n.T("desktop.pairAnother") }, muted)
		ui.Dynamic(func() {
			if verify := u.verify.Get(); verify != "" {
				ui.Row().Style(s.Gap(8)).Label(func() string { return i18n.T("desktop.pairMatch") + ": " + verify }).Children(func() {
					for i, digit := range verify {
						cell := ui.Box().Style(
							s.Width(36), s.Height(44), s.Radius(8), s.Align(s.Center), s.Justify(s.Center),
							s.Background(func() s.Color { return app.Palette.Get().Inset }),
						)
						if i == 3 {
							cell.Style(s.MarginLeft(8))
						}
						cell.Children(func() {
							ui.Text(string(digit)).Style(
								s.Font(theme.MonoFont), s.FontSize(sz.Display), s.FontWeight(s.Medium),
								s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
							)
						})
					}
				})
				return
			}
			ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
				input := ui.TextInput(u.code)
				input.Key("pair-code")
				input.Placeholder(func() string { return "XXXX-XXXX" })
				input.Label(func() string { return i18n.T("desktop.pairCode") })
				input.OnSubmit(submit)
				input.Style(s.Of(kit.Input(app), s.Grow(1), s.MinWidth(0), s.Font(theme.MonoFont)))
				kit.Button(app, kit.ButtonProps{Key: "pair-submit", Tone: kit.Primary, Height: 32,
					Label:    func() string { return i18n.T("desktop.pairSubmit") },
					Disabled: func() bool { return u.busy.Get() || strings.TrimSpace(u.code.Get()) == "" },
					OnClick:  submit})
			})
		})
		ui.Dynamic(func() {
			text, failed := u.status.Get(), u.statusError.Get()
			if text == "" {
				return
			}
			color := muted
			if failed {
				color = errorInk
			}
			smallText(app, func() string { return text }, color)
		})
	})
}

func pair(app *state.App, relay string) {
	u := &computersUI
	if u.busy.Peek() || strings.TrimSpace(u.code.Peek()) == "" {
		return
	}
	code, ok := normalizePairCode(u.code.Peek())
	if !ok {
		setStatus(i18n.Peek("desktop.pairInvalid"), true)
		return
	}
	stopPairing()
	ctx, cancel := context.WithCancel(context.Background())
	u.cancel = cancel
	u.busy.Set(true)
	setStatus(i18n.Peek("desktop.pairFinding"), false)
	post := func(fn func()) {
		app.Post(func() {
			if ctx.Err() == nil {
				fn()
			}
		})
	}
	go func() {
		computer, err := claimPairCode(ctx, relay, code, func(name, verify string) {
			post(func() {
				setStatus(strings.ReplaceAll(i18n.Peek("desktop.pairWaiting"), "{computer}", name), false)
				u.verify.Set(verify)
			})
		})
		post(func() {
			stopPairing()
			switch {
			case errors.Is(err, errPairDenied):
				setStatus(i18n.Peek("desktop.pairDenied"), true)
			case err != nil:
				setStatus(i18n.Peek("desktop.pairNoAnswer"), true)
			default:
				setStatus("", false)
				u.code.Set("")
				rememberComputer(app, computer)
			}
		})
	}()
}

func rememberComputer(app *state.App, c Computer) {
	kit.Go(app, 15*time.Second, "computers.remember", c, func(out computersReply, err error) {
		if err != nil {
			list := append(append([]Computer(nil), *computersList.Peek()...), c)
			computersList.Set(&list)
			return
		}
		computersList.Set(&out.Computers)
	})
}

func showCode(app *state.App) {
	u := &computersUI
	ui.Column().Style(s.Width(s.Fill), s.Gap(10)).Children(func() {
		ui.Box().Style(s.Width(s.Fill), s.Height(1), s.Background(func() s.Color { return app.Palette.Get().Line }))
		ui.Dynamic(func() {
			shown := u.pairing.Get()
			ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Align(s.Center), s.Justify(s.SpaceBetween)).Children(func() {
				smallText(app, func() string { return i18n.T("desktop.pairShow") }, muted)
				if shown == nil {
					kit.Button(app, kit.ButtonProps{Key: "pair-show",
						Label:    func() string { return i18n.T("connectors.phoneShow") },
						Disabled: u.showing.Get,
						OnClick:  func() { showPairing(app) }})
				}
			})
			if shown == nil {
				return
			}
			ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Gap(16), s.Align(s.Start)).Children(func() {
				if shown.qr != nil {
					ui.Box().Style(s.Width(128), s.Height(128), s.Padding(8), s.Radius(8), s.NoShrink(true), s.Background(s.RGBA(255, 255, 255, 1))).
						Label(func() string { return i18n.T("connectors.phoneQrAlt") }).Children(func() {
						ui.Image(shown.qr).Style(s.Width(112), s.Height(112))
					})
				}
				if shown.Code != "" {
					ui.Column().Style(s.Grow(1), s.MinWidth(180), s.Gap(2)).Children(func() {
						host := ""
						if server, err := url.Parse(shown.Server); err == nil {
							host = server.Host
						}
						smallText(app, func() string { return strings.ReplaceAll(i18n.T("connectors.phoneCode"), "{host}", host) }, muted)
						code := shown.Code
						if len(code) == pairCodeLength {
							code = code[:4] + "-" + code[4:]
						}
						sz := kit.Type(app)
						ui.Text(code).Style(
							s.Font(theme.MonoFont), s.FontSize(sz.Display), s.FontWeight(s.Semibold),
							s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
						)
					})
				}
			})
		})
		ui.Dynamic(func() {
			if text := u.showError.Get(); text != "" {
				smallText(app, func() string { return text }, errorInk)
			}
		})
	})
}

func showPairing(app *state.App) {
	u := &computersUI
	u.showing.Set(true)
	u.showError.Set("")
	kit.Go(app, 30*time.Second, "phone.pair", map[string]any{}, func(out shownPairing, err error) {
		u.showing.Set(false)
		if err != nil {
			u.showError.Set(strings.ReplaceAll(i18n.Peek("connectors.phoneFailed"), "{error}", kit.ErrorText(err)))
			return
		}
		out.qr = kit.QR(out.Link)
		u.pairing.Set(&out)
	})
}
