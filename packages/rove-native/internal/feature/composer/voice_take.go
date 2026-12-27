package composer

import (
	"context"
	"encoding/hex"
	"rove-native/internal/dictation"
	"strings"
	"sync"
	"time"
	"unicode"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
)

const (
	voiceMicWait   = 5 * time.Second
	voiceStall     = 1500 * time.Millisecond
	voiceReconnect = 30 * time.Second
	voiceLiveEvery = time.Second
)

type voiceReply struct {
	Text    string `json:"text"`
	Reason  string `json:"reason"`
	Partial string `json:"partial"`
}

// voiceLive streams a take while it is spoken, for the words shown live.
type voiceLive struct {
	mu        sync.Mutex // held through a request: one in flight
	id        string
	task, tab string
	draft     string
	sent, seq int
	dead      bool
}

// pump sends the audio since the last call; the caller holds l.mu.
func (l *voiceLive) pump(sc *composerState, take voiceRecorder, final bool) (voiceReply, bool) {
	var reply voiceReply
	if l.dead {
		return reply, false
	}
	pcm, total := take.PCM(l.sent)
	args := map[string]any{"session": l.id, "seq": l.seq, "pcm": hex.EncodeToString(pcm), "final": final}
	if l.seq == 0 {
		args["context"] = l.draft
		if l.task != "" {
			args["taskId"], args["tabId"] = l.task, l.tab
		}
	}
	l.sent = total
	l.seq++
	ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
	defer cancel()
	if sc.do(ctx, "voice.stream", args, &reply) != nil {
		l.dead = true
		return voiceReply{}, false
	}
	return reply, true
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
	default:
		sc.startVoice(h, voiceInfo{})
	}
}

// startVoice opens the microphone; how says whether it is held or keyed, and
// such a take is streamed for live words.
func (sc *composerState) startVoice(h feature.ComposerHandle, how voiceInfo) {
	v := sc.voiceSig.Peek()
	taskID := h.TaskID()
	device := dictation.Signal(sc.app).Peek()
	if !v.Available || device.Mode == "off" || taskID == "" && !sc.detached || v.Phase != "" || sc.voiceStart == nil {
		return
	}
	start := sc.voiceStart
	run := sc.voiceRun.Add(1)
	sc.voiceTaskID = taskID
	sc.voiceTake = nil
	sc.voiceLive = nil
	if how.Held || how.Keyed {
		sc.voiceLive = &voiceLive{id: sc.nextKey("native-" + time.Now().Format("150405.000") + "-"), task: taskID, tab: sc.tab(), draft: sc.draftOf(h, taskID)}
	}
	live := sc.voiceLive
	sc.voiceSig.Set(voiceInfo{Available: true, Phase: "recording", Held: how.Held, Keyed: how.Keyed})

	// current runs fn on the UI thread unless the take was stopped since.
	current := func(fn func()) {
		sc.dispatch(func() {
			if sc.voiceRun.Load() == run {
				fn()
			}
		})
	}
	fail := func(reason string) {
		current(func() {
			sc.finishVoice()
			sc.toastError(strings.ReplaceAll(i18n.T("composer.voiceFailed"), "{error}", reason))
		})
	}
	started := time.Now()
	go func() {
		type opened struct {
			take voiceRecorder
			err  error
		}
		ch := make(chan opened, 1)
		go func() {
			take, err := start(device.Mic)
			ch <- opened{take, err}
		}()
		var take voiceRecorder
		select {
		case o := <-ch:
			if o.err != nil {
				fail(kit.ErrorText(o.err))
				return
			}
			take = o.take
		case <-time.After(voiceMicWait):
			fail(i18n.Peek("composer.voiceNoMic"))
			if o := <-ch; o.take != nil {
				o.take.Close()
			}
			return
		}
		sc.dispatch(func() {
			if sc.voiceRun.Load() != run {
				take.Close()
				return
			}
			sc.voiceTake = take
		})
		ticker := time.NewTicker(100 * time.Millisecond)
		defer ticker.Stop()
		streamed := time.Now()
		for range ticker.C {
			if sc.voiceRun.Load() != run {
				return
			}
			level, idle := take.Meter()
			elapsed := int(time.Since(started).Seconds())
			if elapsed >= voiceMaxSeconds || idle > voiceStall {
				current(func() {
					if idle > voiceStall {
						sc.toastError(i18n.T("composer.voiceMicLost"))
					}
					sc.stopVoice(h)
				})
				return
			}
			current(func() {
				cur := sc.voiceSig.Peek()
				cur.Seconds, cur.Level = elapsed, level
				sc.voiceSig.Set(cur)
			})
			if live != nil && time.Since(streamed) >= voiceLiveEvery && live.mu.TryLock() {
				streamed = time.Now()
				go func() {
					defer live.mu.Unlock()
					if reply, ok := live.pump(sc, take, false); ok && reply.Partial != "" {
						current(func() {
							cur := sc.voiceSig.Peek()
							cur.Partial = reply.Partial
							sc.voiceSig.Set(cur)
						})
					}
				}()
			}
		}
	}()
}

