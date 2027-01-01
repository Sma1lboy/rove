package main

import (
	"log"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/egoist/mygo"
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
)

const appName = "Rove MyGo Preview"

const longestInputHold = 2 * time.Second

func main() {
	log.SetFlags(log.Lmicroseconds)
	register()
	needsBackend := setUp()
	registerFonts()
	backend := make(chan error, 1)
	if needsBackend {
		go func() {
			link, err := startBridge()
			os.Setenv("ROVE_MYGO_URL", link)
			backend <- err
		}()
		mygo.App.OnQuit(stopBridge)
	} else {
		backend <- nil
	}
	each(func(c capability) {
		if c.quit != nil {
			mygo.App.OnQuit(c.quit)
		}
	})
	mygo.App.WhenReady(func() {
		win = mygo.NewWindow(windowOptions())
		each(func(c capability) {
			if c.start != nil {
				c.start()
			}
		})
		go func() {
			if err := <-backend; err != nil {
				log.Print(redact(err.Error()))
				noBackend(err)
			}
			jsStart(onHost)
		}()
	})
	if err := mygo.App.Run(); err != nil {
		log.Fatal(err)
	}
}

func windowOptions() mygo.WindowOptions {
	w, h, _ := strings.Cut(env("ROVE_MYGO_SIZE", "1440x900"), "x")
	width, _ := strconv.Atoi(w)
	height, _ := strconv.Atoi(h)
	options := mygo.WindowOptions{Title: appName, Width: width, Height: height, Content: ui.View(view)}
	if bundled {
		options.TitleBarStyle, options.TrafficLightPosition = mygo.TitleBarHiddenInset, &mygo.Point{X: 14, Y: 13}
	}
	return options
}

func view() {
	ctx = ui.Current()
	ctx.HoldFrames(frameHeld.Load)
	ctx.HoldInput(func() bool { return jsBusy > 0 && time.Since(busySince) < longestInputHold })
	root = ui.NewSignal(0)
	base = ui.Box().Style(s.Width(s.Fill), s.Height(s.Fill)).Focusable().KeepFocus().OnKey(pageMovesFocus).ObserveInput(onInput).ObserveMoves(onInput).AutoFocus()
	base.Children(func() { ui.DynamicOn(root.Get, mount) })
	ui.AfterFrame(afterFrame)
	size := ctx.Size()
	first := true
	ui.Effect(func() {
		z := size.Get()
		if !first {
			send(map[string]any{"t": "size", "w": z.Width, "h": z.Height})
		}
		first = false
	})
}

func setUp() (needsBackend bool) {
	exe, _ := os.Executable()
	exe, _ = filepath.EvalSymlinks(exe)
	if strings.HasSuffix(filepath.Dir(exe), ".app/Contents/MacOS") {
		bundled = true
		setUpBundle(filepath.Join(filepath.Dir(exe), "../Resources"))
	}
	if os.Getenv("ROVE_MYGO_DEMO") != "" || slices.Contains(os.Args, "--demo") {
		storePath = ""
		return false
	}
	return os.Getenv("ROVE_MYGO_URL") == ""
}

func setUpBundle(resources string) {
	home, _ := os.UserHomeDir()
	for k, v := range map[string]string{
		"ROVE_MYGO_FONTS": filepath.Join(resources, "fonts"),
		"ROVE_MYGO_JS":    filepath.Join(resources, "js"),
		"ROVE_MYGO_STORE": filepath.Join(home, "Library/Application Support", appName, "storage.json"),
		"MYGO_GHOSTTY_VT": filepath.Join(resources, "libghostty-vt.dylib"),
	} {
		if os.Getenv(k) == "" {
			os.Setenv(k, v)
		}
	}
	storePath = os.Getenv("ROVE_MYGO_STORE")
	path := filepath.Join(home, "Library/Logs", appName+".log")
	if file, err := os.OpenFile(path, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600); err == nil {
		log.SetOutput(file)
	}
	mygo.App.SetName(appName)
}

func registerFonts() {
	files, _ := filepath.Glob(filepath.Join(os.Getenv("ROVE_MYGO_FONTS"), "*.ttf"))
	for _, file := range files {
		if b, err := os.ReadFile(file); err == nil {
			ui.RegisterFont(b, "JetBrains Mono")
		}
	}
}

func env(k, d string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return d
}
