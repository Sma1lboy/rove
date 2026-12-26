package desktop

import (
	"log"
	"os"
	"strings"

	"github.com/egoist/mygo"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
)

const roveBinFile = "rove-binary.txt"

func FindRove() (string, error) {
	saved := strings.TrimSpace(readUserFile(roveBinFile))
	bin, err := bridge.FindRove(func(key string) string {
		if key == "ROVE_DESKTOP_BIN" && os.Getenv(key) == "" {
			return saved
		}
		return os.Getenv(key)
	})
	if err == nil && os.Getenv("ROVE_NATIVE_BIN") == "" && bin != saved {
		_ = writeUserFile(roveBinFile, bin+"\n")
	}
	return bin, err
}

func ChooseRoveProgram(parent *mygo.Window) string {
	paths, err := mygo.Dialog.Open(mygo.OpenDialogOptions{
		Parent:          parent,
		Title:           i18n.Peek("desktop.chooseRoveTitle"),
		Message:         i18n.Peek("desktop.chooseRoveMessage"),
		ButtonLabel:     i18n.Peek("desktop.useThis"),
		ShowHiddenFiles: true,
	})
	if err != nil {
		log.Printf("choose rove: %v", err)
	}
	if err != nil || len(paths) == 0 || writeUserFile(roveBinFile, paths[0]+"\n") != nil {
		return ""
	}
	log.Printf("chose rove %s", paths[0])
	return paths[0]
}

func changeRoveProgram(parent *mygo.Window) {
	if ChooseRoveProgram(parent) != "" {
		mygo.App.Relaunch()
	}
}