// transcribe sends the whole take, again after a dropped connection.
func (sc *composerState) transcribe(args map[string]any) (voiceReply, error) {
	for attempt := 0; ; attempt++ {
		var reply voiceReply
		ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
		err := sc.do(ctx, "voice.transcribe", args, &reply)
		cancel()
		if err == nil || attempt >= 2 || !kit.Offline(err) {
			return reply, err
		}
		// ponytail: polls for the reconnect; a removable open hook on the client would wake it exactly.
		deadline := time.Now().Add(voiceReconnect)
		for time.Now().Before(deadline) {
			time.Sleep(time.Second)
			ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			err := sc.do(ctx, "voice.status", map[string]any{}, nil)
			cancel()
			if err == nil {
				break
			}
		}
	}
}

func (sc *composerState) stopVoice(h feature.ComposerHandle) {
	v := sc.voiceSig.Peek()
	if v.Phase != "recording" {
		return
	}
	take, live := sc.voiceTake, sc.voiceLive
	sc.voiceTake, sc.voiceLive = nil, nil
	taskID := sc.voiceTaskID
	run := sc.voiceRun.Add(1)
	v.Phase, v.Seconds, v.Level, v.Held = "transcribing", 0, 0, false
	sc.voiceSig.Set(v)
	if take == nil {
		sc.finishVoice()
		return
	}
	contextDraft := sc.draftOf(h, taskID)
	voiceTab := sc.tab()
	done := func(fn func()) {
		sc.dispatch(func() {
			if sc.voiceRun.Load() != run {
				return
			}
			sc.finishVoice()
			if fn != nil {
				fn()
			}
		})
	}
	failed := func(err error) {
		done(func() {
			sc.toastError(strings.ReplaceAll(i18n.T("composer.voiceFailed"), "{error}", kit.ErrorText(err)))
		})
	}
	go func() {
		wav, peak, seconds, err := take.Stop()
		if err != nil {
			failed(err)
			return
		}
		if seconds < voiceMinSeconds {
			done(nil)
			return
		}
		if peak < voiceSilenceLevel {
			done(func() { sc.toastError(i18n.T("composer.voiceSilent")) })
			return
		}
		var reply voiceReply
		ok := false
		if live != nil {
			live.mu.Lock()
			reply, ok = live.pump(sc, take, true)
			live.mu.Unlock()
		}
		if !ok {
			args := map[string]any{"wav": hex.EncodeToString(wav), "context": contextDraft}
			if taskID != "" {
				args["taskId"], args["tabId"] = taskID, voiceTab
			}
			reply, err = sc.transcribe(args)
			if err != nil {
				failed(err)
				return
			}
		}
		done(func() {
			if text := strings.TrimSpace(reply.Text); text != "" {
				sc.insertDictated(h, taskID, text)
				return
			}
			reason := reply.Reason
			switch reason {
			case "short", "too_short":
				return
			case "silent":
				sc.toastError(i18n.T("composer.voiceSilent"))
				return
			case "too_long":
				reason = i18n.T("composer.voiceReason.tooLong")
			}
			sc.toastError(strings.TrimSpace(strings.ReplaceAll(i18n.T("composer.voiceNothing"), "{reason}", reason)))
		})
	}()
}

func (sc *composerState) finishVoice() {
	v := sc.voiceSig.Peek()
	if v.Phase == "" {
		return
	}
	sc.voiceSig.Set(voiceInfo{Available: v.Available})
}

func (sc *composerState) cancelVoiceRecording() {
	if sc.voiceSig.Peek().Phase == "recording" {
		sc.cancelVoice()
	}
}

func (sc *composerState) cancelVoice() {
	if sc.voiceSig.Peek().Phase == "" {
		return
	}
	sc.voiceRun.Add(1)
	take := sc.voiceTake
	sc.voiceTake, sc.voiceLive = nil, nil
	sc.finishVoice()
	if take != nil {
		go take.Close()
	}
}

// insertSpacing is whether dictated words need a space against their
// neighbour: between Latin words, never beside CJK or inside punctuation.
func insertSpacing(before, after string) bool {
	if before == "" || after == "" {
		return false
	}
	b, a := []rune(before), []rune(after)
	prev, next := b[len(b)-1], a[0]
	if unicode.IsSpace(prev) || unicode.IsSpace(next) {
		return false
	}
	cjk := func(r rune) bool {
		return unicode.In(r, unicode.Han, unicode.Hiragana, unicode.Katakana, unicode.Hangul) ||
			(r >= 0x3000 && r <= 0x303f) || (r >= 0xff00 && r <= 0xffef)
	}
	return !cjk(prev) && !cjk(next) && !strings.ContainsRune("([{«“‘", prev) && !strings.ContainsRune(",.;:!?)]}»”’", next)
}

func (sc *composerState) insertDictated(h feature.ComposerHandle, taskID, text string) {
	if taskID == "" && !sc.detached || text == "" {
		return
	}
	here := h.TaskID() == taskID && h.Insert != nil
	draft := []rune(sc.draftOf(h, taskID))
	at := len(draft)
	if here && h.Caret != nil {
		at = min(max(h.Caret(), 0), len(draft))
	}
	before, after := string(draft[:at]), string(draft[at:])
	head, tail := "", ""
	if insertSpacing(before, text) {
		head = " "
	}
	if insertSpacing(text, after) {
		tail = " "
	}
	if !here {
		h.SetDraftFor(taskID, before+head+text+tail+after)
		return
	}
	h.Insert(head + text + tail)
	if h.Focus != nil {
		h.Focus()
	}
	if sc.detached {
		return
	}
	sc.heardTake(sessionKey(taskID, h.TabID()), before+after, before+head+text+tail+after, before+head, text)
}
