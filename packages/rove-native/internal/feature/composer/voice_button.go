package composer

import (
	"math"
	"rove-native/internal/dictation"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

const voiceHold = 300 * time.Millisecond

// voicePress is one press of the mic button or the dictation key.
type voicePress struct {
	timer *time.Timer
	held  bool
}

func (p *voicePress) stop() {
	if p != nil && p.timer != nil {
		p.timer.Stop()
	}
}

// holdAfter runs begin once the press lasted voiceHold, unless it ended first.
func (sc *composerState) holdAfter(slot **voicePress, p *voicePress, begin func()) {
	p.timer = time.AfterFunc(voiceHold, func() {
		sc.dispatch(func() {
			if *slot == p {
				p.held = true
				begin()
			}
		})
	})
}

func voiceButton(app *state.App, h feature.ComposerHandle) {
	sc := stateOf(app)
	sc.bind(h)
	voiceButtonFor(app, sc, h)
}

func voiceButtonFor(app *state.App, sc *composerState, h feature.ComposerHandle) {
	device := dictation.Signal(app)
	ui.Watch(app.Page.Get, func(page, prev string) {
		if prev == "settings" && page != "settings" {
			sc.fetchVoiceStatus()
		}
	})
	ui.Show(func() bool { return sc.voiceSig.Get().Available && device.Get().Mode != "off" }, func() {
		recording := func() bool { return sc.voiceSig.Get().Phase == "recording" }
		transcribing := func() bool { return sc.voiceSig.Get().Phase == "transcribing" }
		accent := func() s.Color {
			p := app.Palette.Get()
			return p.Accent.Mix(p.Ink, 0.15)
		}
		label := func() string {
			v := sc.voiceSig.Get()
			switch v.Phase {
			case "recording":
				key := "composer.voiceStop"
				if v.Held {
					key = "composer.voiceRelease"
				}
				return strings.ReplaceAll(i18n.T(key), "{time}", voiceClock(v.Seconds))
			case "transcribing":
				return i18n.T("composer.voiceWorking")
			}
			return i18n.T("composer.voiceSay")
		}
		// One element through every phase: a hold must see its own release.
		var held bool
		ui.Button("").Key("composer-voice").Label(label).
			Tooltip(func() string { return i18n.T("composer.voiceHint") }).
			KeepFocus().
			Disabled(func() bool { return transcribing() || h.Sending() }).
			OnPress(func(down bool) {
				if down {
					sc.press.stop()
					sc.press, held = nil, false
					if sc.voiceSig.Peek().Phase == "" && !h.Sending() {
						p := &voicePress{}
						sc.press = p
						sc.holdAfter(&sc.press, p, func() {
							held = true
							sc.startVoice(h, voiceInfo{Held: true})
						})
					}
					return
				}
				p := sc.press
				sc.press = nil
				p.stop()
				if p != nil && p.held {
					sc.stopVoice(h)
				}
			}).
			OnClick(func() {
				if !held && !h.Sending() {
					sc.toggleVoice(h)
				}
				held = false
			}).
			Style(iconToolStyle(app), s.Disabled(s.Opacity(0.5)), s.Dynamic(func() s.Attr {
				if !recording() {
					return s.Attr{}
				}
				return s.Of(s.Width(s.Auto), s.Padding(0, 12), s.Gap(6), s.Align(s.Center),
					s.Background(app.Palette.Get().Accent.Alpha(0.12)))
			})).
			Children(func() {
				ui.Show(recording, func() {
					loop := ui.Loop(1200*time.Millisecond, ui.Linear)
					ui.Box().Style(
						s.Width(6), s.Height(6), s.Radius(999), s.Shrink(0), s.Background(accent),
						s.Opacity(func() float32 {
							t := float64(loop.Get())
							return float32(0.35 + 0.65*(1-math.Cos(2*math.Pi*t))/2)
						}),
					)
					ui.Text(func() string { return voiceClock(sc.voiceSig.Get().Seconds) }).Style(
						s.Font(theme.MonoFont), s.FontSize(kit.Type(app).Mono), s.FontWeight(s.Medium), s.TextColor(accent),
					)
				}, func() {
					ui.Show(transcribing, func() {
						ui.Text("…").Style(
							s.Font(theme.MonoFont), s.FontSize(kit.Type(app).Mono),
							s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						)
					}, func() {
						ui.Icon(micSVG).Style(
							s.Width(16), s.Height(16),
							s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						)
					})
				})
			})
	}, func() {})
}
