package settings

import (
	"slices"
	"strings"

	"github.com/egoist/mygo/ui"

	keymap "rove-native/internal/keys"
)

const prefixKeyID = "prefix.key"

var recordSlots = map[string][]string{
	"sidebar.goto":       {"top (double-tap)", "bottom"},
	"sidebar.nav":        {"down", "up"},
	"files.nav":          {"down", "up"},
	"diff.review.cursor": {"down", "up"},
	"sidebar.search.nav": {"down", "up"},
	"files.search.nav":   {"down", "up"},
	"files.hierarchy":    {"collapse", "expand"},
	"files.tab":          {"previous tab", "next tab"},
}

type recording struct {
	id          string
	got         []string
	prefixArmed bool
}

type keyNotice struct{ id, text string }

func (k *keysState) record(id string) {
	k.notice.Set(keyNotice{})
	k.rec.Set(recording{id: id})
}

func (k *keysState) cancelRecord(id string) {
	if k.rec.Peek().id == id {
		k.rec.Set(recording{})
	}
}

func (k *keysState) stroke(ev ui.KeyEvent) {
	now := k.rec.Peek()
	plain := keymap.ChordCandidates(0, ev.Key)
	if now.id == "" || len(plain) == 0 {
		return
	}
	if ev.Mods&ui.Shift != 0 && ev.Mods&(ui.Ctrl|ui.Alt|ui.Super) != 0 && len([]rune(plain[0])) == 1 {
		return
	}
	candidates := keymap.ChordCandidates(ev.Mods, ev.Key)
	chord := candidates[0]
	if slices.Contains(candidates, "escape") {
		k.rec.Set(recording{})
		return
	}
	mode, keys := "prefix", []string{chord}
	if !now.prefixArmed {
		var prefixes []string
		if now.id != prefixKeyID {
			prefixes = k.data.Peek().Prefix.FirstStrokes
		}
		if len(now.got) == 0 && slices.ContainsFunc(prefixes, func(p string) bool { return slices.Contains(candidates, p) }) {
			k.rec.Set(recording{id: now.id, prefixArmed: true})
			return
		}
		got := append(slices.Clone(now.got), chord)
		if len(got) < max(1, len(recordSlots[now.id])) {
			k.rec.Set(recording{id: now.id, got: got})
			return
		}
		mode, keys = "direct", got
		if now.id != prefixKeyID {
			for i, c := range keys {
				if rest, ok := strings.CutPrefix(c, "cmd+"); ok && rest != "c" && rest != "q" {
					keys[i] = "ctrl+" + rest
				}
			}
		}
	}
	k.rec.Set(recording{})
	k.set(now.id, map[string]any{mode: keys})
}

func (k *keysState) prompt(prefixName string) string {
	now := k.rec.Get()
	if now.prefixArmed {
		return tf("settings.keys.recordingPrefix", "prefix", prefixName)
	}
	if slots := recordSlots[now.id]; len(now.got) < len(slots) {
		return tf("settings.keys.recordingSlot", "slot", slots[len(now.got)])
	}
	return tr("settings.keys.recording")()
}
