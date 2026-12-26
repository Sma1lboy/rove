package connectors

import (
	"image"
	"image/color"
	"net/url"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/skip2/go-qrcode"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func makeQR(link string) *ui.Bitmap {
	if strings.TrimSpace(link) == "" {
		return nil
	}
	qr, err := qrcode.New(link, qrcode.Medium)
	if err != nil {
		return nil
	}
	qr.DisableBorder = false
	bitmap := qr.Bitmap()
	if len(bitmap) == 0 {
		return nil
	}
	scale := 6
	pad := 4 * scale
	size := len(bitmap)*scale + pad*2
	img := image.NewRGBA(image.Rect(0, 0, size, size))
	white := color.RGBA{R: 255, G: 255, B: 255, A: 255}
	black := color.RGBA{R: 0, G: 0, B: 0, A: 255}
	for y := 0; y < size; y++ {
		for x := 0; x < size; x++ {
			img.SetRGBA(x, y, white)
		}
	}
	for y, row := range bitmap {
		for x, dark := range row {
			if !dark {
				continue
			}
			for dy := 0; dy < scale; dy++ {
				for dx := 0; dx < scale; dx++ {
					img.SetRGBA(pad+x*scale+dx, pad+y*scale+dy, black)
				}
			}
		}
	}
	return ui.NewBitmap(img)
}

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
	ua := strings.ToLower(phone.UserAgent)
	switch {
	case strings.Contains(ua, "ipad"):
		return "iPad"
	case strings.Contains(ua, "iphone"):
		return "iPhone"
	case strings.Contains(ua, "android"):
		return "Android"
	case strings.Contains(ua, "macintosh") || strings.Contains(ua, "mac os"):
		return "Mac"
	case strings.Contains(ua, "windows"):
		return "Windows PC"
	case strings.Contains(ua, "linux"):
		return "Linux"
	}
	if phone.Device != "" {
		return phone.Device
	}
	return i18n.T("connectors.phoneUnknown")
}

func shortWhen(raw string) string {
	if raw == "" {
		return ""
	}
	t, err := time.Parse(time.RFC3339, raw)
	if err != nil {
		return raw
	}
	now := time.Now()
	if t.Year() == now.Year() && t.YearDay() == now.YearDay() {
		return t.Local().Format("15:04")
	}
	return t.Local().Format("01-02 15:04")
}

func phoneRow(app *state.App, m *model, v phoneView, phone pairedPhone) {
	sz := typeScale(app)
	seen := i18n.T("connectors.phoneConnected")
	seenTone := "success"
	if !phone.Connected {
		seen = fill("connectors.phoneLastSeen", "time", shortWhen(phone.LastSeenAt))
		seenTone = "muted"
	}
	pairedDate := phone.PairedAt
	if len(pairedDate) >= 10 {
		pairedDate = pairedDate[:10]
	}
	ui.Column().Style(
		s.Width(s.Fill), s.Padding(10, 0), s.Gap(6),
	).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(10), s.Align(s.Center)).Children(func() {
			ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
				ui.Text(phoneDeviceName(phone)).Style(
					s.FontSize(sz.Body), s.FontWeight(s.Medium), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				ui.Row().Style(s.Wrap(true), s.Gap(6), s.Align(s.Center)).Children(func() {
					statePill(app, seen, seenTone)
					noteText(app, fill("connectors.phonePairedOn", "date", pairedDate))
					subtleText(app, phone.Device)
				})
			})
			disabled := func() bool { return v.Busy }
			linkButton(app, "phone-forget:"+phone.Device,
				func() string { return i18n.T("connectors.phoneForget") }, disabled,
				func() {
					m.updatePhones(func(p *phoneView) { p.ConfirmDevice = phone.Device; p.Error = "" })
				})
		})
		if v.ConfirmDevice == phone.Device {
			confirmBlock(app, "phone-forget-confirm:"+phone.Device,
				i18n.T("connectors.phoneForgetBody"), i18n.T("connectors.phoneForget"), v.Busy,
				func() { m.phoneForget(phone.Device) },
				func() { m.updatePhones(func(p *phoneView) { p.ConfirmDevice = "" }) })
		}
	})
}

