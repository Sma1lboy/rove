package desktop

import (
	"bufio"
	"errors"
	"fmt"
	"io"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo"
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

var ansiRe = regexp.MustCompile(`\x1b\[[0-?]*[ -/]*[@-~]`)

func PlainOutput(chunk string) string {
	chunk = ansiRe.ReplaceAllString(chunk, "")
	return strings.ReplaceAll(chunk, "\r\n", "\n")
}

func InstallCommand() (run string, shown string) {
	if own := strings.TrimSpace(os.Getenv("ROVE_DESKTOP_INSTALL_CMD")); own != "" {
		return own, own
	}
	if runtime.GOOS == "windows" {
		cmd := "npm install -g bun @sma1lboy/rove"
		return cmd, cmd
	}
	run = fmt.Sprintf(`script=$(curl -fsSL %s) && [ -n "$script" ] || { echo '%s' >&2; exit 1; }; printf '%%s\n' "$script" | sh`, InstallURL, InstallFail)
	return run, "curl -fsSL " + InstallURL + " | sh"
}

func roveBinFile() (string, error) {
	dir, err := mygo.App.Path(mygo.PathUserData)
	if err != nil {
		return "", err
	}
	return filepath.Join(dir, "rove-binary.txt"), nil
}

func SavedRovePath() string {
	path, err := roveBinFile()
	if err != nil {
		return ""
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(data))
}

func SaveRovePath(bin string) error {
	path, err := roveBinFile()
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	return os.WriteFile(path, []byte(strings.TrimSpace(bin)+"\n"), 0o644)
}

func Getenv(key string) string {
	if key == "ROVE_NATIVE_BIN" || key == "ROVE_DESKTOP_BIN" {
		if v := strings.TrimSpace(os.Getenv(key)); v != "" {
			return v
		}
		if p := SavedRovePath(); p != "" {
			return p
		}
	}
	return os.Getenv(key)
}

func ChooseRoveProgram(parent *mygo.Window) {
	paths, err := mygo.Dialog.Open(mygo.OpenDialogOptions{
		Parent:          parent,
		Title:           i18n.T("desktop.chooseRoveTitle"),
		Message:         i18n.T("desktop.chooseRoveMessage"),
		ButtonLabel:     i18n.T("desktop.useThis"),
		ShowHiddenFiles: true,
	})
	if err != nil {
		log.Printf("[rove-native] choose rove: %v", err)
		return
	}
	if len(paths) == 0 {
		return
	}
	if err := SaveRovePath(paths[0]); err != nil {
		log.Printf("[rove-native] save rove path: %v", err)
		return
	}
	log.Printf("[rove-native] chose rove %s", paths[0])
	mygo.App.Relaunch()
}

type SetupDeps struct {
	Find   func() (string, error)
	Choose func(parent *mygo.Window)
}

type setupSignals struct {
	phase   *ui.Signal[string]
	status  *ui.Signal[string]
	busy    *ui.Signal[bool]
	install *ui.Signal[string]
	output  *ui.Signal[string]
}

func SetupView(deps SetupDeps) func() {
	sig := &setupSignals{
		phase:   ui.NewSignal("idle"),
		status:  ui.NewSignal(""),
		busy:    ui.NewSignal(false),
		install: ui.NewSignal(i18n.T("desktop.installAction")),
		output:  ui.NewSignal(""),
	}
	var ctx *ui.Context
	appendLine := func(line string) {
		if ctx == nil {
			return
		}
		ctx.Post(func() {
			sig.output.Update(func(s string) string { return s + line })
		})
	}
	runInstall := func() {
		if sig.busy.Peek() {
			return
		}
		sig.busy.Set(true)
		sig.phase.Set("busy")
		sig.status.Set(i18n.T("desktop.installing"))
		sig.install.Set(i18n.T("desktop.installAction"))
		sig.output.Set("$ " + InstallCommandShown() + "\n")
		run, _ := InstallCommand()
		log.Printf("[rove-native] install: %s", InstallCommandShown())
		go func() {
			cmd := exec.Command("/bin/sh", "-c", run)
			stdout, err := cmd.StdoutPipe()
			if err != nil {
				finishInstall(sig, deps, ctx, err)
				return
			}
			stderr, _ := cmd.StderrPipe()
			if err := cmd.Start(); err != nil {
				finishInstall(sig, deps, ctx, errors.New(fmt.Sprintf(i18n.T("desktop.installStartFailed"), err)))
				return
			}
			var wg sync.WaitGroup
			pump := func(r io.Reader) {
				defer wg.Done()
				sc := bufio.NewScanner(r)
				sc.Buffer(make([]byte, 32*1024), 1<<20)
				for sc.Scan() {
					appendLine(PlainOutput(sc.Text()) + "\n")
				}
			}
			wg.Add(2)
			go pump(stdout)
			if stderr != nil {
				go pump(stderr)
			} else {
				wg.Done()
			}
			wg.Wait()
			err = cmd.Wait()
			if err != nil {
				var exitErr *exec.ExitError
				if errors.As(err, &exitErr) {
					err = errors.New(fmt.Sprintf(i18n.T("desktop.installExitFailed"), exitErr.ExitCode()))
				}
				finishInstall(sig, deps, ctx, err)
				return
			}
			bin, err := deps.Find()
			if err != nil || bin == "" {
				finishInstall(sig, deps, ctx, errors.New(i18n.T("desktop.installNoRove")))
				return
			}
			log.Printf("[rove-native] install found %s", bin)
			if err := SaveRovePath(bin); err != nil {
				finishInstall(sig, deps, ctx, err)
				return
			}
			if ctx != nil {
				ctx.Post(func() {
					sig.phase.Set("done")
					sig.status.Set(i18n.T("desktop.installDone"))
					sig.busy.Set(false)
				})
			}
			mygo.App.Relaunch()
		}()
	}
	return func() {
		ctx = ui.Current()
		ui.Column().Style(
			s.Width(s.Fill), s.Height(s.Fill), s.Padding(36, 32, 24, 32), s.Gap(10),
			s.Background(s.Palette.Background),
		).Children(func() {
			ui.Text(func() string { return i18n.T("desktop.installTitle") }).Role(ui.RoleHeading).Level(1).Style(
				s.FontSize(20), s.FontWeight(s.Semibold), s.TextColor(s.Palette.Text),
			)
			ui.Text(func() string { return i18n.T("desktop.installBody") }).Style(
				s.FontSize(13), s.TextColor(s.Palette.TextMuted), s.Wrap(true),
			)
			ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Align(s.Center), s.Wrap(true)).Children(func() {
				ui.Button(func() string { return sig.install.Get() }).Key("setup-install").
					Disabled(func() bool { return sig.busy.Get() }).
					OnClick(runInstall).
					Style(
						s.Height(32), s.Padding(0, 14), s.Radius(6), s.FontSize(13), s.FontWeight(s.Medium),
						s.Background(s.Palette.Accent), s.TextColor(s.Palette.Background), s.BorderWidth(0),
						s.Hover(s.Background(s.Palette.AccentHover)),
					)
				ui.Button(func() string { return i18n.T("desktop.chooseAction") }).Key("setup-choose").
					Disabled(func() bool { return sig.busy.Get() }).
					OnClick(func() {
						go ChooseRoveProgram(mygo.CurrentWindow())
					}).
					Style(
						s.Height(32), s.Padding(0, 8), s.Radius(6), s.FontSize(12),
						s.Background(s.Transparent), s.TextColor(s.Palette.TextMuted),
						s.Hover(s.Background(s.Palette.SurfaceHover), s.TextColor(s.Palette.Text)),
					)
			})
			ui.Text(func() string { return sig.status.Get() }).Role(ui.RoleStatus).Style(
				s.MinHeight(18), s.FontSize(12),
				s.TextColor(func() s.Color {
					if sig.phase.Get() == "failed" {
						return s.Palette.Accent
					}
					return s.Palette.TextMuted
				}),
			)
			ui.Box().Style(
				s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Radius(6),
				s.Background(s.Palette.Surface), s.Padding(10, 12),
			).Children(func() {
				ui.Text(func() string { return sig.output.Get() }).Style(
					s.Font("monospace"), s.FontSize(12), s.TextColor(s.Palette.TextMuted),
					s.Wrap(true),
				)
			})
		})
	}
}

