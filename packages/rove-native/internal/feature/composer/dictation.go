package composer

import (
	"sync"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/state"
)

// VoiceField is a text box that dictation can type into before any session
// exists. Caret may be nil, which means the end.
type VoiceField struct {
	Draft  func() string
	Insert func(string)
	Caret  func() int
	Focus  func()
}

// Voice is the microphone of such a box. Its takes stay apart from the chat
// composer's.
type Voice struct {
	app *state.App
	sc  *composerState
	h   feature.ComposerHandle
}

var voices sync.Map

// NewVoice returns the app's detached microphone, pointed at field. Call it
// while the box is being made.
func NewVoice(app *state.App, field VoiceField) *Voice {
	v, _ := voices.LoadOrStore(app, newState(app))
	sc := v.(*composerState)
	sc.detached, sc.ctx = true, ui.Current()
	sc.handle = feature.ComposerHandle{
		TaskID:  func() string { return "" },
		TabID:   func() string { return "" },
		Draft:   field.Draft,
		Insert:  field.Insert,
		Caret:   field.Caret,
		Focus:   field.Focus,
		Sending: func() bool { return false },
	}
	sc.fetchVoiceStatus()
	ui.OnCleanup(sc.cancelVoice)
	return &Voice{app: app, sc: sc, h: sc.handle}
}

// Button is the microphone to click or hold; it draws nothing without a recognizer.
func (v *Voice) Button() { voiceButtonFor(v.app, v.sc, v.h) }

// Keys hears the dictation key while the focus is inside el.
func (v *Voice) Keys(el ui.Element) { voiceKeysFor(v.sc, v.h, el) }

// Pill shows a take started by the key.
func (v *Voice) Pill() { voicePillFor(v.app, v.sc, v.h) }
