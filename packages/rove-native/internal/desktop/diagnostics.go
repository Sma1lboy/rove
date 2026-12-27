package desktop

import (
	"fmt"
	"log"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"github.com/egoist/mygo"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func ExportDiagnostics(app *state.App, parent *mygo.Window) {
	downloads, _ := mygo.App.Path(mygo.PathDownloads)
	path, err := mygo.Dialog.Save(mygo.SaveDialogOptions{
		Parent:      parent,
		Title:       i18n.Peek("desktop.exportTitle"),
		DefaultPath: filepath.Join(downloads, "rove-diagnostics-"+time.Now().UTC().Format("2006-01-02T15-04-05")+".txt"),
	})
	if err != nil || path == "" {
		if err != nil {
			log.Printf("diagnostics save dialog: %v", err)
		}
		return
	}
	var b strings.Builder
	fmt.Fprintf(&b, "Rove native %s go %s %s-%s\n", AppVersion, runtime.Version(), runtime.GOOS, runtime.GOARCH)
	if app != nil {
		fmt.Fprintf(&b, "bridge: %s\n", menuHost.BrowserURL)
	}
	if parent != nil {
		rect := parent.Bounds()
		fmt.Fprintf(&b, "window: %dx%d at %d,%d focused=%v minimized=%v fullscreen=%v\n",
			int(rect.Width), int(rect.Height), int(rect.X), int(rect.Y), parent.IsFocused(), parent.IsMinimized(), parent.IsFullScreen())
	}
	var ms runtime.MemStats
	runtime.ReadMemStats(&ms)
	fmt.Fprintf(&b, "memory: heap=%dMB sys=%dMB goroutines=%d\n", ms.HeapAlloc>>20, ms.Sys>>20, runtime.NumGoroutine())
	crash := filepath.Join(filepath.Dir(LogPath()), "crash.log")
	for _, file := range []string{LogPath() + ".1", LogPath(), crash} {
		if tail := logTail(file, 256<<10); tail != "" {
			fmt.Fprintf(&b, "\n== %s ==\n%s\n", filepath.Base(file), tail)
		}
	}
	if err := os.WriteFile(path, []byte(Redact(b.String())), 0o600); err != nil {
		log.Printf("diagnostics write: %v", err)
		Alert(mygo.MessageOptions{Parent: parent, Type: mygo.MessageError, Message: i18n.Peek("desktop.exportFailed"), Detail: err.Error()})
		return
	}
	log.Printf("diagnostics saved to %s", path)
	_ = mygo.Shell.RevealItem(path)
}
