package main

import (
	"log"
	"os"

	"github.com/egoist/mygo"
	_ "github.com/egoist/mygo/locales/zh-Hans"
	_ "github.com/egoist/mygo/plugins/automation"

	"rove-native/internal/desktop"
	"rove-native/internal/i18n"
	"rove-native/internal/theme"
)

func main() {
	theme.DisableFontSmoothing()
	if err := theme.RegisterFonts(); err != nil {
		log.Printf("[rove-native] fonts: %v", err)
	}
	mygo.App.SetLanguages("zh", "en")
	mygo.App.SetName(desktop.AppName)
	desktop.IsolateState()
	desktop.InitLog()
	if locale := os.Getenv("ROVE_NATIVE_LOCALE"); locale != "" {
		i18n.Set(locale)
	}
	if !desktop.NoFocus() && !mygo.App.RequestSingleInstanceLock() {
		return
	}
	desktop.UseDisclaim()
	mygo.App.OnSecondInstance(func([]string, string) { showWindow() })
	mygo.App.OnActivate(func(visible bool) {
		if !visible {
			showWindow()
		}
	})
	mygo.App.OnWindowAllClosed(func() {})
	mygo.App.OnOpenFiles(desktop.HandleDroppedPaths)
	mygo.App.OnQuit(shutDown)
	mygo.App.WhenReady(func() {
		installBootMenu()
		go boot()
	})
	if err := mygo.App.Run(); err != nil {
		log.Fatal(err)
	}
}
