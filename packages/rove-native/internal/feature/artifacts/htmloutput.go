package artifacts

import (
	"encoding/json"
	"math"
	"slices"
	"strings"

	"github.com/egoist/mygo"
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/editorui"
	"rove-native/internal/pagebundle"
	"rove-native/internal/pagebundle/sandbox"
	"rove-native/internal/state"
)

const (
	outputFirstHeight  = 160
	outputStaticHeight = 288
	outputMostHeight   = 720
	outputHeightKey    = "output-height"
)

type placeOf struct {
	scroll float64
	place  json.RawMessage
}

// ponytail: places live as long as the app; rove-web keeps them in localStorage.
type placeStore struct {
	keys []string
	at   map[string]placeOf
}

var places = &placeStore{at: map[string]placeOf{}}

func (p *placeStore) get(key string) placeOf { return p.at[key] }

func (p *placeStore) set(key string, v placeOf) {
	if _, ok := p.at[key]; !ok {
		p.keys = append(p.keys, key)
		if len(p.keys) > 50 {
			delete(p.at, p.keys[0])
			p.keys = p.keys[1:]
		}
	}
	p.at[key] = v
}

func outputPage(html string, setups []string, ink string) string {
	style := `<style>
:where(html, body) { margin: 0; background: transparent; }
:where(body) { color: ` + ink + `; font: 13px/1.45 system-ui, sans-serif; }
:where(table) { border: 0; border-collapse: collapse; font-variant-numeric: tabular-nums; }
:where(th, td) { border: 0; padding: 4px 10px; text-align: right; vertical-align: top; }
:where(thead) { border-bottom: 1px solid color-mix(in srgb, currentColor 35%, transparent); }
:where(tbody tr:nth-child(even)) { background: color-mix(in srgb, currentColor 5%, transparent); }
:where(img, svg) { max-width: 100%; }
:where(pre) { margin: 0; }
</style>`
	report := `<script>(() => {
  const root = document.documentElement
  const tell = () => {
    const height = root.scrollHeight > innerHeight ? root.scrollHeight : Math.ceil(root.getBoundingClientRect().height)
    parent.postMessage({ rove: "page", scroll: 0, place: { "` + outputHeightKey + `": [height, 0] } }, "*")
  }
  new ResizeObserver(tell).observe(root)
  addEventListener("load", tell)
})()</script>`
	return style + report + strings.Join(setups, "") + `<div style="overflow-x:auto">` + html + `</div>`
}

func saidHeight(place json.RawMessage) (float32, bool) {
	var said map[string][]float64
	if json.Unmarshal(place, &said) != nil || len(said[outputHeightKey]) == 0 {
		return 0, false
	}
	h := said[outputHeightKey][0]
	if h < 0 {
		return 0, false
	}
	return float32(min(math.Ceil(h), outputMostHeight)), true
}

// htmlOutput holds one notebook HTML output, whose page lives only while it is
// near the view, as rove-web mounts them.
func htmlOutput(app *state.App, html string, setups []string) {
	height := ui.NewSignal(float32(outputFirstHeight))
	box := ui.Column().Style(s.Width(s.Fill), s.NoShrink(true))
	near := box.InView(ui.InViewOptions{Margin: s.Edges{Top: 1500, Bottom: 1500}})
	box.Children(func() {
		ui.Show(near.Get, func() { livePage(app, html, setups, height) }, func() {
			ui.Box().Style(s.Width(s.Fill), s.Height(func() float32 { return height.Get() }))
		})
	})
}

// livePage runs the output in its own sandboxed page.
func livePage(app *state.App, html string, setups []string, height *ui.Signal[float32]) {
	win := mygo.CurrentWindow()
	if win == nil {
		editorui.NoteLine(app, func() string { return tr("notebook.htmlOutput") })
		return
	}
	off := ui.NewSignal(false)
	blocked := ui.NewSignalFunc([]string(nil), slices.Equal)
	var page *sandbox.Page
	show := func() {
		pal := app.Palette.Peek()
		mode := "light"
		if pal.Dark {
			mode = "dark"
		}
		if off.Peek() {
			page.Still(pagebundle.HTMLDocument(outputPage(html, nil, "canvastext"), mode, pagebundle.HTMLPolicy))
			height.Set(outputStaticHeight)
			return
		}
		ink := cssColor(pal.Ink)
		page.Show(sandbox.Doc{HTML: pagebundle.HTMLDocument(outputPage(html, setups, ink), mode, ""), Dark: pal.Dark})
	}
	page, err := sandbox.New(win, func(fn func()) { postToUI(app, fn) }, func(said sandbox.Said) {
		switch {
		case said.Rove != "page":
		case said.Refused || said.Missing:
			if !off.Peek() {
				off.Set(true)
				show()
			}
		case said.Blocked != "":
			if cur := blocked.Peek(); len(cur) < maxBlocked && !slices.Contains(cur, said.Blocked) {
				blocked.Set(append(slices.Clone(cur), said.Blocked))
			}
		case said.Place != nil:
			if h, ok := saidHeight(said.Place); ok {
				height.Set(h)
			}
		}
	})
	if err != nil {
		editorui.NoteLine(app, func() string { return tr("notebook.htmlOutput") })
		return
	}
	ui.OnCleanup(page.Close)
	ui.WatchFunc(func() bool { return app.Palette.Get().Dark }, func(_, _ bool) { show() }, nil)
	show()
	ui.WebView(page.View()).Style(s.Width(s.Fill), s.Height(func() float32 { return height.Get() }))
	ui.Show(off.Get, func() {
		editorui.NoteLine(app, func() string { return tr("artifact.scriptsOff") })
	}, func() {})
	ui.Show(func() bool { return len(blocked.Get()) > 0 }, func() {
		editorui.NoteLine(app, func() string {
			list := blocked.Get()
			files := strings.Join(list[:min(len(list), namesShown)], ", ")
			if rest := len(list) - namesShown; rest > 0 {
				files += " +" + itoa(rest)
			}
			return fill(tr("artifact.notLoaded"), "files", files)
		})
	}, func() {})
}

func cssColor(c s.Color) string {
	return "rgb(" + itoa(int(c.R)) + "," + itoa(int(c.G)) + "," + itoa(int(c.B)) + ")"
}
