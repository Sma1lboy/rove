package main

import (
	"log"
	"os"
	"path/filepath"
	"strings"

	"github.com/egoist/mygo"
	_ "github.com/egoist/mygo/locales/zh-Hans"
	_ "github.com/egoist/mygo/plugins/automation"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/features"
	"rove-native/internal/i18n"
	"rove-native/internal/shell"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func main() {
	theme.DisableFontSmoothing()
	if err := theme.RegisterFonts(); err != nil {
		log.Printf("[rove-native] fonts: %v", err)
	}
	mygo.App.SetLanguages("zh", "en")
	noFocus := os.Getenv("ROVE_NATIVE_NO_FOCUS") == "1"
	boot, err := bridge.Bootstrap(os.Getenv)
	if err != nil {
		log.Printf("[rove-native] %v", err)
		if locale := os.Getenv("ROVE_NATIVE_LOCALE"); locale != "" {
			i18n.Set(locale)
		}
		mygo.App.WhenReady(func() {
			win := mygo.NewWindow(mygo.WindowOptions{
				Title:         "Rove",
				Width:         720,
				Height:        420,
				MinWidth:      480,
				MinHeight:     260,
				TitleBarStyle: mygo.TitleBarHiddenInset,
				DisableFocus:  noFocus,
				Content:       ui.View(shell.Fatal(err.Error())),
			})
			_ = win
		})
		if err := mygo.App.Run(); err != nil {
			log.Fatal(err)
		}
		return
	}
	defer boot.Stop()
	log.Printf("[rove-native] bridge %s", boot.Config.URL)
	if strings.TrimSpace(os.Getenv("ROVE_NATIVE_STATE_DIR")) == "" {
		if dir, err := os.UserConfigDir(); err == nil {
			_ = os.Setenv("ROVE_NATIVE_STATE_DIR", filepath.Join(dir, "rove-native"))
		}
	}
	reg := features.New()
	app := state.New(boot.Config, os.Getenv("ROVE_NATIVE_LOCALE"), reg.InitialPage())
	mygo.App.WhenReady(func() {
		win := mygo.NewWindow(mygo.WindowOptions{
			Title:         "Rove",
			Width:         1280,
			Height:        820,
			MinWidth:      900,
			MinHeight:     560,
			StateKey:      "rove-native-main",
			TitleBarStyle: mygo.TitleBarHiddenInset,
			DisableFocus:  noFocus,
			Content:       ui.View(shell.View(app, reg)),
		})
		win.OnClosed(func() {
			app.Close()
			boot.Stop()
		})
	})
	if err := mygo.App.Run(); err != nil {
		log.Fatal(err)
	}
}
