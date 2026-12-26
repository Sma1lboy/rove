package bridge

import (
	"fmt"
	"net"
	"net/url"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"testing"
	"time"
)

func TestMain(m *testing.M) {
	if os.Getenv("GO_WANT_FAKE_ROVE") == "1" {
		fakeRove()
		return
	}
	os.Exit(m.Run())
}

func fakeRove() {
	args := os.Args[1:]
	port := ""
	for i := 0; i < len(args); i++ {
		if args[i] == "--port" && i+1 < len(args) {
			port = args[i+1]
		}
	}
	if out := os.Getenv("FAKE_ROVE_OUT"); out != "" {
		_ = os.WriteFile(out, []byte(strings.Join(args, " ")+"\n"), 0o644)
	}
	if logPath := os.Getenv("FAKE_ROVE_LOG"); logPath != "" {
		if f, err := os.OpenFile(logPath, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644); err == nil {
			fmt.Fprintf(f, "%d %s\n", os.Getpid(), strings.Join(args, " "))
			f.Close()
		}
	}
	if ms := os.Getenv("FAKE_ROVE_EXIT_MS"); ms != "" {
		if n, err := strconv.Atoi(ms); err == nil && n > 0 {
			time.AfterFunc(time.Duration(n)*time.Millisecond, func() { os.Exit(0) })
		}
	}
	if port == "" {
		fmt.Fprintln(os.Stderr, "missing --port")
		os.Exit(2)
	}
	ln, err := net.Listen("tcp", "127.0.0.1:"+port)
	if err != nil {
		fmt.Fprintf(os.Stderr, "port %s in use\n", port)
		os.Exit(1)
	}
	defer ln.Close()
	if os.Getenv("ROVE_WEB_STDIN_LEASE") != "" {
		go func() {
			var b [1]byte
			for {
				if _, err := os.Stdin.Read(b[:]); err != nil {
					os.Exit(0)
				}
			}
		}()
	}
	fmt.Printf("open: http://127.0.0.1:%s/?token=secret-token\n", port)
	_ = os.Stdout.Sync()
	sig := make(chan os.Signal, 1)
	signal.Notify(sig, syscall.SIGTERM, syscall.SIGINT)
	<-sig
}

func envFrom(values map[string]string) func(string) string {
	return func(key string) string { return values[key] }
}

func TestFindRoveMissing(t *testing.T) {
	dir := t.TempDir()
	getenv := envFrom(map[string]string{"PATH": dir, "HOME": dir, "SHELL": ""})
	if path, err := FindRove(getenv); err == nil {
		t.Fatalf("FindRove = %q, want error", path)
	} else if !strings.Contains(err.Error(), "rove was not found") || !strings.Contains(err.Error(), "ROVE_NATIVE_URL") {
		t.Fatalf("error = %v, want a hint mentioning ROVE_NATIVE_URL", err)
	}
}

func TestBootstrapUsesExplicitURL(t *testing.T) {
	boot, err := Bootstrap(envFrom(map[string]string{"ROVE_NATIVE_URL": "http://127.0.0.1:7999?token=explicit-token"}))
	if err != nil {
		t.Fatal(err)
	}
	if boot.Config.Token != "explicit-token" || strings.Contains(boot.Config.URL, "token=") {
		t.Fatalf("config = %+v", boot.Config)
	}
	if !strings.HasPrefix(boot.Config.URL, "ws://127.0.0.1:7999") {
		t.Fatalf("url = %q", boot.Config.URL)
	}
	boot.Stop()
}

