package bridge

import (
	"fmt"
	"net"
	"net/url"
	"os"
	"os/signal"
	"path/filepath"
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
