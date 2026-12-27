package rich

import (
	_ "embed"
	"encoding/json"
	"html"
	"net/url"
	"strings"

	"github.com/egoist/mygo"
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/markdown"

	"rove-native/internal/kit"
	"rove-native/internal/theme"
)

// widget_frame.html is rove-web's public/widget-frame.html, byte for byte.
//
//go:embed widget_frame.html
var widgetFrame string

const widgetMaxHeight = 640

type widgetSaid struct {
	height int
	label  string
	text   string
	failed bool
}

// hostPage wraps the frame as rove-web does: in an iframe that may only run
// scripts, so its origin is opaque. The page around it is untrusted, has no
// network and no bridge, and reports through its title.
func hostPage() string {
	return `<!doctype html><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; worker-src blob:; base-uri 'none'; form-action 'none'">
<style>html,body{margin:0;background:transparent;overflow:hidden}iframe{display:block;width:100%;height:100vh;border:0}</style>
<iframe sandbox="allow-scripts" referrerpolicy="no-referrer" srcdoc="` + html.EscapeString(widgetFrame) + `"></iframe>
<script>
const frame = document.querySelector("iframe")
let ready = false, last = null, n = 0
window.roveSet = (data) => {
  // An iframe whose colour scheme differs from its page's is painted white.
  document.documentElement.style.colorScheme = data.scheme
  last = data
  if (ready) frame.contentWindow.postMessage(data, "*")
}
addEventListener("message", (event) => {
  const data = event.data
  if (event.source !== frame.contentWindow || !data || data.rove !== "widget") return
  if (data.ready) { ready = true; if (last) window.roveSet(last) }
  document.title = "rove:" + (++n) + ":" + encodeURIComponent(JSON.stringify(data))
})
</script>`
}

func parseSaid(title string) (said widgetSaid, ready, ok bool) {
	parts := strings.SplitN(title, ":", 3)
	if len(parts) != 3 || parts[0] != "rove" {
		return said, false, false
	}
	raw, err := url.PathUnescape(parts[2])
	if err != nil {
		return said, false, false
	}
	var msg struct {
		Ready  bool    `json:"ready"`
		Height float64 `json:"height"`
		Send   *struct {
			Label string `json:"label"`
			Text  string `json:"text"`
		} `json:"send"`
		Failed string `json:"failed"`
	}
	if json.Unmarshal([]byte(raw), &msg) != nil {
		return said, false, false
	}
	cut := func(text string, n int) string {
		r := []rune(strings.TrimSpace(text))
		return string(r[:min(len(r), n)])
	}
	said.height = int(max(0, min(widgetMaxHeight, msg.Height)))
	said.failed = msg.Failed != ""
	if msg.Send != nil {
		said.label, said.text = cut(msg.Send.Label, 60), cut(msg.Send.Text, 2000)
		if said.label == "" || said.text == "" {
			said.label, said.text = "", ""
		}
	}
	return said, msg.Ready, true
}

func (v *View) newWidget() (*mygo.WebView, error) {
	v.webs.Attach(mygo.CurrentWindow(), nil)
	if v.session == nil {
		session, err := mygo.NewSessionWithOptions(mygo.SessionOptions{Ephemeral: true})
		if err != nil {
			return nil, err
		}
		v.session = session
	}
	web, err := v.webs.New(mygo.WebViewOptions{
		Transparent:       true,
		ScrollToContainer: true,
		Page:              mygo.PageOptions{Session: v.session, DevTools: mygo.DevToolsDisabled, Untrusted: true},
	})
	if err != nil {
		return nil, err
	}
	web.Page().SetPermissionHandler(func(mygo.PermissionRequest) bool { return false })
	web.Page().OnWillNavigate(func(e *mygo.NavigateEvent) { e.PreventDefault() })
	return web, nil
}