func TestBootstrapLaunchesFoundRove(t *testing.T) {
	dir := t.TempDir()
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	bin := filepath.Join(dir, "rove")
	if err := os.Symlink(self, bin); err != nil {
		t.Fatal(err)
	}
	argsFile := filepath.Join(dir, "args.txt")
	t.Setenv("GO_WANT_FAKE_ROVE", "1")
	t.Setenv("FAKE_ROVE_OUT", argsFile)
	getenv := envFrom(map[string]string{"PATH": dir, "HOME": dir, "SHELL": ""})
	if found, err := FindRove(getenv); err != nil || found != bin {
		t.Fatalf("FindRove = %q, %v; want %q", found, err, bin)
	}
	boot, err := Bootstrap(getenv)
	if err != nil {
		t.Fatal(err)
	}
	defer boot.Stop()
	if boot.Config.Token != "secret-token" || strings.Contains(boot.Config.URL, "token=") {
		t.Fatalf("config = %+v", boot.Config)
	}
	rawArgs, err := os.ReadFile(argsFile)
	if err != nil {
		t.Fatal(err)
	}
	args := string(rawArgs)
	for _, want := range []string{"--web", "--no-qr", "--port"} {
		if !strings.Contains(args, want) {
			t.Fatalf("args = %q, missing %q", args, want)
		}
	}
	u, err := url.Parse(boot.Config.URL)
	if err != nil {
		t.Fatal(err)
	}
	conn, err := net.DialTimeout("tcp", u.Host, time.Second)
	if err != nil {
		t.Fatalf("bridge not listening at %s: %v", u.Host, err)
	}
	conn.Close()
}

func waitLogLines(t *testing.T, path string, want int, timeout time.Duration) []string {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for {
		data, err := os.ReadFile(path)
		if err == nil {
			lines := strings.Split(strings.TrimSpace(string(data)), "\n")
			if len(lines) >= want {
				return lines
			}
		}
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for %d fake rove starts (log %q): %v", want, string(data), err)
		}
		<-time.After(20 * time.Millisecond)
	}
}

func TestBootstrapRestartsLaunchedBridge(t *testing.T) {
	dir := t.TempDir()
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	bin := filepath.Join(dir, "rove")
	if err := os.Symlink(self, bin); err != nil {
		t.Fatal(err)
	}
	logFile := filepath.Join(dir, "spawns.log")
	t.Setenv("GO_WANT_FAKE_ROVE", "1")
	t.Setenv("FAKE_ROVE_OUT", filepath.Join(dir, "args.txt"))
	t.Setenv("FAKE_ROVE_LOG", logFile)
	t.Setenv("FAKE_ROVE_EXIT_MS", "150")
	getenv := envFrom(map[string]string{"PATH": dir, "HOME": dir, "SHELL": ""})
	boot, err := Bootstrap(getenv)
	if err != nil {
		t.Fatal(err)
	}
	defer boot.Stop()
	lines := waitLogLines(t, logFile, 2, 4*time.Second)
	portOfLine := func(line string) string {
		fields := strings.Fields(line)
		for i := 0; i < len(fields)-1; i++ {
			if fields[i] == "--port" {
				return fields[i+1]
			}
		}
		return ""
	}
	first, second := portOfLine(lines[0]), portOfLine(lines[1])
	if first == "" || first != second {
		t.Fatalf("restart used a different port: %q then %q", first, second)
	}
	u, err := url.Parse(boot.Config.URL)
	if err != nil {
		t.Fatal(err)
	}
	if u.Port() != first {
		t.Fatalf("config port %s != launch port %s", u.Port(), first)
	}
	conn, err := net.DialTimeout("tcp", u.Host, 2*time.Second)
	if err != nil {
		t.Fatalf("bridge is not listening after restart: %v", err)
	}
	conn.Close()
}

func TestLaunchedRoveStopsOnStop(t *testing.T) {
	dir := t.TempDir()
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	bin := filepath.Join(dir, "rove")
	if err := os.Symlink(self, bin); err != nil {
		t.Fatal(err)
	}
	t.Setenv("GO_WANT_FAKE_ROVE", "1")
	t.Setenv("FAKE_ROVE_OUT", filepath.Join(dir, "args.txt"))
	launched, err := LaunchRove(bin)
	if err != nil {
		t.Fatal(err)
	}
	launched.Stop()
	select {
	case <-launched.done:
	case <-time.After(3 * time.Second):
		t.Fatal("launched rove was not stopped")
	}
}
