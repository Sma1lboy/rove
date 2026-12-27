package main

import (
	"log"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"github.com/egoist/mygo"
	_ "github.com/egoist/mygo/locales/zh-Hans"
	_ "github.com/egoist/mygo/plugins/automation"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/desktop"
	"rove-native/internal/feature/update"
	"rove-native/internal/features"
	"rove-native/internal/i18n"
	"rove-native/internal/shell"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

var windowMu sync.Mutex

func currentWindow() *mygo.Window {
	windowMu.Lock()
	defer windowMu.Unlock()
	return mainWindow
}

var mainWindow *mygo.Window

func main() {
	theme.DisableFontSmoothing()
	if err := theme.RegisterFonts(); err != nil {
		log.Printf("[rove-native] fonts: %v", err)
	}
	mygo.App.SetLanguages("zh", "en")
	mygo.App.SetName(desktop.AppName)
	desktop.InitLog()
	defer desktop.CloseLog()
	if locale := os.Getenv("ROVE_NATIVE_LOCALE"); locale != "" {
		i18n.Set(locale)
	}
	noFocus := os.Getenv("ROVE_NATIVE_NO_FOCUS") == "1"
	if !noFocus && !mygo.App.RequestSingleInstanceLock() {
		return
	}
	mygo.App.OnSecondInstance(func([]string, string) {
		if win := currentWindow(); win != nil {
			win.Show()
			if win.IsMinimized() {
				win.Restore()
			}
			win.Focus()
		}
	})

	getenv := desktop.Getenv
	var fixedBin string
	if strings.TrimSpace(getenv("ROVE_NATIVE_URL")) == "" {
		bin, err := bridge.FindRove(getenv)
		if err != nil {
			log.Printf("[rove-native] %v", err)
			runSetup(getenv, noFocus)
			return
		}
		fixedBin = bin
		base := getenv
		getenv = func(key string) string {
			if key == "ROVE_NATIVE_BIN" || key == "ROVE_DESKTOP_BIN" {
				return fixedBin
			}
			return base(key)
		}
	}

	boot, err := bridge.Bootstrap(getenv)
	if err != nil {
		log.Printf("[rove-native] %v", err)
		runFailure(err.Error(), desktop.BridgeHTTPURL(getenv("ROVE_NATIVE_URL")), noFocus)
		return
	}
	defer boot.Stop()
	bridgeURL := desktop.BridgeHTTPURL(boot.Config.URL)
	log.Printf("[rove-native] bridge %s", boot.Config.URL)
	if strings.TrimSpace(os.Getenv("ROVE_NATIVE_STATE_DIR")) == "" {
		if dir, err := os.UserConfigDir(); err == nil {
			_ = os.Setenv("ROVE_NATIVE_STATE_DIR", filepath.Join(dir, "rove-native"))
		}
	}
	reg := features.New()
	app := state.New(boot.Config, os.Getenv("ROVE_NATIVE_LOCALE"), reg.InitialPage())
	update.WatchWhatsNew(app)
	desktop.RegisterNotifications(app, reg)
	mygo.App.OnOpenFiles(func(paths []string) {
		desktop.HandleDroppedPaths(app, reg, paths)
	})
	mygo.App.WhenReady(func() {
		win := mygo.NewWindow(mygo.WindowOptions{
			Title:         desktop.AppName,
			Width:         1440,
			Height:        900,
			MinWidth:      900,
			MinHeight:     600,
			StateKey:      "rove-native-main",
			TitleBarStyle: mygo.TitleBarHiddenInset,
			DisableFocus:  noFocus,
			Content:       ui.View(shell.View(app, reg)),
		})
		windowMu.Lock()
		mainWindow = win
		windowMu.Unlock()
		desktop.SetActiveWindow(win)
		desktop.InstallMenu(desktop.MenuHost{
			App:       app,
			Reg:       reg,
			BridgeURL: bridgeURL,
			Zoom:      func(step int) { shell.Zoom(app, step) },
			Window:    currentWindow,
		})
		win.OnFileDrop(func(e *mygo.FileDropEvent) {
			desktop.HandleDroppedPaths(app, reg, e.Paths)
		})
		win.OnClosed(func() {
			windowMu.Lock()
			mainWindow = nil
			windowMu.Unlock()
			desktop.ClearActiveWindow()
			app.Close()
			boot.Stop()
		})
	})
	if err := mygo.App.Run(); err != nil {
		log.Fatal(err)
	}
}

func runSetup(getenv func(string) string, noFocus bool) {
	mygo.App.WhenReady(func() {
		win := mygo.NewWindow(mygo.WindowOptions{
			Title:         desktop.AppName,
			Width:         620,
			Height:        480,
			MinWidth:      620,
			MinHeight:     480,
			DisableResize: true,
			TitleBarStyle: mygo.TitleBarHiddenInset,
			DisableFocus:  noFocus,
			Content: ui.View(desktop.SetupView(desktop.SetupDeps{
				Find: func() (string, error) { return bridge.FindRove(getenv) },
				Choose: func(parent *mygo.Window) {
					desktop.ChooseRoveProgram(parent)
				},
			})),
		})
		win.OnClosed(func() { mygo.App.Quit() })
	})
	if err := mygo.App.Run(); err != nil {
		log.Fatal(err)
	}
}

func runFailure(message string, bridgeURL string, noFocus bool) {
	mygo.App.WhenReady(func() {
		win := mygo.NewWindow(mygo.WindowOptions{
			Title:         desktop.AppName,
			Width:         760,
			Height:        520,
			MinWidth:      560,
			MinHeight:     380,
			TitleBarStyle: mygo.TitleBarHiddenInset,
			DisableFocus:  noFocus,
			Content:       ui.View(desktop.FailureView(message, bridgeURL)),
		})
		win.OnClosed(func() { mygo.App.Quit() })
	})
	if err := mygo.App.Run(); err != nil {
		log.Fatal(err)
	}
}