func InstallCommandShown() string {
	_, shown := InstallCommand()
	return shown
}

func finishInstall(sig *setupSignals, deps SetupDeps, ctx *ui.Context, err error) {
	if err != nil {
		log.Printf("[rove-native] install failed: %v", err)
	}
	if ctx == nil {
		return
	}
	ctx.Post(func() {
		sig.busy.Set(false)
		sig.phase.Set("failed")
		msg := i18n.T("desktop.installFailed")
		if err != nil {
			msg = err.Error()
		}
		sig.status.Set(msg)
		sig.install.Set(i18n.T("desktop.tryAgain"))
	})
}

func FailureView(errText string, bridgeURL string) func() {
	errText = Redact(errText)
	return func() {
		exportAll := func() {
			go ExportDiagnostics(nil, bridgeURL, mygo.CurrentWindow())
		}
		ui.Column().Style(
			s.Width(s.Fill), s.Height(s.Fill), s.Align(s.Center), s.Justify(s.Center),
			s.Gap(12), s.Padding(32), s.Background(s.Palette.Background),
		).Children(func() {
			ui.Text(func() string { return i18n.T("desktop.failureTitle") }).Style(
				s.FontSize(18), s.FontWeight(s.Semibold), s.TextColor(s.Palette.Text),
			)
			ui.Text(errText).Style(
				s.Font("monospace"), s.FontSize(12), s.MaxWidth(620), s.TextAlign(s.Center), s.Wrap(true),
				s.TextColor(s.Palette.TextMuted),
			)
			ui.Text(func() string { return i18n.T("desktop.failureHint") }).Style(
				s.FontSize(13), s.MaxWidth(560), s.TextAlign(s.Center), s.Wrap(true),
				s.TextColor(s.Palette.TextMuted),
			)
			ui.Row().Style(s.Gap(8), s.Align(s.Center), s.Wrap(true)).Children(func() {
				ui.Button(func() string { return i18n.T("desktop.retry") }).Key("failure-retry").
					OnClick(func() { mygo.App.Relaunch() }).
					Style(
						s.Height(32), s.Padding(0, 14), s.Radius(6), s.FontSize(13), s.FontWeight(s.Medium),
						s.Background(s.Palette.Accent), s.TextColor(s.Palette.Background), s.BorderWidth(0),
						s.Hover(s.Background(s.Palette.AccentHover)),
					)
				ui.Button(func() string { return i18n.T("desktop.chooseRove") }).Key("failure-choose").
					OnClick(func() { go ChooseRoveProgram(mygo.CurrentWindow()) }).
					Style(
						s.Height(32), s.Padding(0, 12), s.Radius(6), s.FontSize(13),
						s.Background(s.Palette.Surface), s.TextColor(s.Palette.Text),
						s.BorderWidth(1), s.BorderColor(s.Palette.Border),
						s.Hover(s.Background(s.Palette.SurfaceHover)),
					)
				ui.Button(func() string { return i18n.T("desktop.quit") }).Key("failure-quit").
					OnClick(func() { mygo.App.Quit() }).
					Style(
						s.Height(32), s.Padding(0, 12), s.Radius(6), s.FontSize(13),
						s.Background(s.Transparent), s.TextColor(s.Palette.TextMuted),
						s.BorderWidth(1), s.BorderColor(s.Palette.Border),
						s.Hover(s.Background(s.Palette.SurfaceHover)),
					)
			})
			ui.Row().Style(s.Gap(8), s.Align(s.Center), s.Wrap(true)).Children(func() {
				ui.Button(func() string { return i18n.T("desktop.showLog") }).Key("failure-log").
					OnClick(RevealLog).
					Style(
						s.Height(28), s.Padding(0, 10), s.Radius(6), s.FontSize(12),
						s.Background(s.Transparent), s.TextColor(s.Palette.TextMuted),
						s.Hover(s.Background(s.Palette.SurfaceHover), s.TextColor(s.Palette.Text)),
					)
				ui.Button(func() string { return i18n.T("desktop.exportDiagnostics") }).Key("failure-export").
					OnClick(exportAll).
					Style(
						s.Height(28), s.Padding(0, 10), s.Radius(6), s.FontSize(12),
						s.Background(s.Transparent), s.TextColor(s.Palette.TextMuted),
						s.Hover(s.Background(s.Palette.SurfaceHover), s.TextColor(s.Palette.Text)),
					)
			})
			ui.Text(func() string { return LogPath() }).Style(
				s.Font("monospace"), s.FontSize(11), s.TextColor(s.Palette.TextMuted),
				s.MaxWidth(620), s.TextAlign(s.Center), s.Wrap(true),
			)
		})
	}
}

