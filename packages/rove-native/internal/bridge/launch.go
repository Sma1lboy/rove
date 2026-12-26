package bridge

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

const (
	launchTimeout = 45 * time.Second
	stopGrace     = 3 * time.Second
)

var openLineRe = regexp.MustCompile(`^open: (http://\S+)$`)
var tokenRe = regexp.MustCompile(`token=[^\s&"']+`)

type Boot struct {
	Config Config
	Stop   func()
}

func Bootstrap(getenv func(string) string) (Boot, error) {
	if raw := strings.TrimSpace(getenv("ROVE_NATIVE_URL")); raw != "" {
		cfg, err := ParseConfig(raw, strings.TrimSpace(getenv("ROVE_NATIVE_TOKEN")))
		if err != nil {
			return Boot{}, err
		}
		return Boot{Config: cfg, Stop: func() {}}, nil
	}
	bin, err := FindRove(getenv)
	if err != nil {
		return Boot{}, err
	}
	launched, err := LaunchRove(bin)
	if err != nil {
		return Boot{}, err
	}
	cfg, err := ParseConfig(launched.URL, strings.TrimSpace(getenv("ROVE_NATIVE_TOKEN")))
	if err != nil {
		launched.Stop()
		return Boot{}, err
	}
	return Boot{Config: cfg, Stop: launched.Stop}, nil
}

func FindRove(getenv func(string) string) (string, error) {
	for _, key := range []string{"ROVE_NATIVE_BIN", "ROVE_DESKTOP_BIN"} {
		if path := strings.TrimSpace(getenv(key)); path != "" && isExecutable(path) {
			return path, nil
		}
	}
	for _, dir := range searchDirs(getenv) {
		for _, name := range roveNames() {
			candidate := filepath.Join(dir, name)
			if isExecutable(candidate) {
				return candidate, nil
			}
		}
	}
	if shell := strings.TrimSpace(getenv("SHELL")); shell != "" {
		if path := fromLoginShell(shell); path != "" {
			return path, nil
		}
	}
	return "", errors.New("rove was not found: install the rove CLI, set ROVE_NATIVE_BIN or ROVE_DESKTOP_BIN, or set ROVE_NATIVE_URL to an existing bridge")
}

func roveNames() []string {
	if runtime.GOOS == "windows" {
		return []string{"rove.exe", "rove.cmd"}
	}
	return []string{"rove"}
}

func searchDirs(getenv func(string) string) []string {
	var dirs []string
	for _, dir := range filepath.SplitList(getenv("PATH")) {
		if dir != "" {
			dirs = append(dirs, dir)
		}
	}
	home := strings.TrimSpace(getenv("HOME"))
	if home == "" {
		home, _ = os.UserHomeDir()
	}
	known := []string{"/opt/homebrew/bin", "/usr/local/bin"}
	if home != "" {
		known = append(known,
			filepath.Join(home, ".bun", "bin"),
			filepath.Join(home, ".local", "bin"),
			filepath.Join(home, ".npm-global", "bin"),
			filepath.Join(home, ".volta", "bin"),
			filepath.Join(home, ".asdf", "shims"),
		)
		if entries, err := os.ReadDir(filepath.Join(home, ".nvm", "versions", "node")); err == nil {
			for _, entry := range entries {
				if entry.IsDir() {
					known = append(known, filepath.Join(home, ".nvm", "versions", "node", entry.Name(), "bin"))
				}
			}
		}
	}
	seen := map[string]bool{}
	out := make([]string, 0, len(dirs)+len(known))
	for _, dir := range append(dirs, known...) {
		if dir == "" || seen[dir] {
			continue
		}
		seen[dir] = true
		out = append(out, dir)
	}
	return out
}

func fromLoginShell(shell string) string {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	out, err := exec.CommandContext(ctx, shell, "-lc", "command -v rove").Output()
	if err != nil {
		return ""
	}
	lines := strings.Split(strings.TrimSpace(string(out)), "\n")
	path := strings.TrimSpace(lines[len(lines)-1])
	if path != "" && isExecutable(path) {
		return path
	}
	return ""
}

func isExecutable(path string) bool {
	info, err := os.Stat(path)
	if err != nil || info.IsDir() {
		return false
	}
	return info.Mode().Perm()&0o111 != 0
}

type Launched struct {
	URL string
	PID int

	cmd      *exec.Cmd
	stdin    io.WriteCloser
	done     chan struct{}
	stopOnce sync.Once
}

func (l *Launched) Stop() {
	l.stopOnce.Do(func() {
		if l.cmd == nil || l.cmd.Process == nil {
			return
		}
		_ = syscall.Kill(-l.PID, syscall.SIGTERM)
		if l.stdin != nil {
			_ = l.stdin.Close()
		}
		go func() {
			select {
			case <-l.done:
			case <-time.After(stopGrace):
				_ = syscall.Kill(-l.PID, syscall.SIGKILL)
			}
		}()
	})
}

