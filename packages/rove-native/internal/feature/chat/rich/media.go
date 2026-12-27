package rich

import (
	"context"
	"encoding/base64"
	"errors"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"
)

const (
	thumbSide   = 640
	fullSide    = 4096
	maxDownload = 20 << 20
)

// mediaView is a picture as it stands: loading while src is nil and it has
// not failed.
type mediaView struct {
	src    *ui.Bitmap
	w, h   float32
	failed bool
}

type mediaKey struct {
	taskID, path string
	side         int
}

func remote(path string) bool {
	lower := strings.ToLower(path)
	return strings.HasPrefix(lower, "http://") || strings.HasPrefix(lower, "https://")
}

// media reads a picture once per size and keeps it.
func (v *View) picture(taskID, path string, side int) *ui.Signal[mediaView] {
	key := mediaKey{taskID, path, side}
	sig := v.media[key]
	if sig == nil {
		sig = ui.NewSignalFunc(mediaView{}, nil)
		v.media[key] = sig
		go v.load(key, sig)
	}
	return sig
}

func (v *View) retry(key mediaKey) {
	if sig := v.media[key]; sig != nil {
		sig.Set(mediaView{})
		go v.load(key, sig)
	}
}

// reconnected reads again what failed while the link was down.
func (v *View) reconnected() {
	for key, sig := range v.media {
		if sig.Peek().failed {
			v.retry(key)
		}
	}
}

func (v *View) load(key mediaKey, sig *ui.Signal[mediaView]) {
	data, err := v.read(key.taskID, key.path)
	got := mediaView{failed: true}
	if err == nil {
		if bmp, err := ui.DecodeBitmapScaled(data, key.side); err == nil {
			if w, h := ui.ImageSize(bmp); w > 0 && h > 0 {
				got = mediaView{src: bmp, w: w, h: h}
			}
		}
	}
	v.env.Post(func() { sig.Set(got) })
}

func (v *View) read(taskID, path string) ([]byte, error) {
	if remote(path) {
		return download(path)
	}
	var reply struct {
		Base64 string `json:"base64"`
	}
	op := "file.read"
	if strings.Contains(path, "/.rove/attachments/") {
		op = "attachment.get"
	}
	if err := v.request(op, map[string]any{"taskId": taskID, "path": path}, &reply); err != nil {
		return nil, err
	}
	return base64.StdEncoding.DecodeString(reply.Base64)
}

// download fetches a picture from the web, sending no referrer. Only a click
// on the picture's placeholder gets here.
func download(url string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, errors.New(res.Status)
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, maxDownload+1))
	if err == nil && len(data) > maxDownload {
		err = errors.New("image too large")
	}
	return data, err
}
