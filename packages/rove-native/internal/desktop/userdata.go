package desktop

import (
	"log"
	"os"
	"path/filepath"

	"github.com/egoist/mygo"
)

func IsolateState() {
	if dir := stateDirOverride(); dir != "" {
		mygo.App.SetPath(mygo.PathUserData, filepath.Join(dir, "desktop"))
		mygo.App.SetPath(mygo.PathLogs, filepath.Join(dir, "logs"))
	}
	if dir, err := mygo.App.Path(mygo.PathUserData); err == nil {
		if err := os.MkdirAll(dir, 0o700); err != nil {
			log.Printf("user data: %v", err)
		}
	}
}

func userPath(name string) string {
	dir, err := mygo.App.Path(mygo.PathUserData)
	if err != nil {
		log.Printf("user data: %v", err)
		return ""
	}
	return filepath.Join(dir, name)
}

func readUserFile(name string) string {
	data, err := os.ReadFile(userPath(name))
	if err != nil {
		return ""
	}
	return string(data)
}

func writeUserFile(name, content string) error {
	path := userPath(name)
	err := os.MkdirAll(filepath.Dir(path), 0o700)
	if err == nil {
		err = os.WriteFile(path, []byte(content), 0o600)
	}
	if err != nil {
		log.Printf("save %s: %v", name, err)
	}
	return err
}