func LaunchRove(bin string) (*Launched, error) {
	var lastErr error
	for range 3 {
		port, err := freePort()
		if err != nil {
			return nil, err
		}
		launched, err := launchOnce(bin, port)
		if err == nil {
			return launched, nil
		}
		lastErr = err
		if !strings.Contains(strings.ToLower(err.Error()), "in use") {
			break
		}
	}
	if lastErr == nil {
		lastErr = errors.New("the bridge did not start")
	}
	return nil, lastErr
}

func freePort() (int, error) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return 0, err
	}
	defer ln.Close()
	addr, ok := ln.Addr().(*net.TCPAddr)
	if !ok || addr.Port == 0 {
		return 0, errors.New("no free port")
	}
	return addr.Port, nil
}

func launchOnce(bin string, port int) (*Launched, error) {
	cmd := exec.Command(bin, "--web", "--no-qr", "--port", strconv.Itoa(port))
	cmd.Env = launchEnv(bin, port)
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	stdin, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	stderr, err := cmd.StderrPipe()
	if err != nil {
		return nil, err
	}
	if err := cmd.Start(); err != nil {
		_ = stdin.Close()
		return nil, fmt.Errorf("could not run %s: %w", bin, err)
	}
	l := &Launched{cmd: cmd, PID: cmd.Process.Pid, stdin: stdin, done: make(chan struct{})}
	openCh := make(chan string, 1)
	go func() {
		scanner := bufio.NewScanner(stdout)
		scanner.Buffer(make([]byte, 64*1024), 1<<20)
		for scanner.Scan() {
			if m := openLineRe.FindStringSubmatch(strings.TrimSpace(scanner.Text())); m != nil {
				select {
				case openCh <- m[1]:
				default:
				}
			}
		}
	}()
	var stderrMu sync.Mutex
	var stderrBuf strings.Builder
	stderrDone := make(chan struct{})
	go func() {
		defer close(stderrDone)
		scanner := bufio.NewScanner(stderr)
		scanner.Buffer(make([]byte, 64*1024), 1<<20)
		for scanner.Scan() {
			stderrMu.Lock()
			if stderrBuf.Len() < 4000 {
				stderrBuf.WriteString(scanner.Text())
				stderrBuf.WriteByte('\n')
			}
			stderrMu.Unlock()
		}
	}()
	exitCh := make(chan error, 1)
	go func() {
		err := cmd.Wait()
		exitCh <- err
		close(l.done)
	}()
	timer := time.NewTimer(launchTimeout)
	defer timer.Stop()
	select {
	case url := <-openCh:
		l.URL = url
		return l, nil
	case err := <-exitCh:
		select {
		case <-stderrDone:
		case <-time.After(100 * time.Millisecond):
		}
		stderrMu.Lock()
		tail := redact(strings.TrimSpace(stderrBuf.String()))
		stderrMu.Unlock()
		if len(tail) > 600 {
			tail = tail[len(tail)-600:]
		}
		if tail != "" {
			return nil, fmt.Errorf("rove --web exited: %s", tail)
		}
		return nil, fmt.Errorf("rove --web exited: %v", err)
	case <-timer.C:
		_ = syscall.Kill(-l.PID, syscall.SIGKILL)
		return nil, fmt.Errorf("no page from rove --web after %s (port %d)", launchTimeout, port)
	}
}

func launchEnv(bin string, port int) []string {
	base := os.Environ()
	pathValue := filepath.Dir(bin)
	if existing := os.Getenv("PATH"); existing != "" {
		pathValue += string(os.PathListSeparator) + existing
	}
	return mergeEnv(base, map[string]string{
		"PATH":                 pathValue,
		"FORCE_COLOR":          "0",
		"NO_COLOR":             "1",
		"ROVE_WEB_STDIN_LEASE": strconv.Itoa(port),
	})
}

func mergeEnv(base []string, overrides map[string]string) []string {
	out := make([]string, 0, len(base)+len(overrides))
	seen := make(map[string]bool, len(overrides))
	for _, entry := range base {
		key, _, ok := strings.Cut(entry, "=")
		if ok {
			if value, override := overrides[key]; override {
				out = append(out, key+"="+value)
				seen[key] = true
				continue
			}
		}
		out = append(out, entry)
	}
	for key, value := range overrides {
		if !seen[key] {
			out = append(out, key+"="+value)
		}
	}
	return out
}

func redact(text string) string {
	return tokenRe.ReplaceAllString(text, "token=…")
}
