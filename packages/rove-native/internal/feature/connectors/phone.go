package connectors

import (
	"net/url"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/agentua"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func formatPairCode(code string) string {
	if len(code) > 4 {
		return code[:4] + "-" + code[4:]
	}
	return code
}

func hostOf(server string) string {
	if server == "" {
		return ""
	}
	u, err := url.Parse(server)
	if err != nil || u.Host == "" {
		return server
	}
	return u.Host
}

func phoneDeviceName(phone pairedPhone) string {
	if label := agentua.PhoneLabel(phone.UserAgent); label != "" {
		return label
	}
	if strings.TrimSpace(phone.UserAgent) == "" {
		return i18n.T("connectors.phoneUnknown")
	}
	device, appName, _ := agentua.Describe(phone.UserAgent)
	return device + " · " + appName
}

func phoneDeviceID(phone pairedPhone) string {
	if app := agentua.RoveAppOf(phone.UserAgent); app != nil && app.DeviceID != "" {
		return app.DeviceID
	}
	return phone.Device
}

// dayText is rove-web's day(): the year shows half a year or more away.
func dayText(t time.Time) string {
	far := time.Since(t).Abs() >= 180*24*time.Hour
	switch {
	case i18n.Current() == "en" && far:
		return t.Format("Jan 2, 2006")
	case i18n.Current() == "en":
		return t.Format("Jan 2")
	case far:
		return t.Format("2006年1月2日")
	}
	return t.Format("1月2日")
}

func localWhen(raw string, format func(time.Time) string) string {
	t, err := time.Parse(time.RFC3339, raw)
	if err != nil {
		return raw
	}
	return format(t.Local())
}

func shortWhen(raw string) string {
	return localWhen(raw, func(t time.Time) string {
		if i18n.Current() == "en" {
			return dayText(t) + ", " + t.Format("15:04")
		}
		return dayText(t) + " " + t.Format("15:04")
	})
}

func phoneRow(app *state.App, m *model, v phoneView, phone pairedPhone) {
	sz := kit.Type(app)
	seen := i18n.T("connectors.phoneConnected")
	if !phone.Connected {
		seen = fill("connectors.phoneLastSeen", "time", shortWhen(phone.LastSeenAt))
	}
	paired := fill("connectors.phonePairedOn", "date", localWhen(phone.PairedAt, dayText))
	confirming := v.ConfirmDevice == phone.Device
	ui.Column().Style(s.Width(s.Fill), s.Padding(8, 0), s.Gap(8)).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Align(s.Center)).Children(func() {
			ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
				ui.Text(phoneDeviceName(phone)).Style(
					s.FontSize(sz.Body), s.FontWeight(s.Medium), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				ui.RichText(func() {
					ui.Text(seen).Style(s.TextColor(func() s.Color {
						if phone.Connected {
							return app.Palette.Get().Success
						}
						return app.Palette.Get().Muted
					}))
					ui.Text(" · " + paired + " · ")
					ui.Text(phoneDeviceID(phone)).Style(s.Font(theme.MonoFont))
				}).Style(
					s.Width(s.Fill), s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			})
			if !confirming {
				kit.Link(app, "phone-forget:"+phone.Device,
					func() string { return i18n.T("connectors.phoneForget") },
					func() { m.updatePhones(func(p *phoneView) { p.ConfirmDevice = phone.Device }) },
					func(p theme.Palette) s.Color { return p.Error })
			}
		})
		if confirming {
			confirmBlock(app, "phone-forget-confirm:"+phone.Device,
				i18n.T("connectors.phoneForgetBody"), i18n.T("connectors.phoneForget"), v.Forgetting != "",
				func() { m.phoneForget(phone.Device) },
				func() { m.updatePhones(func(p *phoneView) { p.ConfirmDevice = "" }) })
		}
	})
}

