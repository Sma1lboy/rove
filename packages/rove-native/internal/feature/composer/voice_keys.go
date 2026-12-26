package composer

import (
	"math"
	"runtime"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
)

const voiceDoubleTap = 400 * time.Millisecond

// voiceKeyCode is the dictation key: right ⌘ on a Mac, right Alt elsewhere.
var voiceKeyCode = func() ui.KeyCode {
	if runtime.GOOS == "darwin" {
		return ui.CodeSuperRight
	}
	return ui.CodeAltRight
}()

func voiceKeyName() string {
	if runtime.GOOS == "darwin" {
		return i18n.T("composer.voiceKeyMac")
	}
	return i18n.T("composer.voiceKeyOther")
}

// voiceKeys hears the dictation key while the focus is inside el: hold to
// talk, or tap twice for hands-free; Esc drops the take.
func voiceKeys(app *state.App, h feature.ComposerHandle, el ui.Element) {
	sc := stateOf(app)
	backOut := func() {
		sc.lastTap = time.Time{}
		p := sc.keyPress
		sc.keyPress = nil
		p.stop()
		if p != nil && p.held {
			sc.cancelVoice()
		}
	}
	el.OnKey(func(k ui.KeyEvent) bool {
		if k.Key == ui.KeyEscape && sc.voiceSig.Peek().Phase == "recording" {
			backOut()
			sc.cancelVoice()
			return true
		}
		if k.Code != voiceKeyCode {
			backOut() // it was the start of a shortcut, not of speech
			return false
		}
		if k.Repeat || sc.keyPress != nil || k.Mods&(ui.Shift|ui.Ctrl) != 0 {
			return false
		}
		p := &voicePress{}
		sc.keyPress = p
		if sc.voiceSig.Peek().Phase == "" {
			sc.holdAfter(&sc.keyPress, p, func() { sc.startVoice(h, voiceInfo{Keyed: true, Held: true}) })
		}
		return false
	})
	el.OnKeyUp(func(k ui.KeyEvent) bool {
		p := sc.keyPress
		if k.Code != voiceKeyCode || p == nil {
			return false
		}
		sc.keyPress = nil
		p.stop()
		switch phase := sc.voiceSig.Peek().Phase; {
		case p.held || phase == "recording":
			sc.lastTap = time.Time{}
			sc.stopVoice(h)
		case phase == "transcribing":
		case time.Since(sc.lastTap) > voiceDoubleTap:
			sc.lastTap = time.Now()
		default:
			sc.lastTap = time.Time{}
			sc.startVoice(h, voiceInfo{Keyed: true})
		}
		return false
	})
}

// voicePill shows a keyed take: the words heard so far, and the wave.
// ponytail: sits in the composer card, not floating over the window's bottom.
func voicePill(app *state.App, h feature.ComposerHandle) {
	sc := stateOf(app)
	muted := func() s.Color { return app.Palette.Get().Muted }
	ui.Show(func() bool { v := sc.voiceSig.Get(); return v.Keyed && v.Phase != "" }, func() {
		recording := func() bool { return sc.voiceSig.Get().Phase == "recording" }
		ui.Column().Key("composer-voice-pill").Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(6), s.Padding(8, 12, 0, 12)).Children(func() {
			heard := func() string { return strings.TrimSpace(sc.voiceSig.Get().Partial) }
			ui.Show(func() bool { return heard() != "" }, func() {
				ui.Text(heard).Style(s.FontSize(typeScale(app).Mono), s.Wrap(true), s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
			}, func() {})
			ui.Row().Style(s.Height(30), s.Padding(0, 4), s.Gap(8), s.Align(s.Center), s.Radius(999),
				s.BorderWidth(1), s.BorderColor(s.Palette.Border)).Children(func() {
				ui.Show(recording, func() {
					// Hands-free has buttons; a held key has only to be let go.
					free := func() bool { return !sc.voiceSig.Get().Held }
					button := func(key, icon string, label func() string, click func()) {
						ui.Button("").Key(key).Label(label).Tooltip(label).KeepFocus().OnClick(click).
							Style(s.Width(22), s.Height(22), s.Padding(0), s.Radius(999), s.BorderWidth(0), s.Background(s.Transparent), s.Hover(s.Background(s.Palette.SurfaceHover))).
							Children(func() { icons.Icon(icon).Style(s.Width(12), s.Height(12), s.TextColor(muted)) })
					}
					ui.Show(free, func() {
						button("composer-voice-drop", "close", func() string { return i18n.T("composer.voiceDrop") }, sc.cancelVoice)
					}, func() {})
					ui.Row().Style(s.Height(14), s.Gap(2), s.Align(s.Center), s.Padding(0, 6)).Children(func() {
						for i := range 10 {
							envelope := math.Sin(math.Pi * (float64(i) + 0.5) / 10)
							ui.Box().Style(s.Width(2), s.Radius(999), s.Background(func() s.Color { return app.Palette.Get().Accent }),
								s.Dynamic(func() s.Attr {
									v := sc.voiceSig.Get()
									loud := math.Min(1, float64(v.Level)*12)
									return s.Height(float32(14 * math.Max(0.16, loud*envelope)))
								}))
						}
					})
					ui.Show(free, func() {
						button("composer-voice-done", "check", func() string {
							return strings.ReplaceAll(i18n.T("composer.voiceDone"), "{key}", voiceKeyName())
						}, func() { sc.stopVoice(h) })
					}, func() {})
				}, func() {
					ui.Text(func() string { return i18n.T("composer.voiceWorking") }).Style(s.Padding(0, 8), s.FontSize(typeScale(app).Mono), s.TextColor(muted))
				})
			})
		})
	}, func() {})
}
