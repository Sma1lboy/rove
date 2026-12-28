package main

import (
	"bufio"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/egoist/mygo"
)

var bundled bool

var tokenText = regexp.MustCompile(`token=[^\s&"']+`)

var openLine = regexp.MustCompile(`(?m)^open: (http://\S+)`)

func redact(s string) string { return tokenText.ReplaceAllString(s, "token=…") }

func searchDirs() []string {
	home, _ := os.UserHomeDir()
	l := append(filepath.SplitList(os.Getenv("PATH")), "/opt/homebrew/bin", "/usr/local/bin")
	for _, d := range []string{".bun/bin", ".local/bin", ".npm-global/bin", ".volta/bin", ".asdf/shims"} {
		l = append(l, filepath.Join(home, d))
	}
	nvm, _ := filepath.Glob(filepath.Join(home, ".nvm/versions/node/*/bin"))
	return append(l, nvm...)
}

func findRove() (string, error) {
	runs := func(p string) bool {
		i, err := os.Stat(p)
		return p != "" && err == nil && !i.IsDir() && i.Mode()&0o111 != 0
	}
	if p := os.Getenv("ROVE_MYGO_BIN"); runs(p) {
		return p, nil
	}
	for _, d := range searchDirs() {
		if p := filepath.Join(d, "rove"); d != "" && runs(p) {
			return p, nil
		}
	}
	if out, err := exec.Command(env("SHELL", "/bin/zsh"), "-lc", "command -v rove").Output(); err == nil {
		l := strings.Split(strings.TrimSpace(string(out)), "\n")
		if p := l[len(l)-1]; runs(p) {
			return p, nil
		}
	}
	return "", errors.New(say("noRove"))
}

var bridge struct {
	sync.Mutex
	cmd      *exec.Cmd
	quitting bool
}

func startBridge() (string, error) {
	bin, err := findRove()
	if err != nil {
		return "", err
	}
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return "", err
	}
	port := ln.Addr().(*net.TCPAddr).Port
	ln.Close()
	link, gone, err := runBridge(bin, port)
	if err != nil {
		return "", err
	}
	go func() {
		for wait := time.Second; ; wait = min(wait*2, 30*time.Second) {
			<-gone
			bridge.Lock()
			quit := bridge.quitting
			bridge.Unlock()
			if quit {
				return
			}
			log.Printf("rove --web ended, starting it again in %v", wait)
			time.Sleep(wait)
			if _, g, err := runBridge(bin, port); err == nil {
				gone, wait = g, time.Second/2
			} else {
				log.Print("rove --web did not start: ", redact(err.Error()))
				g := make(chan struct{})
				close(g)
				gone = g
			}
		}
	}()
	return link, nil
}

func runBridge(bin string, port int) (string, <-chan struct{}, error) {
	c := exec.Command(bin, "--web", "--no-qr", "--port", fmt.Sprint(port))
	c.Env = append(os.Environ(), "PATH="+strings.Join(append([]string{filepath.Dir(bin)}, searchDirs()...), ":"), "NO_COLOR=1", "FORCE_COLOR=0", fmt.Sprint("ROVE_WEB_STDIN_LEASE=", port))
	c.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	if _, err := c.StdinPipe(); err != nil {
		return "", nil, err
	}
	pr, pw := io.Pipe()
	c.Stdout, c.Stderr = pw, pw
	if err := c.Start(); err != nil {
		return "", nil, err
	}
	bridge.Lock()
	bridge.cmd = c
	bridge.Unlock()
	found, gone := make(chan string, 1), make(chan struct{})
	var tail []string
	go func() {
		for s := bufio.NewScanner(pr); s.Scan(); {
			if m := openLine.FindStringSubmatch(s.Text()); m != nil {
				select {
				case found <- m[1]:
				default:
				}
			} else if len(tail) < 20 {
				tail = append(tail, s.Text())
			}
		}
	}()
	go func() { c.Wait(); pw.Close(); close(gone) }()
	select {
	case u := <-found:
		return u, gone, nil
	case <-gone:
		time.Sleep(100 * time.Millisecond)
		return "", nil, errors.New(say("failed") + redact(strings.Join(tail, "\n")))
	case <-time.After(45 * time.Second):
		syscall.Kill(-c.Process.Pid, syscall.SIGKILL)
		return "", nil, errors.New(say("silent"))
	}
}

func noBackend(err error) {
	r, _ := mygo.Dialog.Message(mygo.MessageOptions{Type: mygo.MessageWarning, Message: say("unreachable"), Detail: redact(err.Error()), Buttons: []string{say("demo"), say("quit")}, CancelButton: 1})
	if r.Button != 0 {
		mygo.App.Quit()
	}
	storePath = ""
}

func stopBridge() {
	bridge.Lock()
	defer bridge.Unlock()
	bridge.quitting = true
	if bridge.cmd != nil && bridge.cmd.Process != nil {
		syscall.Kill(-bridge.cmd.Process.Pid, syscall.SIGTERM)
	}
}
