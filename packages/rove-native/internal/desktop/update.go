package desktop

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo"

	"rove-native/internal/i18n"
)

const (
	releaseURL   = "https://api.github.com/repos/Sma1lboy/rove/releases/tags/desktop"
	uploadSlack  = time.Hour
	updateEvery  = 6 * time.Hour
	skippedFile  = "skipped-update.txt"
	updateLimit  = 4 << 20
	updateExpiry = 30 * time.Second
)

var builtAt string

var updateAsking sync.Mutex

type releaseAsset struct {
	Name    string    `json:"name"`
	Updated time.Time `json:"updated_at"`
	URL     string    `json:"browser_download_url"`
}

func findUpdate() (*releaseAsset, error) {
	built, err := time.Parse(time.RFC3339, builtAt)
	if err != nil {
		return nil, nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), updateExpiry)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, releaseURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("GitHub answered %d", res.StatusCode)
	}
	var body struct {
		Assets []releaseAsset `json:"assets"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(nil, res.Body, updateLimit)).Decode(&body); err != nil {
		return nil, err
	}
	arch := "x64"
	if runtime.GOARCH == "arm64" {
		arch = "arm64"
	}
	name := "Rove-native-mac-" + arch + ".dmg"
	for _, asset := range body.Assets {
		if asset.Name != name {
			continue
		}
		if asset.Updated.Sub(built) > uploadSlack && strings.HasPrefix(asset.URL, "https://github.com/") {
			return &asset, nil
		}
		return nil, nil
	}
	return nil, fmt.Errorf("the release has no %s", name)
}

func CheckForUpdate(parent *mygo.Window, asked bool) {
	if asked {
		updateAsking.Lock()
	} else if !updateAsking.TryLock() {
		return
	}
	defer updateAsking.Unlock()
	say := func(message, detail string, buttons ...string) int {
		return Alert(mygo.MessageOptions{Parent: parent, Message: message, Detail: detail, Buttons: buttons, CancelButton: len(buttons) - 1})
	}
	update, err := findUpdate()
	switch {
	case err != nil:
		log.Printf("update check: %v", err)
		if asked {
			say(i18n.Peek("desktop.updateFailed"), err.Error(), i18n.Peek("desktop.ok"))
		}
	case update == nil:
		if asked {
			say(i18n.Peek("desktop.upToDate"), "", i18n.Peek("desktop.ok"))
		}
	default:
		stamp := update.Updated.Format(time.RFC3339)
		if !asked && readUserFile(skippedFile) == stamp {
			return
		}
		detail := strings.ReplaceAll(i18n.Peek("desktop.updateDetail"), "{date}", update.Updated.Local().Format("2006-01-02"))
		if say(i18n.Peek("desktop.updateAvailable"), detail, i18n.Peek("desktop.download"), i18n.Peek("desktop.later")) == 0 {
			openExternal(update.URL)
		} else if !NoFocus() {
			_ = writeUserFile(skippedFile, stamp)
		}
	}
}

func WatchUpdates(window func() *mygo.Window) {
	if builtAt == "" {
		return
	}
	go func() {
		for {
			CheckForUpdate(window(), false)
			time.Sleep(updateEvery)
		}
	}()
}
