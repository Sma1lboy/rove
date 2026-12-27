package attach

import (
	"context"
	"encoding/base64"
	"errors"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/egoist/mygo/transfer"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
)

const (
	MaxBytes  = 500 << 20
	PartBytes = 1 << 20
)

var ErrTooLarge = errors.New("attachment too large")

type Request func(context.Context, string, any, any) error

func Mime(name string, data []byte) string {
	known := func(t string) string {
		if i := strings.IndexByte(t, ';'); i >= 0 {
			t = strings.TrimSpace(t[:i])
		}
		switch t {
		case "image/png", "image/jpeg", "image/gif", "image/webp", "application/pdf":
			return t
		}
		return ""
	}
	if t := known(mime.TypeByExtension(filepath.Ext(name))); t != "" {
		return t
	}
	if len(data) > 0 {
		return known(http.DetectContentType(data))
	}
	return ""
}

func ReadFile(path string) ([]byte, error) {
	info, err := os.Stat(path)
	if err != nil {
		return nil, err
	}
	if info.Size() > MaxBytes {
		return nil, ErrTooLarge
	}
	return os.ReadFile(path)
}

func Clipboard() ([]byte, []string) {
	cur := ui.Current()
	if cur == nil {
		return nil, nil
	}
	clip := cur.Clipboard()
	formats := clip.Formats()
	// Rich text that also carries a picture pastes as text, as in rove-web.
	rich := slices.Contains(formats, transfer.Text) &&
		(slices.Contains(formats, transfer.HTML) || slices.Contains(formats, transfer.Format("text/rtf")))
	if slices.Contains(formats, transfer.FileList) {
		data := clip.Data(transfer.FileList, transfer.URIList)
		if paths, err := data.Files(); err == nil && len(paths) > 0 && !(rich && allImages(paths)) {
			return nil, paths
		}
	}
	if !rich && slices.Contains(formats, transfer.PNG) {
		data := clip.Data(transfer.PNG)
		if b, err := data.Read(transfer.PNG); err == nil && len(b) > 0 {
			return b, nil
		}
	}
	return nil, nil
}

func Put(ctx context.Context, req Request, taskID, name, mimeType string, data []byte, progress ...func(percent int)) (string, string, error) {
	if len(data) > MaxBytes {
		return "", "", ErrTooLarge
	}
	kindOf := func(kind string) string {
		if kind == "" {
			return "file"
		}
		return kind
	}
	call := func(op string, args map[string]any, out any) error {
		for tries := 0; ; tries++ {
			err := req(ctx, op, args, out)
			if err == nil {
				return nil
			}
			var apiErr *bridge.APIError
			if !errors.As(err, &apiErr) || apiErr.Code != "NOT_CONNECTED" || tries >= 3 {
				return err
			}
		}
	}
	baseArgs := func() map[string]any {
		args := map[string]any{"name": name, "mime": mimeType}
		if taskID != "" {
			args["task"] = taskID
		}
		return args
	}
	if len(data) <= PartBytes {
		args := baseArgs()
		args["data"] = base64.StdEncoding.EncodeToString(data)
		var reply struct {
			Path string `json:"path"`
			Kind string `json:"kind"`
		}
		if err := call("attachment.put", args, &reply); err != nil {
			return "", "", err
		}
		if reply.Path == "" {
			return "", "", errors.New("attachment.put returned no path")
		}
		return reply.Path, kindOf(reply.Kind), nil
	}
	upload := ""
	for offset := 0; offset < len(data); {
		end := min(offset+PartBytes, len(data))
		args := baseArgs()
		args["offset"] = offset
		args["data"] = base64.StdEncoding.EncodeToString(data[offset:end])
		args["done"] = end == len(data)
		if upload != "" {
			args["upload"] = upload
		}
		var reply struct {
			Upload string `json:"upload"`
			Path   string `json:"path"`
			Kind   string `json:"kind"`
		}
		if err := call("attachment.part", args, &reply); err != nil {
			var apiErr *bridge.APIError
			landed := upload != "" && end < len(data) && errors.As(err, &apiErr) && strings.Contains(apiErr.Message, "stands at "+itoa(end)+",")
			if !landed {
				return "", "", err
			}
			reply.Upload = upload
		}
		if reply.Path != "" {
			return reply.Path, kindOf(reply.Kind), nil
		}
		upload = reply.Upload
		offset = end
		for _, report := range progress {
			report(offset * 100 / len(data))
		}
	}
	return "", "", errors.New("upload did not finish")
}

func Label(path string, index int) string {
	lower := strings.ToLower(path)
	switch {
	case strings.HasSuffix(lower, ".pdf"):
		return "pdf[" + itoa(index) + "]"
	case strings.HasSuffix(lower, ".png"), strings.HasSuffix(lower, ".jpg"), strings.HasSuffix(lower, ".jpeg"), strings.HasSuffix(lower, ".gif"), strings.HasSuffix(lower, ".webp"):
		return "images[" + itoa(index) + "]"
	}
	return "files[" + itoa(index) + "]"
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	var buf [20]byte
	i := len(buf)
	neg := n < 0
	if neg {
		n = -n
	}
	for n > 0 {
		i--
		buf[i] = byte('0' + n%10)
		n /= 10
	}
	if neg {
		i--
		buf[i] = '-'
	}
	return string(buf[i:])
}

func allImages(paths []string) bool {
	for _, p := range paths {
		if !strings.HasPrefix(Mime(p, nil), "image/") {
			return false
		}
	}
	return true
}
