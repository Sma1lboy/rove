package composer

import (
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"math"
	"sync"
	"time"

	"github.com/egoist/mygo/plugins/audiocapture"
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
	Level     float32
	Held      bool
	// Keyed: a take the dictation key started, which shows the pill.
	Keyed   bool
	Partial string
}

func voiceInfoEqual(a, b voiceInfo) bool {
	return a == b
}

type voiceRecorder interface {
	Stop() (wav []byte, peak float32, seconds float64, err error)
	Close()
	// Meter is the loudest block since the last call, and how long the
	// microphone has delivered nothing.
	Meter() (level float32, idle time.Duration)
	// PCM is the 16-bit audio from sample from on, and the samples so far.
	PCM(from int) (pcm []byte, total int)
}

type nativeVoice struct {
	rec     *audiocapture.Recorder
	mu      sync.Mutex
	samples []float32
	peak    float32
	recent  float32
	last    time.Time
	stopErr error
	err     error
	stopped sync.Once
}

func startNativeVoice(mic string) (voiceRecorder, error) {
	n := &nativeVoice{last: time.Now()}
	options := audiocapture.Options{
		DeviceID: mic,
		Format:   audiocapture.PresetSpeech,
		HighPass: true,
		OnSamples: func(samples []float32, _ audiocapture.FrameInfo) {
			n.mu.Lock()
			n.samples = append(n.samples, samples...)
			var sum float64
			for _, v := range samples {
				sum += float64(v) * float64(v)
			}
			rms := float32(math.Sqrt(sum / float64(max(1, len(samples)))))
			n.peak = max(n.peak, rms)
			n.recent = max(n.recent, rms)
			n.last = time.Now()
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
	// What was heard before the microphone failed is kept.
	if len(samples) > 0 {
		err = nil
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

func (n *nativeVoice) Meter() (float32, time.Duration) {
	n.mu.Lock()
	defer n.mu.Unlock()
	level := n.recent
	n.recent = 0
	return level, time.Since(n.last)
}

func (n *nativeVoice) PCM(from int) ([]byte, int) {
	n.mu.Lock()
	samples := append([]float32(nil), n.samples[min(from, len(n.samples)):]...)
	total := len(n.samples)
	n.mu.Unlock()
	pcm := make([]byte, len(samples)*2)
	audiocapture.Float32ToPCM16(pcm, samples)
	return pcm, total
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