// widgetData is what the frame draws: the source and rove's look.
func (v *View) widgetData(source string, done bool) string {
	p := v.env.App.Palette.Peek()
	sz := theme.Type(func() float64 { return v.env.App.Prefs.Peek().UIFontSize })
	hex := func(c s.Color) string {
		const digits = "0123456789abcdef"
		out := []byte{'#'}
		for _, b := range []uint8{c.R, c.G, c.B} {
			out = append(out, digits[b>>4], digits[b&15])
		}
		return string(out)
	}
	px := func(f func() float32) string {
		raw, _ := json.Marshal(f())
		return string(raw) + "px"
	}
	scheme := "light"
	if p.Dark {
		scheme = "dark"
	}
	raw, _ := json.Marshal(map[string]any{"rove": "widget", "html": source, "done": done, "scheme": scheme, "theme": map[string]string{
		"paper": hex(p.Paper), "inset": hex(p.Inset), "line": hex(p.Line), "ink": hex(p.Ink), "subtle": hex(p.Subtle), "accent": hex(p.Accent),
		"radius-sm": "6px", "sans": "-apple-system, system-ui, sans-serif", "fs-meta": px(sz.Meta), "fs-body": px(sz.Body), "fs-title": px(sz.Title),
	}})
	return string(raw)
}

func (v *View) widgetCard(turn Turn, b *markdown.CodeBlockView) {
	said := ui.NewSignal(widgetSaid{})
	ready := ui.NewSignal(false)
	source := ui.NewMemo(func() string { return widgetSource(b.Code(), b.Open()) })
	web, err := v.newWidget()
	if err == nil {
		ui.OnCleanup(func() { v.webs.Destroy(web) })
		page := web.Page()
		loaded := false
		var latest string
		tell := func() {
			if loaded && latest != "" {
				script := "window.roveSet(" + latest + ")"
				go func() { _, _ = page.Eval(script) }()
			}
		}
		page.OnDidFinishLoad(func() { v.env.Post(func() { loaded = true; tell() }) })
		page.OnPageTitleUpdated(func(e *mygo.TitleEvent) {
			got, isReady, ok := parseSaid(e.Title)
			v.env.Post(func() {
				switch {
				case !ok:
				case isReady:
					ready.Set(true)
				default:
					said.Set(got)
				}
			})
		})
		ui.Watch(func() [2]any { return [2]any{source.Get(), !b.Open()} }, func(now, _ [2]any) {
			src, done := now[0].(string), now[1].(bool)
			if src != "" {
				latest = v.widgetData(src, done)
				tell()
			}
		})
		page.LoadHTML(hostPage(), "")
	}
	v.frame("widget", func() {
		if err != nil {
			v.note(label("chatrich.cardWidgetUnserved"))
		} else {
			ui.WebView(web).Label(label("chatrich.cardWidget")).Style(s.Width(s.Fill), s.Height(func() float32 {
				return float32(max(1, said.Get().height))
			}))
		}
		ui.Dynamic(func() {
			if b.Open() {
				return
			}
			if source.Get() == "" {
				v.badCard("widget", b.Code())
				return
			}
			now := said.Get()
			if now.failed {
				v.note(label("chatrich.cardWidgetFailed"))
			}
			if now.text == "" || v.host(turn.TaskID) == nil {
				return
			}
			st := v.stateFor(turn, b)
			asked := st.asked.Get() == now.text
			ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.Wrap(true)).Children(func() {
				kit.Button(v.env.App, kit.ButtonProps{Key: "chat-card-widget-send", Tone: kit.Primary, Disabled: func() bool { return asked }, Label: func() string {
					if asked {
						return label("chatrich.cardWidgetSent")()
					}
					return now.label
				}, OnClick: func() {
					if st.asked.Peek() == now.text {
						return
					}
					st.asked.Set(now.text)
					v.env.SendText(turn.TaskID, turn.TabID, now.text, func(err error) {
						if err != nil {
							st.asked.Set("")
						}
					})
				}})
				ui.Text(now.text).Style(s.Grow(1), s.Width(160), s.MinWidth(0), s.MaxLines(2), s.Wrap(true), s.FontSize(v.size().Meta), s.TextColor(v.color(subtle)))
			})
		})
	})
}