func phoneCard(app *state.App, m *model, flash bool) ui.Element {
	v := m.Phones.Peek()
	sz := typeScale(app)
	return card(app, flash, func() {
		cardHead(app, "device-mobile", i18n.T("connectors.phone"), i18n.T("connectors.phoneNote"))
		if v.Err != "" {
			ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
				errorLine(app, v.Err)
				secondaryButton(app, "phone-retry", func() string { return i18n.T("connectors.retry") }, nil, m.loadPhones)
			})
		}
		if !v.Loaded && v.Err == "" {
			noteText(app, i18n.T("connectors.loading"))
		}
		ui.Row().Style(s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
			disabled := func() bool { return v.Busy }
			if v.Open {
				secondaryButton(app, "phone-hide", func() string { return i18n.T("connectors.phoneHide") }, disabled, m.phoneHidePair)
			} else {
				primaryButton(app, "phone-show", func() string { return i18n.T("connectors.phoneShow") }, disabled, m.phoneShowPair)
			}
			noteText(app, i18n.T("connectors.phoneApprove"))
		})
		if v.Open {
			ui.Column().Style(
				s.Width(s.Fill), s.Padding(14), s.Gap(12), s.Radius(10),
				s.Background(func() s.Color { return app.Palette.Get().Inset }),
				s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			).Children(func() {
				if v.Pairing == nil {
					ui.Row().Style(s.Width(s.Fill), s.MinHeight(120), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
						noteText(app, i18n.T("connectors.phoneMaking"))
					})
					return
				}
				pairing := v.Pairing
				ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Gap(16), s.Align(s.Start)).Children(func() {
					if v.QR != nil {
						ui.Box().Style(
							s.Width(212), s.Height(212), s.Padding(6), s.Radius(12), s.NoShrink(true),
							s.Background(s.RGBA(255, 255, 255, 1)),
						).Key("phone-qr").Label(func() string { return i18n.T("connectors.phoneQrAlt") }).Children(func() {
							ui.Image(v.QR).Style(s.Width(200), s.Height(200))
						})
					}
					ui.Column().Style(s.Grow(1), s.MinWidth(220), s.Gap(8)).Children(func() {
						code := formatPairCode(pairing.Code)
						if code != "" {
							noteText(app, fill("connectors.phoneCode", "host", hostOf(pairing.Server)))
							ui.Row().Style(s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
								ui.Box().Style(
									s.Padding(5, 10), s.Radius(8),
									s.Background(func() s.Color { return app.Palette.Get().Surface }),
									s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
								).Children(func() {
									ui.Text(code).Style(
										s.Font(theme.MonoFont), s.FontSize(sz.Display), s.FontWeight(s.Semibold),
										s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
									)
								})
								secondaryButton(app, "phone-copy-code",
									func() string { return i18n.T("connectors.phoneCopyCode") }, nil,
									func() { m.copyText(code) })
							})
						}
						secondaryButton(app, "phone-copy-link",
							func() string { return i18n.T("connectors.phoneCopy") }, nil,
							func() { m.copyText(pairing.Link) })
						noteText(app, i18n.T("connectors.phoneSecret"))
						noteText(app, fill("connectors.phoneDevice", "device", pairing.Device))
					})
				})
			})
		}
		if v.Error != "" {
			errorLine(app, v.Error)
		}
		if v.Loaded && v.Err == "" && len(v.Phones) == 0 {
			noteText(app, i18n.T("connectors.phoneEmpty"))
		}
		if len(v.Phones) > 0 {
			ui.Column().Style(
				s.Width(s.Fill), s.Radius(10), s.Overflow(s.Clip),
				s.Background(func() s.Color { return app.Palette.Get().Surface }),
				s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			).Children(func() {
				for i, phone := range v.Phones {
					if i > 0 {
						divider(app)
					}
					phoneRow(app, m, v, phone)
				}
			})
		}
	})
}
