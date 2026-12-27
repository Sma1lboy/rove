// Package rich draws what a chat message holds besides plain text: markdown,
// the rove-* cards, attached and linked images, and the image viewer.
package rich

import (
	"errors"
	"net"
	neturl "net/url"
	"regexp"
	"strings"
	"time"

	"github.com/egoist/mygo"
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/markdown"
	"github.com/egoist/mygo/ui/markdown/parser"

	"rove-native/internal/feature"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
	"rove-native/internal/webview"
)

// Env is what the chat gives the view. SendText runs done on the UI thread
// with a non-nil error when the text was neither delivered nor queued.
type Env struct {
	App      *state.App
	Post     func(func())
	SendText func(taskID, tabID, text string, done func(error))
	// Slides lists the pictures of a session in reading order.
	Slides func(taskID string) []feature.Attachment
	// OpenFile shows the file a reply linked to by its absolute path.
	OpenFile func(path string)
	// OpenLocal shows a page served on this computer; false sends it outside.
	OpenLocal func(url string) bool
}

const liveKey = "live"

// NewTurn is the reply still being written.
func NewTurn(taskID, tabID string) Turn { return Turn{Key: liveKey, TaskID: taskID, TabID: tabID} }

// Turn says whose reply is drawn. Open reports that the owner has said
// nothing since, which keeps a location card answerable.
type Turn struct {
	Key, TaskID, TabID string
	Open               func() bool
}

type View struct {
	env     Env
	theme   *markdown.Theme
	media   map[mediaKey]*ui.Signal[mediaView]
	cards   map[string]*cardState
	hosts   map[string]*cardHost
	allowed map[string]bool
	gallery galleryState
	webs    webview.Host
	session *mygo.Session
}

func New(env Env) *View {
	v := &View{
		env:     env,
		media:   map[mediaKey]*ui.Signal[mediaView]{},
		cards:   map[string]*cardState{},
		hosts:   map[string]*cardHost{},
		allowed: map[string]bool{},
		gallery: newGallery(),
	}
	if env.App.Client != nil {
		env.App.Client.OnOpen(func() { env.Post(v.reconnected) })
	}
	return v
}

// Apply takes the palettes and sizes the next views are drawn with.
func (v *View) Apply(p theme.Palettes, sz theme.TypeScale) { v.theme = markdownTheme(p, sz) }

// Reply draws an assistant message, which may still be coming in.
func (v *View) Reply(turn Turn, text *ui.Signal[string], done *ui.Signal[bool]) {
	markdown.Stream(func() string { return leftAlign(text.Get()) }, done, v.options(&turn))
}

// Live draws the text of a turn that is still being written.
func (v *View) Live(turn Turn, src func() string) {
	markdown.Stream(func() string { return leftAlign(src()) }, func() bool { return false }, v.options(&turn))
}

// User draws what the owner wrote: markdown without cards.
func (v *View) User(text *ui.Signal[string], done *ui.Signal[bool]) {
	markdown.Stream(func() string { return leftAlign(text.Get()) }, done, v.options(nil))
}

// Text draws markdown outside a message.
func (v *View) Text(src func() string) {
	markdown.View(func() string { return leftAlign(src()) }, v.options(nil))
}

// options are per view so that a card knows the message it is in. A nil turn
// draws markdown without cards, as inside a card.
func (v *View) options(turn *Turn) *markdown.Options {
	o := &markdown.Options{
		Theme:              v.theme,
		PreserveLineBreaks: true,
		OnLink:             v.openLink,
		CodeBlock: func(b *markdown.CodeBlockView) {
			if turn != nil {
				if kind := cardKind(b.Language); kind != "" {
					v.card(*turn, b, kind)
					return
				}
				if strings.HasPrefix(b.Language, "rove-") && b.Open() && pendingCard(b.Language) {
					ui.Dynamic(func() {
						if b.Code() != "" || !b.Open() {
							v.codeBlock(b)
						}
					})
					return
				}
			}
			v.codeBlock(b)
		},
	}
	if turn != nil {
		o.Block = func(d *parser.Document, i int) bool { return v.imageBlock(turn.TaskID, d, i) }
		// A picture among words is drawn by the parser's view; one from the
		// web waits for a click, so it shows as its description there.
		o.LoadImage = func(dest string) (ui.ImageSource, error) {
			path := imagePath(dest, true)
			if path == "" || remote(path) {
				return nil, errors.New("not loaded")
			}
			data, err := v.read(turn.TaskID, path)
			if err != nil {
				return nil, err
			}
			return ui.DecodeBitmapScaled(data, thumbSide)
		}
	}
	return o
}

// openLink reports true for links the view must not hand to the browser.
func (v *View) openLink(url string) bool {
	lower := strings.ToLower(url)
	if local := localAddress(url); local != "" && v.env.OpenLocal != nil && v.env.OpenLocal(local) {
		return true
	}
	for _, scheme := range []string{"http://", "https://", "mailto:", "#"} {
		if strings.HasPrefix(lower, scheme) {
			return false
		}
	}
	for _, p := range []string{"rove://session/", "rove://bot/"} {
		if id, ok := strings.CutPrefix(url, p); ok {
			v.env.App.Select(id)
		}
	}
	if path, ok := linkedFile(url); ok && v.env.OpenFile != nil {
		v.env.OpenFile(path)
	}
	return true
}

// localAddress is url when it points at this computer, else "". It follows
// rove-web's browser-url.ts.
func localAddress(raw string) string {
	u, err := neturl.Parse(raw)
	if err != nil || u.Scheme != "http" && u.Scheme != "https" {
		return ""
	}
	host := strings.ToLower(u.Hostname())
	if host == "0.0.0.0" || host == "::" {
		host = "localhost"
		if port := u.Port(); port != "" {
			u.Host = net.JoinHostPort(host, port)
		} else {
			u.Host = host
		}
	}
	ip := net.ParseIP(host)
	if host != "localhost" && !strings.HasSuffix(host, ".localhost") && (ip == nil || !ip.IsLoopback()) {
		return ""
	}
	return u.String()
}

// linkedFile reads the absolute path out of a link, without its line or query.
func linkedFile(link string) (string, bool) {
	link, _ = strings.CutPrefix(link, "rove://file/")
	link, _, _ = strings.Cut(link, "#")
	link, _, _ = strings.Cut(link, "?")
	if path, err := neturl.PathUnescape(link); err == nil {
		link = path
	}
	return lineSuffix.ReplaceAllString(link, ""), strings.HasPrefix(link, "/") && !strings.HasPrefix(link, "//")
}

var lineSuffix = regexp.MustCompile(`(:\d+){1,2}$`)

func (v *View) pal() theme.Palette { return v.env.App.Palette.Get() }

func (v *View) color(pick func(theme.Palette) s.Color) func() s.Color {
	return func() s.Color { return pick(v.pal()) }
}

func (v *View) size() theme.TypeScale { return kit.Type(v.env.App) }

func (v *View) request(op string, args any, out any) error {
	return kit.Call(v.env.App, 15*time.Second, op, args, out)
}

func ink(p theme.Palette) s.Color        { return p.Ink }
func muted(p theme.Palette) s.Color      { return p.Muted }
func subtle(p theme.Palette) s.Color     { return p.Subtle }
func paper(p theme.Palette) s.Color      { return p.Paper }
func inset(p theme.Palette) s.Color      { return p.Inset }
func line(p theme.Palette) s.Color       { return p.Line }
func errorColor(p theme.Palette) s.Color { return p.Error }
func accent(p theme.Palette) s.Color     { return p.Accent }
