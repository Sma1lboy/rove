package toolcard

import (
	"fmt"
	"hash/fnv"
	"strconv"
	"sync"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/editor"

	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type cardKey struct {
	app  *state.App
	task string
	call string
}

type textCache struct {
	sig   string
	state *editor.State
	pal   theme.Palette
}

type diffCache struct {
	sig   string
	state *editor.DiffState
	pal   theme.Palette
}

type cardState struct {
	open  *ui.Signal[bool]
	font  float32
	texts map[string]*textCache
	diffs map[string]*diffCache
}

var (
	cardsMu sync.Mutex
	cards   = map[cardKey]*cardState{}
)

func cardFor(app *state.App, call string) *cardState {
	key := cardKey{app: app, task: app.Selected.Peek(), call: call}
	cardsMu.Lock()
	cs := cards[key]
	if cs == nil {
		cs = &cardState{open: ui.NewSignal(false), font: typeScale(app).Mono()}
		cards[key] = cs
	}
	cardsMu.Unlock()
	if !cs.open.Peek() {
		cs.clear()
	}
	return cs
}

func (cs *cardState) clear() {
	cs.texts = nil
	cs.diffs = nil
}

func detailBg(p theme.Palette) s.Color {
	return p.Inset
}

func sigOf(parts ...string) string {
	h := fnv.New64a()
	total := 0
	for _, part := range parts {
		total += len(part)
		_, _ = h.Write([]byte(part))
		_, _ = h.Write([]byte{0})
	}
	return strconv.FormatUint(h.Sum64(), 16) + ":" + strconv.Itoa(total)
}

type textOpts struct {
	Text        string
	LineNumbers editor.LineNumbers
	Label       string
}

func textFor(cs *cardState, slot string, p theme.Palette, o textOpts) *editor.State {
	sig := sigOf(o.Text, fmt.Sprint(o.LineNumbers), o.Label)
	if cs.texts == nil {
		cs.texts = map[string]*textCache{}
	}
	bg := detailBg(p)
	if c := cs.texts[slot]; c != nil && c.sig == sig {
		if c.pal != p {
			c.pal = p
			c.state.Theme = editorTheme(p, bg, p.Muted)
			c.state.Refresh()
		}
		return c.state
	}
	st := &editor.State{
		Buffer:         editor.NewBuffer(o.Text),
		Font:           editor.Font{Size: cs.font},
		LineHeight:     1.45,
		ReadOnly:       true,
		FitContent:     true,
		SoftWrap:       true,
		LineNumbers:    o.LineNumbers,
		NoScrollbars:   true,
		NoFolding:      true,
		NoIndentGuides: true,
		NoActiveLine:   true,
		NoStickyScroll: true,
		Label:          o.Label,
		Theme:          editorTheme(p, bg, p.Muted),
	}
	cs.texts[slot] = &textCache{sig: sig, state: st, pal: p}
	return st
}

func specSig(spec diffSpec) string {
	patch := ""
	if spec.Patch != nil {
		patch = fmt.Sprintf("%+v", *spec.Patch)
	}
	return sigOf(spec.Path, spec.Old, spec.New, spec.Caption, spec.CutRange, patch)
}

func diffFor(cs *cardState, slot string, p theme.Palette, spec diffSpec) *editor.DiffState {
	sig := specSig(spec)
	if cs.diffs == nil {
		cs.diffs = map[string]*diffCache{}
	}
	if c := cs.diffs[slot]; c != nil && c.sig == sig {
		if c.pal != p {
			c.pal = p
			setDiffStyle(c.state, p, detailBg(p))
			c.state.Refresh()
		}
		return c.state
	}
	d := buildDiffState(spec, p, detailBg(p), cs.font)
	cs.diffs[slot] = &diffCache{sig: sig, state: d, pal: p}
	return d
}

func applyPalette(cs *cardState, p theme.Palette) {
	bg := detailBg(p)
	for _, c := range cs.texts {
		c.pal = p
		c.state.Theme = editorTheme(p, bg, p.Muted)
		c.state.Refresh()
	}
	for _, c := range cs.diffs {
		c.pal = p
		setDiffStyle(c.state, p, bg)
		c.state.Refresh()
	}
}