func ExportDiagnostics(app *state.App, bridgeURL string, parent *mygo.Window) {
	stamp := time.Now().UTC().Format("2006-01-02T15-04-05")
	downloads, err := mygo.App.Path(mygo.PathDownloads)
	if err != nil {
		downloads = ""
	}
	defaultPath := filepath.Join(downloads, "rove-diagnostics-"+stamp+".txt")
	path, err := mygo.Dialog.Save(mygo.SaveDialogOptions{
		Parent:      parent,
		Title:       i18n.T("desktop.exportTitle"),
		DefaultPath: defaultPath,
	})
	if err != nil {
		log.Printf("[rove-native] diagnostics save dialog: %v", err)
		return
	}
	if path == "" {
		return
	}
	var b strings.Builder
	fmt.Fprintf(&b, "Rove native %s go %s %s-%s\n", AppVersion, runtime.Version(), runtime.GOOS, runtime.GOARCH)
	fmt.Fprintf(&b, "bridge: %s\n", Redact(bridgeURL))
	if logPath := LogPath(); logPath != "" {
		fmt.Fprintf(&b, "log: %s\n", logPath)
	}
	if parent != nil {
		rect := parent.Bounds()
		fmt.Fprintf(&b, "window: %dx%d at %d,%d focused=%v minimized=%v fullscreen=%v\n",
			int(rect.Width), int(rect.Height), int(rect.X), int(rect.Y), parent.IsFocused(), parent.IsMinimized(), parent.IsFullScreen())
	}
	var ms runtime.MemStats
	runtime.ReadMemStats(&ms)
	fmt.Fprintf(&b, "memory: heap=%dMB sys=%dMB goroutines=%d\n", ms.HeapAlloc>>20, ms.Sys>>20, runtime.NumGoroutine())
	if app != nil {
		conn := app.Conn.Peek()
		fmt.Fprintf(&b, "connection: status=%d failures=%d\n", conn.Status, conn.Failures)
	}
	b.WriteString("\n== desktop.log ==\n")
	b.WriteString(ReadLogTail(256 << 10))
	b.WriteString("\n")
	if err := os.WriteFile(path, []byte(Redact(b.String())), 0o644); err != nil {
		log.Printf("[rove-native] diagnostics write: %v", err)
		mygo.Dialog.Error(i18n.T("desktop.exportFailed"), err.Error())
		return
	}
	log.Printf("[rove-native] diagnostics saved to %s", path)
	_ = mygo.Shell.RevealItem(path)
}
