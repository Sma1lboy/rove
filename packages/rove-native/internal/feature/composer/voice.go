package composer

import (
	"context"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"math"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo/plugins/audiocapture"
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/dictation"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

const (
	voiceMaxSeconds   = 60
	voiceSilenceLevel = 0.004
	voiceMinSeconds   = 0.3
)

type voiceInfo struct {
	Available bool
	Phase     string
	Seconds   int
}

func voiceInfoEqual(a, b voiceInfo) bool {
	return a == b
}

type voiceRecorder interface {
	Stop() (wav []byte, peak float32, seconds float64, err error)
	Close()
}

type nativeVoice struct {
	rec     *audiocapture.Recorder
	mu      sync.Mutex
	samples []float32
	peak    float32
	stopErr error
	err     error
	stopped sync.Once
}

func startNativeVoice(mic string) (voiceRecorder, error) {
	n := &nativeVoice{}
	options := audiocapture.Options{
		DeviceID: mic,
		Format:   audiocapture.PresetSpeech,
		HighPass: true,
		OnSamples: func(samples []float32, _ audiocapture.FrameInfo) {
			n.mu.Lock()
			n.samples = append(n.samples, samples...)
			for _, v := range samples {
				a := float32(math.Abs(float64(v)))
				if a > n.peak {
					n.peak = a
				}
			}
			n.mu.Unlock()
		},
		OnError: func(err error) {
			n.mu.Lock()
			if n.err == nil {
				n.err = err
			}
			n.mu.Unlock()
		},
	}
	rec, err := audiocapture.Open(options)
	if errors.Is(err, audiocapture.ErrDeviceNotFound) && mic != "" {
		options.DeviceID = ""
		rec, err = audiocapture.Open(options)
	}
	if err != nil {
		return nil, err
	}
	if err := rec.Start(); err != nil {
		rec.Close()
		return nil, err
	}
	n.rec = rec
	return n, nil
}

func (n *nativeVoice) Stop() ([]byte, float32, float64, error) {
	n.stopped.Do(func() {
		n.stopErr = n.rec.Stop()
		_ = n.rec.Close()
	})
	n.mu.Lock()
	samples := append([]float32(nil), n.samples...)
	peak := n.peak
	err := n.err
	n.mu.Unlock()
	if err == nil {
		err = n.stopErr
	}
	rate := audiocapture.PresetSpeech.SampleRate
	pcm := make([]byte, len(samples)*2)
	audiocapture.Float32ToPCM16(pcm, samples)
	return wavBytes(pcm, rate), peak, float64(len(samples)) / float64(rate), err
}

func (n *nativeVoice) Close() {
	n.stopped.Do(func() {
		_ = n.rec.Close()
	})
}

func wavBytes(pcm []byte, rate int) []byte {
	const header = 44
	b := make([]byte, header+len(pcm))
	copy(b[0:], "RIFF")
	binary.LittleEndian.PutUint32(b[4:], uint32(36+len(pcm)))
	copy(b[8:], "WAVE")
	copy(b[12:], "fmt ")
	binary.LittleEndian.PutUint32(b[16:], 16)
	binary.LittleEndian.PutUint16(b[20:], 1)
	binary.LittleEndian.PutUint16(b[22:], 1)
	binary.LittleEndian.PutUint32(b[24:], uint32(rate))
	binary.LittleEndian.PutUint32(b[28:], uint32(rate*2))
	binary.LittleEndian.PutUint16(b[32:], 2)
	binary.LittleEndian.PutUint16(b[34:], 16)
	copy(b[36:], "data")
	binary.LittleEndian.PutUint32(b[40:], uint32(len(pcm)))
	copy(b[44:], pcm)
	return b
}

func voiceClock(seconds int) string {
	return fmt.Sprintf("0:%02d", seconds)
}

func (sc *composerState) fetchVoiceStatus() {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		var reply struct {
			Available *bool   `json:"available"`
			Ready     bool    `json:"ready"`
			Model     *string `json:"model"`
		}
		if err := sc.do(ctx, "voice.status", map[string]any{}, &reply); err != nil {
			sc.dispatch(func() { sc.setVoiceAvailable(false) })
			return
		}
		ok := reply.Ready || reply.Model != nil
		if reply.Available != nil {
			ok = *reply.Available
		}
		sc.dispatch(func() { sc.setVoiceAvailable(ok) })
	}()
}

func (sc *composerState) setVoiceAvailable(ok bool) {
	v := sc.voiceSig.Peek()
	if v.Available == ok {
		return
	}
	v.Available = ok
	sc.voiceSig.Set(v)
}

