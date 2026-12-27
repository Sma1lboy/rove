// Package linkbadge shows a pasted web address as its page's name inside a
// text field, and puts the address back before the text is sent.
package linkbadge

import (
	"context"
	"encoding/json"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/state"
)

const (
	mark     = "\u2063"
	glyph    = "↗\u00a0"
	labelMax = 32
)

var (
	token = regexp.MustCompile(mark + glyph + "([^" + mark + "\n]*)" + mark)
	web   = regexp.MustCompile(`^https?://\S+$`)

	mu    sync.Mutex
	links = map[string]string{}
	// Drafts outlive the app, so the addresses behind them have to as well.
	file   string
	loaded bool
)

// Badges serves one text field.
type Badges struct {
	app   *state.App
	draft *ui.Signal[string]
}

func New(app *state.App, draft *ui.Signal[string]) *Badges {
	mu.Lock()
	defer mu.Unlock()
	if !loaded && app != nil && app.StateDir != "" {
		loaded = true
		file = filepath.Join(app.StateDir, "link-badges.json")
		if data, err := os.ReadFile(file); err == nil {
			_ = json.Unmarshal(data, &links)
		}
	}
	return &Badges{app: app, draft: draft}
}

// Expand puts the addresses back where the badges stand.
func Expand(text string) string {
	mu.Lock()
	defer mu.Unlock()
	text = token.ReplaceAllStringFunc(text, func(t string) string {
		label := token.FindStringSubmatch(t)[1]
		if address, ok := links[label]; ok {
			return address
		}
		return label
	})
	return strings.ReplaceAll(text, mark, "")
}

// claim names address so no other address already has the name.
func claim(name, address string) string {
	mu.Lock()
	defer mu.Unlock()
	r := []rune(strings.Join(strings.Fields(strings.ReplaceAll(name, mark, "")), " "))
	if len(r) > labelMax {
		r = append(r[:labelMax-1], '…')
	}
	label := string(r)
	for n := 2; links[label] != "" && links[label] != address; n++ {
		label = string(r) + " " + strconv.Itoa(n)
	}
	links[label] = address
	if file != "" {
		if data, err := json.Marshal(links); err == nil {
			_ = os.WriteFile(file, data, 0o600)
		}
	}
	return label
}

func piece(label string) string { return mark + glyph + label + mark }

// Paste takes a paste that is one web address. Call it from ta's OnPaste.
func (b *Badges) Paste(ta *ui.TextAreaElement, text string) bool {
	address := strings.TrimSpace(text)
	u, err := url.Parse(address)
	if !web.MatchString(address) || err != nil {
		return false
	}
	label := claim(u.Host+strings.TrimSuffix(u.Path, "/"), address)
	start, end := ta.TextSelection()
	ta.ReplaceText(start, end, piece(label))
	at := start + utf8.RuneCountInString(piece(label))
	ta.SetTextSelection(at, at)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply struct {
			Title string `json:"title"`
		}
		if b.app.Client.Request(ctx, "link.preview", map[string]any{"url": address}, &reply) != nil || reply.Title == "" {
			return
		}
		b.app.Post(func() {
			now := b.draft.Peek()
			if strings.Contains(now, piece(label)) {
				b.draft.Set(strings.Replace(now, piece(label), piece(claim(reply.Title, address)), 1))
			}
		})
	}()
	return true
}

// Key removes a whole badge on Backspace or Delete. Call it from OnTextKey.
func (b *Badges) Key(ta *ui.TextAreaElement, k ui.TextKey) bool {
	if k.Key != ui.KeyBackspace && k.Key != ui.KeyDelete || k.Mods != 0 {
		return false
	}
	start, end := ta.TextSelection()
	if start != end {
		return false
	}
	for _, r := range spans(b.draft.Peek()) {
		if k.Key == ui.KeyBackspace && start > r[0] && start <= r[1] || k.Key == ui.KeyDelete && start >= r[0] && start < r[1] {
			ta.ReplaceText(r[0], r[1], "")
			return true
		}
	}
	return false
}

// spans are the badges' places in draft, counted in runes.
func spans(draft string) [][2]int {
	var out [][2]int
	for _, m := range token.FindAllStringIndex(draft, -1) {
		start := utf8.RuneCountInString(draft[:m[0]])
		out = append(out, [2]int{start, start + utf8.RuneCountInString(draft[m[0]:m[1]])})
	}
	return out
}

// Ranges draws the badges: give it to ta.TextRanges.
func (b *Badges) Ranges(draft string) []ui.TextRange {
	var out []ui.TextRange
	pal := b.app.Palette.Get()
	for _, r := range spans(draft) {
		out = append(out, ui.TextRange{Start: r[0], End: r[1], Color: pal.Accent, Background: pal.AccentSoft, Radius: 4, PaddingX: 3})
	}
	return out
}
