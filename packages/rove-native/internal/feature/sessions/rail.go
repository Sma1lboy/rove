package sessions

import (
	"slices"
	"sync"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/keys"
	"rove-native/internal/state"
)

const ggWindow = 600 * time.Millisecond

// rail is the sidebar's keyboard, search, pick and drag state; one per mounted View.
type rail struct {
	app    *state.App
	reg    *feature.Registry
	ctx    *ui.Context
	a      *actions
	items  func() []Item
	base   func() []Item
	list   *ui.ListElement[Item, string]
	change func(SortMode, GroupMode)

	canNewSession bool

	searching *ui.Signal[bool]
	query     *ui.Signal[string]
	cursor    *ui.Signal[string]
	keyed     *ui.Signal[bool]
	moving    *ui.Signal[bool]
	picked    *ui.Set[string]
	anchor    string
	drag      *ui.Signal[dragState]
	pins      *ui.Signal[[]string]
	gAt       time.Time
}

var rails sync.Map

func railFor(app *state.App) *rail {
	if v, ok := rails.Load(app); ok {
		return v.(*rail)
	}
	return nil
}

func (r *rail) stops() []Item {
	return slices.DeleteFunc(slices.Clone(r.items()), func(it Item) bool { return it.Kind == KindGroup })
}

func stopIndex(stops []Item, key string) int {
	return slices.IndexFunc(stops, func(it Item) bool { return it.Key == key })
}

// at is the cursor's position: where it was left, else the open session, else the first row.
func (r *rail) at(stops []Item) int {
	if i := stopIndex(stops, r.cursor.Peek()); i >= 0 {
		return i
	}
	if i := stopIndex(stops, "t:"+r.app.Selected.Peek()); i >= 0 {
		return i
	}
	return 0
}

func (r *rail) moveTo(stops []Item, to int) {
	if len(stops) == 0 {
		return
	}
	key := stops[min(max(to, 0), len(stops)-1)].Key
	r.cursor.Set(key)
	r.scrollTo(key)
}

func (r *rail) scrollTo(key string) {
	if i := slices.IndexFunc(r.items(), func(it Item) bool { return it.Key == key }); i >= 0 && r.list != nil {
		r.list.ScrollTo(i, 0)
	}
}

func (r *rail) ringed(key string) bool {
	if !r.keyed.Get() || keys.For(r.app) == nil || keys.For(r.app).SurfaceSignal().Get() != keys.SurfaceSidebar {
		return false
	}
	cursor := r.cursor.Get()
	if cursor == "" {
		cursor = "t:" + r.app.Selected.Get()
	}
	return cursor == key
}

func (r *rail) open(it Item) {
	switch it.Kind {
	case KindTask:
		r.app.Select(it.ID)
	case KindPane:
		if paneSelect != nil {
			paneSelect(r.app, r.reg, it.TaskID, it.TabID, it.LeafID)
		}
	}
}
