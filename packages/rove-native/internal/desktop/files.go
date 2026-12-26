package desktop

import (
	"log"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"github.com/egoist/mygo"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

var (
	droppedMu      sync.Mutex
	droppedFolders []string
)

func TakeDroppedFolder() string {
	droppedMu.Lock()
	defer droppedMu.Unlock()
	if len(droppedFolders) == 0 {
		return ""
	}
	path := droppedFolders[0]
	droppedFolders = droppedFolders[1:]
	return path
}

func PickFolder(parent *mygo.Window, start string) (string, error) {
	defaultPath := strings.TrimSpace(start)
	if defaultPath == "~" || strings.HasPrefix(defaultPath, "~/") {
		if home, err := os.UserHomeDir(); err == nil {
			defaultPath = filepath.Join(home, strings.TrimPrefix(defaultPath, "~"))
		}
	}
	if defaultPath == "" {
		defaultPath, _ = os.UserHomeDir()
	}
	paths, err := mygo.Dialog.Open(mygo.OpenDialogOptions{
		Parent:            parent,
		DefaultPath:       defaultPath,
		Directory:         true,
		CreateDirectories: true,
	})
	if err != nil || len(paths) == 0 {
		return "", err
	}
	return paths[0], nil
}

func HandleDroppedPaths(app *state.App, reg *feature.Registry, paths []string) {
	var dirs []string
	for _, path := range paths {
		if info, err := os.Stat(path); err == nil && info.IsDir() {
			dirs = append(dirs, path)
		}
	}
	if len(dirs) == 0 {
		return
	}
	log.Printf("[rove-native] dropped folders: %v", dirs)
	_, hasPage := reg.Page("new-session")
	if !hasPage {
		if w := mygo.CurrentWindow(); w != nil {
			go func() {
				_, _ = mygo.Dialog.Message(mygo.MessageOptions{
					Parent:  w,
					Type:    mygo.MessageWarning,
					Title:   AppName,
					Message: i18n.T("desktop.folderDropNoPage"),
				})
			}()
		}
		return
	}
	droppedMu.Lock()
	droppedFolders = append(droppedFolders, dirs...)
	droppedMu.Unlock()
	app.Post(func() { app.Page.Set("new-session") })
}
