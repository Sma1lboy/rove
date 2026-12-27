package usage

import (
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/state"
	"rove-native/internal/theme"
)

// Slot is the one quota line the sidebar foot shows.
type Slot struct {
	Vendor, Name, Via string
	Accounts          int
	Window            WindowView
}

// QuotaSlot picks the engine's vendor, or the first with a window, at its tightest window.
func QuotaSlot(rows []QuotaUsage, engine, show string) (Slot, bool) {
	var pick *QuotaUsage
	for i := range rows {
		if len(rows[i].Windows) == 0 {
			continue
		}
		if rows[i].Vendor == engine {
			pick = &rows[i]
			break
		}
		if pick == nil {
			pick = &rows[i]
		}
	}
	if pick == nil {
		return Slot{}, false
	}
	tight := pick.Windows[0]
	for _, w := range pick.Windows[1:] {
		if w.Percent > tight.Percent {
			tight = w
		}
	}
	views, _ := dedupeWindows([]QuotaWindow{tight}, float64(time.Now().UnixMilli()), show)
	name := pick.Name
	if name == "" {
		name = pick.Vendor
	}
	return Slot{Vendor: pick.Vendor, Name: name, Via: pick.Via, Accounts: max(len(pick.Accounts), 1), Window: views[0]}, true
}

func Groups(rows []QuotaUsage, show string) []GroupView {
	return quotaGroups(rows, float64(time.Now().UnixMilli()), show)
}

func AccountName(r AccountView, masked bool) string { return accountName(r, masked) }

func AccountTags(r AccountView) string { return accountTags(r, false) }

func Track(app *state.App, win WindowView, height float32) ui.Element {
	return usageTrack(app, win).Style(s.Height(height))
}

// ToneColor is the colour of a percent figure in the given tone.
func ToneColor(pal theme.Palette, tone string) s.Color { return quotaToneColor(pal, tone, true) }
