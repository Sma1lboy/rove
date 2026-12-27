// Package sandbox shows someone else's HTML in a WebView the way rove-web
// does: a trusted host page holds rove-web's artifact frame, and the page
// runs in an opaque-origin iframe with no network, popups, downloads, files
// or way to call Go. artifact-frame.html and space-api.js are copies of
// rove-web's public/artifact-frame.html and SPACE_PAGE_API.
package sandbox

import (
	"context"
	_ "embed"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"github.com/egoist/mygo"
	s "github.com/egoist/mygo/style"
)

//go:embed artifact-frame.html
var frameHTML string

//go:embed host.js
var hostJS string

//go:embed space-api.js
var spaceAPI string

// Said is one message of the page. Rove "page" is the frame's own report;
// "attach" means a space page connected its port and "port" carries what it
// posted there, in Data.
type Said struct {
	Rove    string          `json:"rove"`
	Ready   bool            `json:"ready"`
	Shown   bool            `json:"shown"`
	Refused bool            `json:"refused"`
	Missing bool            `json:"missing"`
	Blocked string          `json:"blocked"`
	Scroll  float64         `json:"scroll"`
	Place   json.RawMessage `json:"place"`
	Data    json.RawMessage `json:"data"`
}

// Doc is a page to run.
type Doc struct {
	HTML   string
	Dark   bool
	Scroll float64
	Place  json.RawMessage
}

var event = mygo.NewEvent[string]("rove-frame")

var (
	bindOnce sync.Once
	mu       sync.Mutex
	pages    = map[*mygo.Page]*Page{}
)

type binding struct{}

func (binding) Say(ctx context.Context, text string) {
	mu.Lock()
	p := pages[mygo.CallerPage(ctx)]
	mu.Unlock()
	if p == nil {
		return
	}
	var said Said
	if json.Unmarshal([]byte(text), &said) != nil {
		return
	}
	p.post(func() {
		if p.view == nil {
			return
		}
		if said.Rove == "host" {
			p.ready = true
			for _, msg := range p.queue {
				_ = event.EmitPage(p.view.Page(), msg)
			}
			p.queue = nil
			return
		}
		p.hear(said)
	})
}

// Page is one sandboxed WebView. Use it on the UI thread.
type Page struct {
	view  *mygo.WebView
	dir   string
	post  func(func())
	hear  func(Said)
	ready bool
	queue []string
}

// New makes a page in win. post runs a function on the UI thread; hear is
// called there.
func New(win *mygo.Window, post func(func()), hear func(Said)) (*Page, error) {
	bindOnce.Do(func() { mygo.BindAs("RoveFrame", binding{}) })
	dir, err := os.MkdirTemp("", "rove-page-")
	if err != nil {
		return nil, err
	}
	if real, err := filepath.EvalSymlinks(dir); err == nil {
		dir = real
	}
	frame, err := json.Marshal(frameHTML)
	if err != nil {
		return nil, err
	}
	doc := `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="frame-src 'none'">` +
		`<style>html,body{margin:0;height:100%;overflow:hidden;background:transparent}iframe{position:absolute;inset:0;width:100%;height:100%;border:0}</style><body><script>` +
		strings.Replace(hostJS, "__FRAME__", string(frame), 1) + `</script>`
	path := filepath.Join(dir, "index.html")
	if err := os.WriteFile(path, []byte(doc), 0o600); err != nil {
		_ = os.RemoveAll(dir)
		return nil, err
	}
	view, err := win.NewWebView(mygo.WebViewOptions{
		Page: mygo.PageOptions{
			RuntimeName:    "__roveHost",
			TrustedOrigins: []string{},
			Session:        mygo.NewEphemeralSession(),
			DevTools:       mygo.DevToolsDisabled,
		},
	})
	if err != nil {
		_ = os.RemoveAll(dir)
		return nil, err
	}
	p := &Page{view: view, dir: dir, post: post, hear: hear}
	page := view.Page()
	page.SetWindowOpenHandler(func(mygo.WindowOpenRequest) *mygo.WindowOptions { return nil })
	page.SetPermissionHandler(func(mygo.PermissionRequest) bool { return false })
	page.OnWillDownload(func(e *mygo.DownloadEvent) { e.PreventDefault() })
	page.OnWillNavigate(func(e *mygo.NavigateEvent) {
		if !strings.HasPrefix(strings.ToLower(e.URL), "about:") {
			e.PreventDefault()
		}
	})
	mu.Lock()
	pages[page] = p
	mu.Unlock()
	if err := page.LoadFile(path); err != nil {
		p.Close()
		return nil, err
	}
	return p, nil
}

// View is the WebView to place in the layout; nil once closed.
func (p *Page) View() *mygo.WebView { return p.view }

// Show runs doc, replacing whatever ran before.
func (p *Page) Show(doc Doc) {
	scheme := "light"
	if doc.Dark {
		scheme = "dark"
	}
	msg := map[string]any{"rove": "page", "html": doc.HTML, "scheme": scheme, "scroll": doc.Scroll}
	if len(doc.Place) > 0 {
		msg["place"] = doc.Place
	}
	p.send(map[string]any{"show": msg})
}

// Still shows html with scripts off.
func (p *Page) Still(html string) { p.send(map[string]any{"still": html}) }

// Post sends msg to the port of a connected space page.
func (p *Page) Post(msg any) { p.send(map[string]any{"port": msg}) }

func (p *Page) send(msg any) {
	if p.view == nil {
		return
	}
	data, err := json.Marshal(msg)
	if err != nil {
		return
	}
	if !p.ready {
		p.queue = append(p.queue, string(data))
		return
	}
	_ = event.EmitPage(p.view.Page(), string(data))
}

// Close destroys the WebView and its directory.
func (p *Page) Close() {
	if p.view == nil {
		return
	}
	mu.Lock()
	delete(pages, p.view.Page())
	mu.Unlock()
	p.view.Destroy()
	p.view = nil
	_ = os.RemoveAll(p.dir)
}

// SpaceDocument is a space's page as rove-web runs it: its theme style and
// the script that hands the page window.rove over a port.
func SpaceDocument(html string, dark bool, paper s.Color) string {
	mode := "light"
	if dark {
		mode = "dark"
	}
	return `<script>(() => {
  const { port1, port2 } = new MessageChannel()
  document.currentScript.remove()
  parent.parent.postMessage({"rove":"space","hello":1}, "*", [port2])
  ;((port) => {` + strings.TrimSpace(spaceAPI) + `
  })(port1)
})()</script><style>:where(html,body){color-scheme:var(--rove-mode,` + mode + `);background:var(--rove-paper,` + hex(paper) + `);color:canvastext}</style>` + html
}

func hex(c s.Color) string {
	const digits = "0123456789abcdef"
	out := []byte{'#'}
	for _, v := range []uint8{c.R, c.G, c.B} {
		out = append(out, digits[v>>4], digits[v&15])
	}
	return string(out)
}
