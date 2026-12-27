package desktop

import (
	_ "embed"
	"log"
	"sync"

	"github.com/egoist/mygo/audio"
)

//go:embed pulse.wav
var pulseWAV []byte

var pulse = sync.OnceValue(func() *audio.Sound {
	sound, err := audio.DecodeSound(pulseWAV)
	if err != nil {
		log.Printf("[rove-native] pulse.wav: %v", err)
		return nil
	}
	return sound
})

func Chime(volume float64) {
	if sound := pulse(); sound != nil {
		sound.NewPlayer().SetVolume(min(1, max(0, volume))).Play()
	}
}
