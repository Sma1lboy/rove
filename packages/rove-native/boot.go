package main

import (
	"log"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/desktop"
	"rove-native/internal/i18n"
)

func boot() {
	var setup *mygo.Window
	remote := strings.TrimSpace(os.Getenv("ROVE_NATIVE_URL")) != ""
	var bin string
	if !remote {
		var err error
		if bin, err = desktop.FindRove(); err != nil {
			log.Printf("rove: not found")
			if setup, bin = runSetup(); bin == "" {
				mygo.App.Quit()
				return
			}
		}
		log.Printf("rove: %s", bin)
	}
	for {
		started, err := bridge.Bootstrap(func(key string) string {
			if key == "ROVE_NATIVE_BIN" && bin != "" {
				return bin
			}
			return os.Getenv(key)
		})
		if err == nil {
			openApp(started)
			if setup != nil {
				setup.Destroy()
			}
			watchBridge(started)
			return
		}
		detail := desktop.Redact(err.Error())
		log.Printf("bridge failed: %s", detail)
		switch desktop.Alert(mygo.MessageOptions{
			Parent:       setup,
			Type:         mygo.MessageWarning,
			Message:      i18n.Peek("desktop.couldNotStart"),
			Detail:       detail,
			Buttons:      []string{i18n.Peek("desktop.tryAgain"), i18n.Peek("desktop.chooseRove"), i18n.Peek("desktop.quit")},
			CancelButton: 2,
		}) {
		case 0:
		case 1:
			picked := desktop.ChooseRoveProgram(setup)
			if picked == "" {
				mygo.App.Quit()
				return
			}
			bin = picked
		default:
			mygo.App.Quit()
			return
		}
	}
}

func runSetup() (*mygo.Window, string) {
	found := make(chan string, 1)
	var done atomic.Bool
	finish := func(bin string) {
		if done.CompareAndSwap(false, true) {
			found <- bin
		}
	}
	var win *mygo.Window
	mygo.RunOnMain(func() {
		win = mygo.NewWindow(mygo.WindowOptions{
			Title:         desktop.AppName,
			Width:         620,
			Height:        480,
			DisableResize: true,
			TitleBarStyle: mygo.TitleBarHiddenInset,
			DisableFocus:  desktop.NoFocus(),
			Content:       ui.View(desktop.SetupView(finish)),
		})
		win.OnClosed(func() { finish("") })
	})
	return win, <-found
}

func watchBridge(started bridge.Boot) {
	desktop.SampleMemory(started.PID)
	err, ok := <-started.GaveUp
	if !ok {
		return
	}
	if desktop.Alert(mygo.MessageOptions{
		Parent:       currentWindow(),
		Type:         mygo.MessageWarning,
		Message:      i18n.Peek("desktop.bridgeStopped"),
		Detail:       err.Error(),
		Buttons:      []string{i18n.Peek("desktop.restart"), i18n.Peek("desktop.quit")},
		CancelButton: 1,
	}) == 0 {
		mygo.App.Relaunch()
		return
	}
	mygo.App.Quit()
}

func defaultStateDir() {
	if strings.TrimSpace(os.Getenv("ROVE_NATIVE_STATE_DIR")) != "" {
		return
	}
	if dir, err := os.UserConfigDir(); err == nil {
		_ = os.Setenv("ROVE_NATIVE_STATE_DIR", filepath.Join(dir, "rove-native"))
	}
}