func (sc *composerState) draftOf(h feature.ComposerHandle, taskID string) string {
	if h.DraftFor != nil {
		return h.DraftFor(taskID)
	}
	if h.TaskID() == taskID && h.Draft != nil {
		return h.Draft()
	}
	return ""
}

func (sc *composerState) toggleVoice(h feature.ComposerHandle) {
	switch sc.voiceSig.Peek().Phase {
	case "recording":
		sc.stopVoice(h)
	case "transcribing":
		return
	default:
		sc.startVoice(h)
	}
}

func (sc *composerState) startVoice(h feature.ComposerHandle) {
	v := sc.voiceSig.Peek()
	taskID := h.TaskID()
	if !v.Available || taskID == "" || v.Phase != "" || sc.voiceStart == nil {
		return
	}
	start := sc.voiceStart
	run := sc.voiceRun.Add(1)
	sc.voiceTaskID = taskID
	sc.voiceTake = nil
	v.Phase = "recording"
	v.Seconds = 0
	sc.voiceSig.Set(v)
	started := time.Now()
	mic := dictation.Signal(sc.app).Peek().Mic
	go func() {
		take, err := start(mic)
		if err != nil {
			sc.dispatch(func() {
				if sc.voiceRun.Load() != run {
					return
				}
				sc.finishVoice()
				sc.toastError(strings.ReplaceAll(i18n.T("composer.voiceFailed"), "{error}", requestError(err)))
			})
			return
		}
		sc.dispatch(func() {
			if sc.voiceRun.Load() != run || sc.voiceSig.Peek().Phase != "recording" {
				take.Close()
				return
			}
			sc.voiceTake = take
		})
		ticker := time.NewTicker(200 * time.Millisecond)
		defer ticker.Stop()
		for range ticker.C {
			if sc.voiceRun.Load() != run {
				return
			}
			elapsed := int(time.Since(started).Seconds())
			if elapsed >= voiceMaxSeconds {
				sc.dispatch(func() {
					if sc.voiceRun.Load() == run {
						sc.stopVoice(h)
					}
				})
				return
			}
			if elapsed > 0 {
				sc.dispatch(func() {
					if sc.voiceRun.Load() != run {
						return
					}
					cur := sc.voiceSig.Peek()
					if cur.Phase == "recording" && cur.Seconds != elapsed {
						cur.Seconds = elapsed
						sc.voiceSig.Set(cur)
					}
				})
			}
		}
	}()
}

func (sc *composerState) stopVoice(h feature.ComposerHandle) {
	if sc.voiceSig.Peek().Phase != "recording" {
		return
	}
	take := sc.voiceTake
	sc.voiceTake = nil
	taskID := sc.voiceTaskID
	run := sc.voiceRun.Add(1)
	v := sc.voiceSig.Peek()
	v.Phase = "transcribing"
	v.Seconds = 0
	sc.voiceSig.Set(v)
	if take == nil {
		sc.finishVoice()
		return
	}
	contextDraft := sc.draftOf(h, taskID)
	go func() {
		wav, peak, seconds, err := take.Stop()
		if err != nil {
			sc.dispatch(func() {
				if sc.voiceRun.Load() != run {
					return
				}
				sc.finishVoice()
				sc.toastError(strings.ReplaceAll(i18n.T("composer.voiceFailed"), "{error}", requestError(err)))
			})
			return
		}
		if seconds < voiceMinSeconds {
			sc.dispatch(func() {
				if sc.voiceRun.Load() == run {
					sc.finishVoice()
				}
			})
			return
		}
		if peak < voiceSilenceLevel {
			sc.dispatch(func() {
				if sc.voiceRun.Load() == run {
					sc.finishVoice()
					sc.toastError(i18n.T("composer.voiceSilent"))
				}
			})
			return
		}
		ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
		defer cancel()
		var reply struct {
			Text   string `json:"text"`
			Reason string `json:"reason"`
		}
		err = sc.do(ctx, "voice.transcribe", map[string]any{
			"wav":     hex.EncodeToString(wav),
			"context": contextDraft,
			"taskId":  taskID,
			"tabId":   tabID,
		}, &reply)
		sc.dispatch(func() {
			if sc.voiceRun.Load() != run {
				return
			}
			sc.finishVoice()
			if err != nil {
				sc.toastError(strings.ReplaceAll(i18n.T("composer.voiceFailed"), "{error}", requestError(err)))
				return
			}
			text := strings.TrimSpace(reply.Text)
			if text == "" {
				switch reply.Reason {
				case "short", "too_short":
					return
				case "silent":
					sc.toastError(i18n.T("composer.voiceSilent"))
					return
				case "too_long":
					msg := strings.ReplaceAll(i18n.T("composer.voiceNothing"), "{reason}", i18n.T("composer.voiceReason.tooLong"))
					sc.toastError(strings.TrimSpace(msg))
					return
				}
				msg := strings.ReplaceAll(i18n.T("composer.voiceNothing"), "{reason}", reply.Reason)
				sc.toastError(strings.TrimSpace(msg))
				return
			}
			sc.insertDictated(h, taskID, text)
		})
	}()
}

