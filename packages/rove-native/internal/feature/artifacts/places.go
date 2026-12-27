package artifacts

import (
	"github.com/egoist/mygo/ui"
)

// keepScroll gives a scroll container that opens where the file was left, kept in
// the places the page previews use.
func keepScroll(key string) *ui.ScrollState {
	st := ui.NewScrollState()
	if at := places.get(key).scroll; at > 0 {
		st.ScrollTo(0, float32(at))
	}
	ui.Watch(st.Y, func(y, was float32) {
		// The first run reads 0 before the content is laid out.
		if y != 0 || was != 0 {
			places.set(key, placeOf{scroll: float64(y)})
		}
	})
	return st
}

func fileKey(taskID, path string) string { return taskID + "\x00" + path }

// remember keeps the newest max entries of a per-file map.
func remember[V any](m map[string]V, order *[]string, max int, key string, v V) {
	if _, ok := m[key]; !ok {
		*order = append(*order, key)
		if len(*order) > max {
			delete(m, (*order)[0])
			*order = (*order)[1:]
		}
	}
	m[key] = v
}
