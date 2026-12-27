package files

import (
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/url"
	"os"
	"path"
	"path/filepath"

	"github.com/egoist/mygo"
)

const (
	mediaMaxBytes  = 256 << 20
	mediaPartBytes = 1 << 20
)

var errMediaChanged = errors.New("the file keeps changing while it is read")

func mediaKind(k fileKind) contentKind {
	switch k {
	case kindVideo:
		return contentVideo
	case kindPDF:
		return contentPDF
	}
	return contentAudio
}

func localMedia(local string, st fs.FileInfo, kind fileKind, known string, size int64, res *contentResult) error {
	res.kind = mediaKind(kind)
	res.rev = fmt.Sprintf("m:%d", st.ModTime().UnixNano())
	res.size = st.Size()
	if known == res.rev && size == res.size {
		res.unchanged = true
		return nil
	}
	res.videoPath = local
	if kind != kindAudio {
		return nil
	}
	dir, err := os.MkdirTemp("", "rove-audio-preview-")
	if err != nil {
		return err
	}
	res.tempDir = dir
	name := filepath.Base(local)
	if err := copyFile(local, filepath.Join(dir, name)); err != nil {
		return err
	}
	res.videoPath, err = audioPage(dir, name)
	return err
}

func copyFile(from, to string) error {
	in, err := os.Open(from)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.OpenFile(to, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return err
	}
	_, err = io.Copy(out, in)
	return errors.Join(err, out.Close())
}

func audioPage(dir, name string) (string, error) {
	page := filepath.Join(dir, "rove-audio.html")
	html := `<!doctype html><meta charset="utf-8"><title>Audio preview</title>
<style>html,body{margin:0;height:100%;display:flex;align-items:center;justify-content:center;background:transparent}audio{width:92%;}</style>
<audio controls src="` + url.PathEscape(name) + `"></audio>`
	return page, os.WriteFile(page, []byte(html), 0o600)
}

// fetchMedia copies a file this machine cannot open (another computer, or
// no local root yet) into a temp dir through the bridge.
func (m *Model) fetchMedia(taskID, p string, kind fileKind, known string, size int64, res *contentResult) error {
	part := func(offset int64, length int) (filePartReply, error) {
		var out filePartReply
		err := m.do("file.part", map[string]any{"taskId": taskID, "path": p, "offset": offset, "length": length}, &out)
		return out, err
	}
	res.kind = mediaKind(kind)
	first, err := part(0, 1)
	if err != nil {
		return err
	}
	res.rev, res.size = first.Version, first.Size
	if known != "" && known == first.Version && size == first.Size {
		res.unchanged = true
		return nil
	}
	if first.Size > mediaMaxBytes {
		res.kind, res.hint = contentHint, hintTooLarge
		return nil
	}
	dir, err := os.MkdirTemp("", "rove-media-preview-")
	if err != nil {
		return err
	}
	res.tempDir = dir
	name := path.Base(p)
	res.videoPath = filepath.Join(dir, name)
	out, err := os.OpenFile(res.videoPath, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return err
	}
	defer out.Close()
	for at := int64(0); at < first.Size; {
		got, err := part(at, mediaPartBytes)
		if err != nil {
			return err
		}
		data, err := base64.StdEncoding.DecodeString(got.Base64)
		if err != nil {
			return err
		}
		if got.Version != first.Version || len(data) == 0 {
			return errMediaChanged
		}
		if _, err := out.Write(data); err != nil {
			return err
		}
		at += int64(len(data))
	}
	if kind == kindAudio {
		res.videoPath, err = audioPage(dir, name)
	}
	return err
}

// openMediaWeb shows a local PDF or audio page in an isolated, untrusted
// WebView: no bridge origin, no scripts, no Go bindings.
func (m *Model) openMediaWeb(local string) (*mygo.WebView, error) {
	m.views.Attach(mygo.CurrentWindow(), nil)
	session, err := mygo.NewSessionWithOptions(mygo.SessionOptions{Ephemeral: true})
	if err != nil {
		return nil, err
	}
	light, dark := "#ffffff", "#111111"
	if m.app != nil {
		pals := m.app.Palettes.Peek()
		light = fmt.Sprintf("#%02x%02x%02x", pals.Light.Paper.R, pals.Light.Paper.G, pals.Light.Paper.B)
		dark = fmt.Sprintf("#%02x%02x%02x", pals.Dark.Paper.R, pals.Dark.Paper.G, pals.Dark.Paper.B)
	}
	v, err := m.views.New(mygo.WebViewOptions{
		BackgroundColor: fmt.Sprintf("light-dark(%s,%s)", light, dark),
		Page: mygo.PageOptions{
			Session:   session,
			DevTools:  mygo.DevToolsDisabled,
			Untrusted: true,
			Autoplay:  mygo.AutoplayAllow,
		},
	})
	if err != nil {
		return nil, err
	}
	if err := v.Page().LoadFile(local); err != nil {
		m.views.Destroy(v)
		return nil, err
	}
	return v, nil
}
