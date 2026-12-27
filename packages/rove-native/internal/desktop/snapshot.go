package desktop

import (
	"bufio"
	"context"
	"encoding/json"
	"log"
	"os"
	"os/exec"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo/plugins/permissionflow"
)

const snapshotFile = "snapshot.json"

var SnapshotModifiers = []string{"shift", "control", "option", "command"}

type SnapshotSettings struct {
	Enabled     bool   `json:"enabled"`
	Modifier    string `json:"modifier"`
	IncludeText bool   `json:"includeText"`
	Sound       bool   `json:"sound"`
}

var snapshotHelper struct {
	sync.Mutex
	cancel context.CancelFunc
}

func LoadSnapshotSettings() SnapshotSettings {
	settings := SnapshotSettings{Modifier: "shift", IncludeText: true, Sound: true}
	_ = json.Unmarshal([]byte(readUserFile(snapshotFile)), &settings)
	if !slices.Contains(SnapshotModifiers, settings.Modifier) {
		settings.Modifier = "shift"
	}
	return settings
}

func snapshotHelperPath() string {
	if own := os.Getenv("ROVE_NATIVE_SNAPSHOT_HELPER"); own != "" {
		return own
	}
	return resource("rove-snapshot")
}

func SnapshotAvailable() bool { return snapshotHelperPath() != "" }

func SaveSnapshotSettings(next SnapshotSettings) {
	before := LoadSnapshotSettings()
	data, err := json.Marshal(next)
	if err != nil || writeUserFile(snapshotFile, string(data)+"\n") != nil {
		return
	}
	askedForText := next.Enabled && next.IncludeText && !(before.Enabled && before.IncludeText)
	if askedForText && !NoFocus() {
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
			defer cancel()
			_, _ = permissionflow.Request(ctx, permissionflow.Accessibility)
		}()
	}
	startSnapshotHelper()
}

func startSnapshotHelper() {
	snapshotHelper.Lock()
	defer snapshotHelper.Unlock()
	if snapshotHelper.cancel != nil {
		snapshotHelper.cancel()
		snapshotHelper.cancel = nil
	}
	settings, path := LoadSnapshotSettings(), snapshotHelperPath()
	if !settings.Enabled || path == "" {
		return
	}
	ctx, cancel := context.WithCancel(context.Background())
	snapshotHelper.cancel = cancel
	text := "0"
	if settings.IncludeText {
		text = "1"
	}
	go func() {
		for ctx.Err() == nil {
			err := runSnapshotHelper(ctx, path, "watch", settings.Modifier, strconv.Itoa(os.Getpid()), text)
			if ctx.Err() != nil {
				return
			}
			log.Printf("snapshot helper exited (%v); restarting in 2s", err)
			select {
			case <-ctx.Done():
			case <-time.After(2 * time.Second):
			}
		}
	}()
}

func runSnapshotHelper(ctx context.Context, path string, args ...string) error {
	cmd := exec.CommandContext(ctx, path, args...)
	out, err := cmd.StdoutPipe()
	if err != nil {
		return err
	}
	var stderr strings.Builder
	cmd.Stderr = &stderr
	if err := cmd.Start(); err != nil {
		return err
	}
	lines := bufio.NewScanner(out)
	lines.Buffer(make([]byte, 64<<10), 16<<20)
	var busy sync.Mutex
	for lines.Scan() {
		var window snapshotWindow
		if json.Unmarshal(lines.Bytes(), &window) != nil || window.WindowID == 0 {
			continue
		}
		if busy.TryLock() {
			go func() {
				defer busy.Unlock()
				takeSnapshot(window)
			}()
		}
	}
	err = cmd.Wait()
	if message := strings.TrimSpace(stderr.String()); message != "" {
		log.Printf("snapshot helper: %s", message)
	}
	return err
}

func stopSnapshotHelper() {
	snapshotHelper.Lock()
	defer snapshotHelper.Unlock()
	if snapshotHelper.cancel != nil {
		snapshotHelper.cancel()
	}
}
