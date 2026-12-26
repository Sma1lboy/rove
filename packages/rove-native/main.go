package main

import (
	"log"
	"os"

	"github.com/egoist/mygo"
	_ "github.com/egoist/mygo/locales/zh-Hans"
	_ "github.com/egoist/mygo/plugins/automation"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/features"
	"rove-native/internal/shell"
	"rove-native/internal/state"
)

func main() {
	cfg, err := bridge.ConfigFromEnv(os.Getenv)
	if err != nil {
		log.Fatal(err)
	}
	log.Printf("[rove-native] bridge %s", cfg.URL)
	app := state.New(cfg, os.Getenv("ROVE_NATIVE_LOCALE"))
	reg := features.New()
	noFocus := os.Getenv("ROVE_NATIVE_NO_FOCUS") == "1"
	mygo.App.SetLanguages("zh", "en")
	mygo.App.WhenReady(func() {
		win := mygo.NewWindow(mygo.WindowOptions{
			Title:        "Rove",
			Width:        1280,
			Height:       820,
			MinWidth:     900,
			MinHeight:    560,
			StateKey:     "rove-native-main",
			DisableFocus: noFocus,
			Content:      ui.View(shell.View(app, reg)),
		})
		win.OnClosed(func() { app.Close() })
	})
	if err := mygo.App.Run(); err != nil {
		log.Fatal(err)
	}
}
