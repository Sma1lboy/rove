package connectors

import (
	"image"
	"image/color"
	"net/url"
	"regexp"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/skip2/go-qrcode"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func makeQR(link string) *ui.Bitmap {
	if strings.TrimSpace(link) == "" {
		return nil
	}
	qr, err := qrcode.New(link, qrcode.Low)
	if err != nil {
		return nil
	}
	qr.DisableBorder = true
	bitmap := qr.Bitmap()
	if len(bitmap) == 0 {
		return nil
	}
	scale := 6
	pad := scale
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

var iphoneModels = map[string]string{
	"iPhone14,4": "iPhone 13 mini",
	"iPhone14,5": "iPhone 13",
	"iPhone14,2": "iPhone 13 Pro",
	"iPhone14,3": "iPhone 13 Pro Max",
	"iPhone14,6": "iPhone SE",
	"iPhone14,7": "iPhone 14",
	"iPhone14,8": "iPhone 14 Plus",
	"iPhone15,2": "iPhone 14 Pro",
	"iPhone15,3": "iPhone 14 Pro Max",
	"iPhone15,4": "iPhone 15",
	"iPhone15,5": "iPhone 15 Plus",
	"iPhone16,1": "iPhone 15 Pro",
	"iPhone16,2": "iPhone 15 Pro Max",
	"iPhone17,3": "iPhone 16",
	"iPhone17,4": "iPhone 16 Plus",
	"iPhone17,1": "iPhone 16 Pro",
	"iPhone17,2": "iPhone 16 Pro Max",
	"iPhone17,5": "iPhone 16e",
	"iPhone18,3": "iPhone 17",
	"iPhone18,1": "iPhone 17 Pro",
	"iPhone18,2": "iPhone 17 Pro Max",
	"iPhone18,4": "iPhone Air",
}

var (
	roveAppRe = regexp.MustCompile(`\bRoveApp/(\S+) \(([\w,]+); ([0-9a-f]{8,})(?:; ([\d.]+))?\)`)
	iosRe     = regexp.MustCompile(`\b(iPhone|iPad)\b.*? OS (\d+)_(\d+)`)
	androidRe = regexp.MustCompile(`Android (\d+(?:\.\d+)?)`)
	macRe     = regexp.MustCompile(`Mac OS X ([\d_.]+)`)
	windowsRe = regexp.MustCompile(`Windows NT ([\d.]+)`)
	linuxRe   = regexp.MustCompile(`(Linux)`)
	iosOsRe   = regexp.MustCompile(`(?:iPhone|CPU) OS ([\d_]+)`)
)

type roveAppAgent struct {
	Build    string
	Model    string
	DeviceID string
	OS       string
}

func roveAppOf(userAgent string) *roveAppAgent {
	m := roveAppRe.FindStringSubmatch(userAgent)
	if m == nil {
		return nil
	}
	return &roveAppAgent{Build: m[1], Model: m[2], DeviceID: m[3], OS: m[4]}
}

func phoneLabel(userAgent string) string {
	if userAgent == "" {
		return ""
	}
	app := roveAppOf(userAgent)
	if m := iosRe.FindStringSubmatch(userAgent); m != nil {
		model := m[1]
		if app != nil && app.Model != "" {
			model = app.Model
			if named, ok := iphoneModels[app.Model]; ok {
				model = named
			}
		}
		osName := "iOS"
		if m[1] == "iPad" {
			osName = "iPadOS"
		}
		version := m[2] + "." + m[3]
		if app != nil && app.OS != "" {
			version = app.OS
		}
		label := model + " · " + osName + " " + version
		if app != nil {
			label += " · Rove app"
		}
		return label
	}
	if m := androidRe.FindStringSubmatch(userAgent); m != nil {
		return "Android " + m[1]
	}
	return ""
}

var browserRes = []struct {
	re   *regexp.Regexp
	name string
}{
	{regexp.MustCompile(`RoveDesktop/([\d.]+)`), "Rove Desktop"},
	{regexp.MustCompile(`Electron/([\d.]+)`), "Rove Desktop"},
	{regexp.MustCompile(`Edg/([\d.]+)`), "Edge"},
	{regexp.MustCompile(`Firefox/([\d.]+)`), "Firefox"},
	{regexp.MustCompile(`Chrome/([\d.]+)`), "Chrome"},
	{regexp.MustCompile(`Version/([\d.]+).*Safari`), "Safari"},
}

func describeAgentLabel(userAgent string) string {
	if app := roveAppOf(userAgent); app != nil {
		return app.Model + " · Rove " + app.Build
	}
	device := "Unknown device"
	switch {
	case iosOsRe.MatchString(userAgent):
		device = "iPhone"
		if strings.Contains(userAgent, "iPad") {
			device = "iPad"
		}
	case androidRe.MatchString(userAgent):
		device = "Android"
	case macRe.MatchString(userAgent):
		device = "Mac"
	case windowsRe.MatchString(userAgent):
		device = "Windows PC"
	case linuxRe.MatchString(userAgent):
		device = "Linux"
	}
	appName := "Unknown"
	for _, browser := range browserRes {
		if m := browser.re.FindStringSubmatch(userAgent); m != nil {
			appName = browser.name + " " + strings.Split(m[1], ".")[0]
			break
		}
	}
	return device + " · " + appName
}

func phoneDeviceName(phone pairedPhone) string {
	if label := phoneLabel(phone.UserAgent); label != "" {
		return label
	}
	if strings.TrimSpace(phone.UserAgent) == "" {
		return i18n.T("connectors.phoneUnknown")
	}
	return describeAgentLabel(phone.UserAgent)
}

func phoneDeviceID(phone pairedPhone) string {
	if app := roveAppOf(phone.UserAgent); app != nil && app.DeviceID != "" {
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
				icon, label := "copy", "connectors.phoneCopy"
				if v.LinkCopied {
					icon, label = "check", "connectors.copied"
				}
				kit.Button(app, kit.ButtonProps{Key: "phone-copy-link", Icon: icon, Label: func() string { return i18n.T(label) }, OnClick: func() { m.phoneCopyLink(pairing.Link) }})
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
