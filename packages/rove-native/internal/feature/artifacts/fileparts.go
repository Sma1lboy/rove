package artifacts

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"strings"
	"time"

	"rove-native/internal/bridge"
	"rove-native/internal/state"
)

var partBytes int64 = 1024 * 1024

const (
	firstBytes  = 32 * 1024 * 1024
	mostBytes   = 400 * 1024 * 1024
	maxRestarts = 2
)

type filePartReply struct {
	Path    string `json:"path"`
	Mime    string `json:"mime"`
	Size    int64  `json:"size"`
	Offset  int64  `json:"offset"`
	Version string `json:"version"`
	Base64  string `json:"base64"`
}

type fileReadReply struct {
	Path    string `json:"path"`
	Size    int64  `json:"size"`
	Version string `json:"version"`
	Base64  string `json:"base64"`
}

type fileParts struct {
	bytes   []byte
	mime    string
	size    int64
	version string
	whole   bool
}

var request = func(app *state.App, ctx context.Context, op string, args any, out any) error {
	return app.Client.Request(ctx, op, args, out)
}

func doRequest(app *state.App, op string, args any, out any) error {
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	return request(app, ctx, op, args, out)
}

func readFileParts(app *state.App, taskID, path string, maxBytes int64, alive func() bool, onProgress func(read, total int64)) (*fileParts, error) {
	for restarts := 0; ; restarts++ {
		parts, err := readPartsOnce(app, taskID, path, maxBytes, alive, onProgress)
		if err != nil {
			return nil, err
		}
		if parts != nil {
			return parts, nil
		}
		if restarts == maxRestarts {
			return nil, errors.New("the file keeps changing while it is read")
		}
		if alive != nil && !alive() {
			return nil, context.Canceled
		}
	}
}

func readPartsOnce(app *state.App, taskID, path string, maxBytes int64, alive func() bool, onProgress func(read, total int64)) (*fileParts, error) {
	ask := func(offset, length int64) (*filePartReply, error) {
		if alive != nil && !alive() {
			return nil, context.Canceled
		}
		if length > partBytes {
			length = partBytes
		}
		if length < 1 {
			length = 1
		}
		var part filePartReply
		err := doRequest(app, "file.part", map[string]any{
			"taskId": taskID, "path": path, "offset": offset, "length": length,
		}, &part)
		if err != nil {
			return nil, err
		}
		return &part, nil
	}
	firstLen := partBytes
	if maxBytes < firstLen {
		firstLen = maxBytes
	}
	first, err := ask(0, firstLen)
	if err != nil {
		return nil, err
	}
	n := first.Size
	if maxBytes < n {
		n = maxBytes
	}
	if n < 0 {
		n = 0
	}
	out := make([]byte, n)
	var at int64
	part := first
	for {
		chunk, err := base64.StdEncoding.DecodeString(part.Base64)
		if err != nil {
			return nil, fmt.Errorf("bad file part: %w", err)
		}
		if part.Version != first.Version || (len(chunk) == 0 && at < n) {
			return nil, nil
		}
		copy(out[at:], chunk)
		at += int64(len(chunk))
		if onProgress != nil {
			onProgress(at, n)
		}
		if at >= n {
			return &fileParts{bytes: out, mime: first.Mime, size: first.Size, version: first.Version, whole: at >= first.Size}, nil
		}
		nextLen := partBytes
		if remain := n - at; remain < nextLen {
			nextLen = remain
		}
		part, err = ask(at, nextLen)
		if err != nil {
			return nil, err
		}
	}
}

func probeVersion(app *state.App, taskID, path string) (version string, size int64, err error) {
	var part filePartReply
	err = doRequest(app, "file.part", map[string]any{
		"taskId": taskID, "path": path, "offset": 0, "length": 1,
	}, &part)
	if err != nil {
		return "", 0, err
	}
	return part.Version, part.Size, nil
}

func readWholeFile(app *state.App, taskID, path string) (*fileReadReply, error) {
	var reply fileReadReply
	err := doRequest(app, "file.read", map[string]any{"taskId": taskID, "path": path}, &reply)
	if err != nil {
		return nil, err
	}
	return &reply, nil
}

func sizeText(bytes int64) string {
	if bytes < 1048576 {
		kb := (bytes + 1023) / 1024
		return fmt.Sprintf("%d KB", kb)
	}
	return fmt.Sprintf("%.1f MB", float64(bytes)/1048576)
}

func isFileError(err error) bool {
	var api *bridge.APIError
	if errors.As(err, &api) {
		switch api.Code {
		case "TOO_LARGE", "NOT_PREVIEWABLE", "NOT_FOUND":
			return true
		}
	}
	return false
}

func partsUnsupported(err error) bool {
	var api *bridge.APIError
	if errors.As(err, &api) {
		return api.Code == "UNKNOWN_OP" || api.Code == "UNKNOWN_VERB"
	}
	return false
}

func readFailure(err error) string {
	if partsUnsupported(err) {
		return tr("artifact.oldRove")
	}
	var api *bridge.APIError
	if errors.As(err, &api) {
		switch api.Code {
		case "TOO_LARGE":
			size := "5 MB+"
			if api.Message != "" {
				if i := strings.Index(api.Message, "("); i >= 0 {
					size = strings.TrimSuffix(api.Message[i+1:], ")")
				}
			}
			return fill(tr("artifact.tooLarge"), "size", size)
		case "NOT_PREVIEWABLE":
			return tr("artifact.notPreviewable")
		case "NOT_FOUND":
			return tr("artifact.gone")
		}
	}
	msg := err.Error()
	if api != nil && api.Message != "" {
		msg = api.Message
	}
	return fill(tr("artifact.failed"), "error", msg)
}
