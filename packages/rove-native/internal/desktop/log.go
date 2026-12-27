package desktop

import (
	"bytes"
	"context"
	"fmt"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo"

	"rove-native/internal/bridge"
)

const (
	AppName    = "Rove Native Preview"
	AppVersion = "0.1.0-preview"
	DocsURL    = "https://docs.rove.run"

	logLimit       = 5 << 20
	memoryWarnAtMB = 2048
)

var (
	redactToken   = regexp.MustCompile(`token=[^\s&"']+`)
	redactSecret  = regexp.MustCompile(`(?i)((?:access_token|refresh_token|token|secret|password|passwd|authorization|api_key|apikey)\s*[:=]\s*)("[^"]*"|'[^']*'|\S+)`)
	redactBearer  = regexp.MustCompile(`(?i)(bearer\s+)\S+`)
	redactURLCode = regexp.MustCompile(`([?&#])code=[^&\s"']+`)
)

func Redact(text string) string {
	text = redactToken.ReplaceAllString(text, "token=…")
	text = redactBearer.ReplaceAllString(text, "${1}…")
	text = redactSecret.ReplaceAllString(text, "${1}…")
	text = redactURLCode.ReplaceAllString(text, "${1}code=…")
	return text
}

type rotatingLog struct {
	mu   sync.Mutex
	path string
	file *os.File
	size int64
}

var appLog = &rotatingLog{}

func (l *rotatingLog) open() error {
	if err := os.MkdirAll(filepath.Dir(l.path), 0o700); err != nil {
		return err
	}
	f, err := os.OpenFile(l.path, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	l.file, l.size = f, 0
	if info, err := f.Stat(); err == nil {
		l.size = info.Size()
	}
	return nil
}

func (l *rotatingLog) Write(p []byte) (int, error) {
	clean := []byte(Redact(string(p)))
	_, _ = os.Stderr.Write(clean)
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.file != nil && l.size+int64(len(clean)) > logLimit {
		_ = l.file.Close()
		l.file = nil
		_ = os.Rename(l.path, l.path+".1")
		_ = l.open()
	}
	if l.file != nil {
		n, _ := l.file.Write(clean)
		l.size += int64(n)
	}
	return len(p), nil
}

func InitLog() {
	dir, err := mygo.App.Path(mygo.PathLogs)
	if err != nil {
		dir = os.TempDir()
	}
	appLog.path = filepath.Join(dir, "desktop.log")
	if err := appLog.open(); err != nil {
		fmt.Fprintf(os.Stderr, "open log %s: %v\n", appLog.path, err)
	}
	log.SetOutput(appLog)
	log.Printf("start %s (go %s, %s-%s)", AppVersion, runtime.Version(), runtime.GOOS, runtime.GOARCH)
}

func LogPath() string { return appLog.path }

func RevealLog() {
	if appLog.path != "" {
		go func() { _ = mygo.Shell.RevealItem(appLog.path) }()
	}
}

func logTail(path string, limit int) string {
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

func SampleMemory(bridgePID func() int) {
	go func() {
		for range time.Tick(time.Minute) {
			pids := []string{strconv.Itoa(os.Getpid())}
			if pid := bridgePID(); pid > 0 {
				pids = append(pids, strconv.Itoa(pid))
			}
			ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			out, err := exec.CommandContext(ctx, "ps", "-o", "pid=,rss=", "-p", strings.Join(pids, ",")).Output()
			cancel()
			if err != nil {
				continue
			}
			for line := range strings.Lines(string(out)) {
				fields := strings.Fields(line)
				if len(fields) != 2 {
					continue
				}
				kb, _ := strconv.Atoi(fields[1])
				name, level := "bridge", "memory"
				if fields[0] == pids[0] {
					name = "app"
				}
				if kb/1024 > memoryWarnAtMB {
					level = "WARN memory"
				}
				log.Printf("%s %s=%dMB", level, name, kb/1024)
			}
		}
	}()
}

func UseDisclaim() {
	path := resource("rove-disclaim")
	switch strings.ToLower(os.Getenv("ROVE_DESKTOP_NO_DISCLAIM")) {
	case "1", "true", "yes":
		path = ""
	}
	bridge.Wrapper = path
	if path == "" {
		path = "off"
	}
	log.Printf("disclaim: %s", path)
}

func resource(name string) string {
	dir, err := mygo.App.Path(mygo.PathResources)
	if err != nil {
		return ""
	}
	path := filepath.Join(dir, name)
	if info, err := os.Stat(path); err != nil || info.IsDir() || info.Mode().Perm()&0o111 == 0 {
		return ""
	}
	return path
}