func (sc *composerState) finishVoice() {
	v := sc.voiceSig.Peek()
	if v.Phase == "" && v.Seconds == 0 {
		return
	}
	v.Phase = ""
	v.Seconds = 0
	sc.voiceSig.Set(v)
}

func (sc *composerState) cancelVoiceRecording() {
	v := sc.voiceSig.Peek()
	if v.Phase != "recording" {
		return
	}
	sc.cancelVoice()
}

func (sc *composerState) cancelVoice() {
	v := sc.voiceSig.Peek()
	if v.Phase == "" {
		return
	}
	sc.voiceRun.Add(1)
	take := sc.voiceTake
	sc.voiceTake = nil
	v.Phase = ""
	v.Seconds = 0
	sc.voiceSig.Set(v)
	if take != nil {
		go take.Close()
	}
}

func (sc *composerState) insertDictated(h feature.ComposerHandle, taskID, text string) {
	if taskID == "" || text == "" {
		return
	}
	if h.TaskID() == taskID && h.Insert != nil {
		h.Insert(text)
		if h.Focus != nil {
			h.Focus()
		}
		return
	}
	h.SetDraftFor(taskID, sc.draftOf(h, taskID)+text)
}

func voiceButton(app *state.App, h feature.ComposerHandle) {
	sc := stateOf(app)
	sc.bind(h)
	device := dictation.Signal(app)
	ui.Watch(app.Page.Get, func(page, prev string) {
		if prev == "settings" && page != "settings" {
			sc.fetchVoiceStatus()
		}
	})
	ui.Show(func() bool { return sc.voiceSig.Get().Available && device.Get().Mode != "off" }, func() {
		phase := func() string { return sc.voiceSig.Get().Phase }
		recording := func() bool { return phase() == "recording" }
		transcribing := func() bool { return phase() == "transcribing" }
		idleLabel := func() string {
			if transcribing() {
				return i18n.T("composer.voiceWorking")
			}
			return i18n.T("composer.voiceSay")
		}
		ui.Show(recording, func() {
			loop := ui.Loop(1200*time.Millisecond, ui.Linear)
			label := func() string {
				return strings.ReplaceAll(i18n.T("composer.voiceStop"), "{time}", voiceClock(sc.voiceSig.Get().Seconds))
			}
			ui.Button("").Key("composer-voice").Label(label).Tooltip(label).
				KeepFocus().
				OnClick(func() { sc.stopVoice(h) }).
				Style(
					s.Height(32), s.Padding(0, 12), s.Radius(8), s.Gap(6), s.Align(s.Center),
					s.BorderWidth(0), s.Cursor(s.CursorPointer),
					s.Background(func() s.Color { return app.Palette.Get().Accent.Alpha(0.12) }),
					s.TextColor(func() s.Color {
						p := app.Palette.Get()
						return p.Accent.Mix(p.Ink, 0.15)
					}),
					s.Hover(s.Background(s.Palette.SurfaceHover)),
				).Children(func() {
				ui.Box().Style(
					s.Width(6), s.Height(6), s.Radius(999), s.Shrink(0),
					s.Background(func() s.Color {
						p := app.Palette.Get()
						return p.Accent.Mix(p.Ink, 0.15)
					}),
					s.Opacity(func() float32 {
						t := float64(loop.Get())
						return float32(0.35 + 0.65*(1-math.Cos(2*math.Pi*t))/2)
					}),
				)
				ui.Text(func() string { return voiceClock(sc.voiceSig.Get().Seconds) }).Style(
					s.Font(theme.MonoFont), s.FontSize(typeScale(app).Mono), s.FontWeight(s.Medium),
					s.TextColor(func() s.Color {
						p := app.Palette.Get()
						return p.Accent.Mix(p.Ink, 0.15)
					}),
				)
			})
		}, func() {
			ui.Button("").Key("composer-voice").Label(idleLabel).Tooltip(func() string { return i18n.T("composer.voiceHint") }).
				KeepFocus().
				Disabled(func() bool { return transcribing() || h.Sending() }).
				OnClick(func() {
					if transcribing() || h.Sending() {
						return
					}
					sc.startVoice(h)
				}).
				Style(iconToolStyle(app), s.Disabled(s.Opacity(0.5))).Children(func() {
				ui.Show(transcribing, func() {
					ui.Text("…").Style(
						s.Font(theme.MonoFont), s.FontSize(typeScale(app).Mono),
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
