package desktop

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"image/png"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/plugins/permissionflow"
	"github.com/egoist/mygo/transfer"

	"rove-native/internal/attach"
	"rove-native/internal/feature"
	"rove-native/internal/feature/terminal"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

const (
	snapshotMaxEdge = 2000
	snapshotSound   = "/System/Library/Components/CoreAudio.component/Contents/SharedSupport/SystemSounds/system/Grab.aif"
)

type snapshotWindow struct {
	WindowID  int    `json:"windowId"`
	App       string `json:"app"`
	BundleID  string `json:"bundleId"`
	Title     string `json:"title"`
	Text      string `json:"text"`
	Truncated bool   `json:"textTruncated"`
}

var snapshotTarget struct {
	app      *state.App
	composer feature.ComposerHandle
	show     func()
}

var notSlug = regexp.MustCompile(`[^a-z0-9]+`)

func slug(name string) string {
	out := strings.Trim(notSlug.ReplaceAllString(strings.ToLower(name), "-"), "-")
	return out[:min(len(out), 40)]
}

func (w snapshotWindow) stem() string {
	if name := slug(w.App); name != "" {
		return name
	}
	if name := slug(w.BundleID[strings.LastIndex(w.BundleID, ".")+1:]); name != "" {
		return name
	}
	return "window"
}

func (w snapshotWindow) notes(at time.Time) string {
	if w.Text == "" {
		return ""
	}
	var b strings.Builder
	b.WriteString("# " + w.App)
	if w.Title != "" {
		b.WriteString(" — " + w.Title)
	}
	b.WriteString("\n\nApp: " + w.App)
	if w.BundleID != "" {
		b.WriteString(" (" + w.BundleID + ")")
	}
	b.WriteString("\n")
	if w.Title != "" {
		b.WriteString("Window: " + w.Title + "\n")
	}
	truncated := ""
	if w.Truncated {
		truncated = "; truncated"
	}
	fmt.Fprintf(&b, "Captured: %s\n\nAccessibility tree of the window (role: text, indented by depth%s):\n\n```\n%s\n```\n",
		at.UTC().Format("2006-01-02T15:04:05.000Z"), truncated, strings.TrimRight(w.Text, " \n\t"))
	return b.String()
}

func grabWindow(id int) ([]byte, error) {
	dir, err := os.MkdirTemp("", "rove-snapshot-")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(dir)
	out := filepath.Join(dir, "window.png")
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	if err := exec.CommandContext(ctx, "/usr/sbin/screencapture", "-l", strconv.Itoa(id), "-o", "-x", "-t", "png", out).Run(); err != nil {
		return nil, err
	}
	data, err := os.ReadFile(out)
	if err != nil {
		return nil, err
	}
	config, err := png.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		return nil, errors.New("macOS returned an empty screenshot")
	}
	if max(config.Width, config.Height) <= snapshotMaxEdge {
		return data, nil
	}
	if err := exec.CommandContext(ctx, "/usr/bin/sips", "-Z", strconv.Itoa(snapshotMaxEdge), out).Run(); err != nil {
		return nil, err
	}
	return os.ReadFile(out)
}

func takeSnapshot(w snapshotWindow) {
	if LoadSnapshotSettings().Sound {
		go func() { _ = exec.Command("/usr/bin/afplay", snapshotSound).Run() }()
	}
	image, err := grabWindow(w.WindowID)
	if err != nil {
		log.Printf("snapshot failed: %v", err)
		key := "desktop.snapshotFailedCapture"
		if !permissionflow.Allowed(permissionflow.ScreenRecording) {
			key = "desktop.snapshotFailedScreen"
		}
		toastSnapshot("error", i18n.Peek(key))
		return
	}
	notes := w.notes(time.Now())
	log.Printf("snapshot: %s (%d bytes, %d chars of text)", w.App, len(image), len(notes))
	app := snapshotTarget.app
	app.Post(func() {
		taskID, composer := app.Selected.Peek(), snapshotTarget.composer
		if taskID == "" || !composerShows(taskID) {
			files := []terminal.File{{Name: "snapshot-" + w.stem() + ".png", Mime: "image/png", Data: image}}
			if notes != "" {
				files = append(files, terminal.File{Name: "snapshot-" + w.stem() + ".md", Mime: "text/markdown", Data: []byte(notes)})
			}
			if taskID != "" && terminal.PasteFiles(app, taskID, files, func() { copySnapshot(w.App, image, notes) }) {
				snapshotTarget.show()
				return
			}
			copySnapshot(w.App, image, notes)
			return
		}
		tabID := app.BootTab(taskID)
		snapshotTarget.show()
		go attachSnapshot(app, composer, taskID, tabID, w.App, "snapshot-"+w.stem(), image, notes)
	})
}

func attachSnapshot(app *state.App, composer feature.ComposerHandle, taskID, tabID, appName, stem string, image []byte, notes string) {
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	put := func(name, mime string, data []byte) bool {
		path, kind, err := attach.Put(ctx, app.Client.Request, taskID, name, mime, data)
		if err != nil {
			log.Printf("snapshot attach: %v", err)
			app.Post(func() { copySnapshot(appName, image, notes) })
			return false
		}
		app.Post(func() {
			composer.AddAttachmentForTab(taskID, tabID, feature.Attachment{Name: name, Path: path, Kind: kind})
		})
		return true
	}
	if put(stem+".png", "image/png", image) && notes != "" {
		put(stem+".md", "text/markdown", []byte(notes))
	}
}

func composerShows(taskID string) bool {
	h := snapshotTarget.composer
	return h.AddAttachmentForTab != nil && h.TaskID != nil && h.TaskID() == taskID
}

func copySnapshot(appName string, image []byte, notes string) {
	reps := []transfer.Representation{transfer.Bytes(transfer.PNG, image)}
	if notes != "" {
		reps = append(reps, transfer.Bytes(transfer.Text, []byte(notes)))
	}
	if err := mygo.Clipboard.Write(transfer.New(transfer.NewItem(reps...))); err != nil {
		log.Printf("snapshot clipboard: %v", err)
		return
	}
	snapshotTarget.show()
	toastSnapshot("", strings.ReplaceAll(i18n.Peek("desktop.snapshotCopied"), "{app}", appName))
}

func toastSnapshot(kind, message string) {
	app := snapshotTarget.app
	app.Post(func() { kit.Toast(frameContext, kind, message) })
}