func pairingView(app *state.App, m *model, v phoneView) {
	ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Gap(16), s.Padding(4, 0, 0, 0), s.Align(s.Start)).Children(func() {
		if v.Pairing == nil || v.QR == nil {
			ui.Column().Style(
				s.Width(192), s.Height(192), s.NoShrink(true), s.Radius(10), s.Align(s.Center), s.Justify(s.Center),
				s.Background(func() s.Color { return app.Palette.Get().Inset }),
			).Children(func() {
				kit.Note(app, i18n.T("connectors.phoneMaking"))
			})
		} else {
			ui.Box().Style(
				s.Width(192), s.Height(192), s.Padding(8), s.Radius(10), s.NoShrink(true),
				s.Background(s.RGBA(255, 255, 255, 1)),
			).Key("phone-qr").Label(func() string { return i18n.T("connectors.phoneQrAlt") }).Children(func() {
				ui.Image(v.QR).Style(s.Width(176), s.Height(176))
			})
		}
		pairing := v.Pairing
		if pairing == nil {
			return
		}
		ui.Column().Style(s.Grow(1), s.MinWidth(200), s.Gap(8), s.Align(s.Start)).Children(func() {
			code := formatPairCode(pairing.Code)
			if code != "" {
				kit.Note(app, fill("connectors.phoneCode", "host", hostOf(pairing.Server)))
			}
			ui.Row().Style(s.Wrap(true), s.Gap(12), s.Align(s.Center)).Children(func() {
				if code != "" {
					kit.CodeButton(app, "phone-copy-code", func() string { return i18n.T("connectors.phoneCopyCode") }, code, false, func() {
						if m.ctx != nil {
							m.ctx.WriteClipboard(code)
							kit.Toast(m.ctx, "", i18n.Peek("connectors.phoneCodeCopied"))
						}
					})
				}
				copyButton(m, "phone-copy-link", "copy", func() string { return i18n.T("connectors.phoneCopy") }, nil, func() { m.copyText("phone-copy-link", pairing.Link) })
			})
			kit.Note(app, i18n.T("connectors.phoneSecret"))
			kit.Note(app, fill("connectors.phoneDevice", "device", pairing.Device))
		})
	})
}

func phoneCard(app *state.App, m *model, flash bool, example func()) ui.Element {
	v := m.Phones.Peek()
	return card(app, flash, func() {
		cardHead(app, "device-mobile", i18n.T("connectors.phone"), i18n.T("connectors.phoneNote"))
		if !v.Open && len(v.Phones) == 0 {
			example()
		}
		ui.Row().Style(s.Wrap(true), s.Gap(12), s.Align(s.Center)).Children(func() {
			if v.Open {
				kit.Button(app, kit.ButtonProps{Key: "phone-hide", Label: func() string { return i18n.T("connectors.phoneHide") }, OnClick: m.phoneHidePair})
			} else {
				kit.Button(app, kit.ButtonProps{Key: "phone-show", Label: func() string { return i18n.T("connectors.phoneShow") }, Tone: kit.Primary, OnClick: m.phoneShowPair})
			}
			kit.Note(app, i18n.T("connectors.phoneApprove"))
		})
		if v.Open {
			pairingView(app, m, v)
		}
		if !v.Loaded {
			pendingBar(app, 200, 56)
			return
		}
		if v.Err != "" && len(v.Phones) == 0 {
			ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Gap(12), s.Align(s.Center)).Children(func() {
				kit.ErrorLine(app, fill("connectors.loadFailed", "error", v.Err))
				kit.Button(app, kit.ButtonProps{Key: "phone-retry", Label: func() string { return i18n.T("connectors.retry") }, OnClick: m.loadPhones})
			})
			return
		}
		if len(v.Phones) > 0 {
			ui.Column().Style(s.Width(s.Fill)).Children(func() {
				for _, phone := range v.Phones {
					divider(app)
					phoneRow(app, m, v, phone)
				}
			})
		}
	})
}
