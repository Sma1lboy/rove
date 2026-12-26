package desktop

import (
	"bytes"
	"io"
	"log"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"

	"github.com/egoist/mygo"
)

const (
	AppName     = "Rove"
	AppVersion  = "0.1.0"
	DocsURL     = "https://docs.rove.run"
	InstallURL  = "https://rove.run/install.sh"
	InstallFail = "Could not download the Rove installer, so nothing was installed. Check your connection, then try again."
)

var (
	redactToken   = regexp.MustCompile(`token=[^\s&"']+`)
	redactSecret  = regexp.MustCompile(`(?i)((?:access_token|refresh_token|token|secret|password|passwd|authorization|api_key|apikey)\s*[:=]\s*)("[^"]*"|'[^']*'|\S+)`)
	redactBearer  = regexp.MustCompile(`(?i)(bearer\s+)\S+`)
	redactURLCode = regexp.MustCompile(`([?&#])code=[^&\s"']+`)

	logMu   sync.Mutex
	logPath string
	logFile *os.File
)

func Redact(text string) string {
	text = redactToken.ReplaceAllString(text, "token=…")
	text = redactBearer.ReplaceAllString(text, "${1}…")
	text = redactSecret.ReplaceAllString(text, "${1}…")
	text = redactURLCode.ReplaceAllString(text, "${1}code=…")
	return text
}

type redactingWriter struct {
	dst io.Writer
}

func (w redactingWriter) Write(p []byte) (int, error) {
	clean := []byte(Redact(string(p)))
	_, err := w.dst.Write(clean)
	if err != nil {
		return 0, err
	}
	return len(p), nil
}

func InitLog() string {
	logMu.Lock()
	defer logMu.Unlock()
	if logPath != "" {
		return logPath
	}
	dir, err := mygo.App.Path(mygo.PathLogs)
	if err != nil {
		logPath = filepath.Join(os.TempDir(), "rove-native.log")
		dir = os.TempDir()
	} else {
		logPath = filepath.Join(dir, "desktop.log")
	}
	if info, err := os.Stat(logPath); err == nil && info.Size() > 5<<20 {
		_ = os.Rename(logPath, logPath+".1")
	}
	f, err := os.OpenFile(logPath, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644)
	if err != nil {
		log.Printf("[rove-native] open log %s: %v", logPath, err)
		log.SetOutput(redactingWriter{dst: os.Stderr})
		return logPath
	}
	logFile = f
	log.SetOutput(redactingWriter{dst: io.MultiWriter(os.Stderr, f)})
	log.SetFlags(log.LstdFlags)
	return logPath
}

func CloseLog() {
	logMu.Lock()
	defer logMu.Unlock()
	if logFile != nil {
		_ = logFile.Close()
		logFile = nil
	}
}

func LogPath() string {
	logMu.Lock()
	defer logMu.Unlock()
	return logPath
}

func RevealLog() {
	path := LogPath()
	if path == "" {
		return
	}
	_ = mygo.Shell.RevealItem(path)
}

func ReadLogTail(limit int) string {
	path := LogPath()
	if path == "" || limit <= 0 {
		return ""
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	if len(data) > limit {
		data = data[len(data)-limit:]
		if i := bytes.IndexByte(data, '\n'); i >= 0 && i+1 < len(data) {
			data = data[i+1:]
		}
	}
	return Redact(strings.TrimRight(string(data), "\n"))
}
