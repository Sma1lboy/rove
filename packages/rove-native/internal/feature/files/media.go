package files

import (
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strings"

	"github.com/egoist/mygo"
)

var errNoWindow = errors.New("preview needs an open window")

// openMediaWeb creates an isolated, untrusted WebView for a local PDF or
// audio file: no bridge origin, no scripts, no Go bindings. Audio is wrapped
// in a static HTML page next to a temporary copy so the file URL stays inside
// the read-access directory given to loadFileURL.
func (m *Model) openMediaWeb(local string, kind contentKind) (*mygo.WebView, string, error) {
	win := mygo.CurrentWindow()
	if win == nil {
		return nil, "", errNoWindow
	}
	m.views.Attach(win, nil)
	session, err := mygo.NewSessionWithOptions(mygo.SessionOptions{Ephemeral: true})
	if err != nil {
		return nil, "", err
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
		return nil, "", err
	}
	if kind == contentPDF {
		if err := v.Page().LoadFile(local); err != nil {
			m.views.Destroy(v)
			return nil, "", err
		}
		return v, "", nil
	}
	dir, err := os.MkdirTemp("", "rove-audio-preview-")
	if err != nil {
		m.views.Destroy(v)
		return nil, "", err
	}
	name := filepath.Base(local)
	data, err := os.ReadFile(local)
	if err == nil {
		err = os.WriteFile(filepath.Join(dir, name), data, 0o600)
	}
	if err != nil {
		m.views.Destroy(v)
		_ = os.RemoveAll(dir)
		return nil, "", err
	}
	page := filepath.Join(dir, "index.html")
	html := `<!doctype html><meta charset="utf-8"><title>Audio preview</title>
<style>html,body{margin:0;height:100%;display:flex;align-items:center;justify-content:center;background:transparent}audio{width:92%;}</style>
<audio controls src="` + url.PathEscape(name) + `"></audio>`
	if err := os.WriteFile(page, []byte(strings.TrimSpace(html)), 0o600); err != nil {
		m.views.Destroy(v)
		_ = os.RemoveAll(dir)
		return nil, "", err
	}
	if err := v.Page().LoadFile(page); err != nil {
		m.views.Destroy(v)
		_ = os.RemoveAll(dir)
		return nil, "", err
	}
	return v, dir, nil
}
