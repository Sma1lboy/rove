package files

import (
	"encoding/base64"
	"fmt"
	"strings"

	"github.com/egoist/mygo/ui"

	_ "golang.org/x/image/bmp"
	_ "golang.org/x/image/webp"

	"rove-native/internal/i18n"
)

type fileKind int

const (
	kindText fileKind = iota
	kindMarkdown
	kindImage
	kindSVG
	kindVideo
	kindPDF
	kindAudio
)

func extOf(p string) string {
	name := p
	if i := strings.LastIndexByte(name, '/'); i >= 0 {
		name = name[i+1:]
	}
	if i := strings.LastIndexByte(name, '.'); i >= 0 {
		return strings.ToLower(name[i+1:])
	}
	return ""
}

func kindOf(p string) fileKind {
	switch extOf(p) {
	case "md", "markdown":
		return kindMarkdown
	case "svg":
		return kindSVG
	case "png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "tif", "tiff", "avif", "heic", "heif":
		return kindImage
	case "mp4", "mov", "m4v":
		return kindVideo
	case "pdf":
		return kindPDF
	case "mp3", "m4a", "wav", "aac", "flac", "ogg", "opus", "aiff":
		return kindAudio
	default:
		return kindText
	}
}

type hintKind int

const (
	hintNone hintKind = iota
	hintBinary
	hintTooLarge
	hintEncoding
	hintGone
)

func hintText(h hintKind) string {
	switch h {
	case hintBinary:
		return i18n.T("files.binary")
	case hintTooLarge:
		return i18n.T("files.tooLarge")
	case hintEncoding:
		return i18n.T("files.encoding")
	case hintGone:
		return i18n.T("files.gone")
	default:
		return i18n.T("files.noContent")
	}
}

type imageFileReply struct {
	Path    string `json:"path"`
	Mime    string `json:"mime"`
	Size    int64  `json:"size"`
	Version string `json:"version"`
	Base64  string `json:"base64"`
}

type imageResult struct {
	src     ui.ImageSource
	w, h    int
	size    int64
	version string
}

func (m *Model) loadImage(taskID, p string) (imageResult, bool, error) {
	var out imageResult
	var reply imageFileReply
	if err := m.do("file.read", map[string]any{"taskId": taskID, "path": p}, &reply); err != nil {
		return out, false, err
	}
	data, err := base64.StdEncoding.DecodeString(reply.Base64)
	if err != nil {
		return out, false, err
	}
	out.size = reply.Size
	out.version = reply.Version
	src, w, h, derr := decodeImage(p, data)
	if derr != nil {
		return out, true, nil
	}
	out.src, out.w, out.h = src, w, h
	return out, false, nil
}

func decodeImage(p string, data []byte) (ui.ImageSource, int, int, error) {
	if kindOf(p) == kindSVG {
		svg, err := ui.ParseSVG(data)
		if err != nil {
			return nil, 0, 0, err
		}
		return svg, 0, 0, nil
	}
	bmp, err := ui.DecodeBitmap(data)
	if err != nil {
		return nil, 0, 0, err
	}
	w, h := ui.ImageSize(bmp)
	return bmp, int(w), int(h), nil
}

func prettySize(n int64) string {
	switch {
	case n < 1024:
		return fmt.Sprintf("%d B", n)
	case n < 1024*1024:
		return fmt.Sprintf("%.1f KB", float64(n)/1024)
	default:
		return fmt.Sprintf("%.1f MB", float64(n)/(1024*1024))
	}
}
