package sessions

import (
	"cmp"
	"encoding/json"
	"fmt"
	"maps"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"sort"
	"sync"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
)

type recapChange struct {
	TaskID string
	Label  string
	TabID  string
	Group  string
	Reason string
	At     float64
}

type recapStore struct {
	mu       sync.Mutex
	loaded   bool
	previous map[string]bool
	saved    string
}

var recaps sync.Map

var recapGroups = []string{"blocked", "pending", "completed"}

func recapGroup(stateName string) string {
	switch stateName {
	case "turn_complete", "done":
		return "completed"
	case "permission_needed", "decision_needed", "report_missing":
		return "pending"
	case "dead", "error", "rate_limited":
		return "blocked"
	}
	return ""
}

func recapStoreFor(app *state.App) *recapStore {
	if v, ok := recaps.Load(app); ok {
		return v.(*recapStore)
	}
	st := &recapStore{}
	actual, _ := recaps.LoadOrStore(app, st)
	return actual.(*recapStore)
}

func recapPath(app *state.App) string {
	if app.StateDir == "" {
		return ""
	}
	return filepath.Join(app.StateDir, "recap.json")
}

func (st *recapStore) load(app *state.App) {
	st.mu.Lock()
	defer st.mu.Unlock()
	if st.loaded {
		return
	}
	st.loaded = true
	st.previous, st.saved = nil, ""
	path := recapPath(app)
	if path == "" {
		return
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return
	}
	var saved map[string]string
	if json.Unmarshal(raw, &saved) != nil {
		return
	}
	st.saved = saved["all"]
	if st.saved == "" {
		return
	}
	st.previous = map[string]bool{}
	for _, key := range decodeRecapKeys(st.saved) {
		st.previous[key] = true
	}
}

func decodeRecapKeys(raw string) []string {
	var out []string
	if raw == "" || json.Unmarshal([]byte(raw), &out) != nil {
		return nil
	}
	return out
}

func (st *recapStore) save(app *state.App, baseline string) {
	if baseline == st.saved {
		return
	}
	st.saved = baseline
	path := recapPath(app)
	if path == "" {
		return
	}
	raw, err := os.ReadFile(path)
	saved := map[string]string{}
	if err == nil {
		_ = json.Unmarshal(raw, &saved)
	}
	saved["all"] = baseline
	data, err := json.Marshal(saved)
	if err != nil {
		return
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o600); err != nil {
		return
	}
	_ = os.Rename(tmp, path)
}

func recapKey(app *state.App) string {
	p := app.Payload.Get()
	return fmt.Sprintf("%d:%d:%d", p.Rev, len(p.Tasks), len(p.Attention))
}

func recapCompute(app *state.App, previous map[string]bool) ([]recapChange, string) {
	p := app.Payload.Get()
	tasks := map[string]state.Task{}
	var order []state.Task
	for _, task := range p.Tasks {
		if task.Deleting {
			continue
		}
		tasks[task.ID] = task
		order = append(order, task)
	}
	baseline := map[string]bool{}
	changes := map[string]recapChange{}
	record := func(id, tab, reason string, at float64) {
		task, ok := tasks[id]
		if !ok || reason == "" {
			return
		}
		group := recapGroup(reason)
		if group == "" || at != at {
			return
		}
		key := fmt.Sprintf("%q", []any{task.ID, tab, reason, at})
		baseline[key] = true
		// Without a saved baseline everything is new, so nothing is.
		if previous == nil || previous[key] {
			return
		}
		label := task.Label
		if label == "" {
			label = task.Title
		}
		prior, exists := changes[task.ID]
		if exists {
			oldIdx := indexOfGroup(prior.Group)
			newIdx := indexOfGroup(group)
			if oldIdx < newIdx || (oldIdx == newIdx && prior.At >= at) {
				return
			}
		}
		changes[task.ID] = recapChange{TaskID: task.ID, Label: label, TabID: tab, Group: group, Reason: reason, At: at}
	}
	for _, ev := range p.Attention {
		record(ev.TaskID, ev.TabID, ev.State, ev.At)
	}
	for _, gate := range p.Gates {
		if gate.Status == "open" {
			if at, err := parseTimeMillis(gate.CreatedAt); err == nil {
				record(gate.TaskID, gate.TabID, "decision_needed", at)
			}
		}
	}
	for _, task := range order {
		if task.Status == "done" {
			record(task.ID, "", "done", 0)
		}
		status := task.RowStatus
		if status == nil {
			continue
		}
		tab := ""
		for _, id := range slices.Sorted(maps.Keys(task.TabStatus)) {
			if ts := task.TabStatus[id]; ts.Kind == status.Kind && (ts.Since == status.Since) {
				tab = id
				break
			}
		}
		reason := status.Reason
		if status.Kind == "unseen" {
			reason = "turn_complete"
		} else if status.Kind == "needs-input" {
			reason = "permission_needed"
		}
		record(task.ID, tab, reason, status.Since)
	}
	keys := make([]string, 0, len(baseline))
	for k := range baseline {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	encoded, _ := json.Marshal(keys)
	out := make([]recapChange, 0, len(changes))
	for _, c := range changes {
		out = append(out, c)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].At > out[j].At })
	return out, string(encoded)
}

func indexOfGroup(g string) int {
	for i, x := range recapGroups {
		if x == g {
			return i
		}
	}
	return len(recapGroups)
}

func parseTimeMillis(v string) (float64, error) {
	parsed, err := time.Parse(time.RFC3339Nano, v)
	if err != nil {
		return 0, err
	}
	return float64(parsed.UnixMilli()), nil
}

func recapSection(app *state.App, keep func(taskID string) bool) {
	st := recapStoreFor(app)
	st.load(app)
	hidden := func() bool { return false }
	if c := ui.Current(); c != nil {
		h := c.WindowHidden()
		hidden = h.Get
	}
	// Coming back to the window starts a new visit; nothing is saved while away.
	seen := ui.NewSignal(0)
	ui.Watch(hidden, func(now, was bool) {
		if was && !now {
			st.loaded = false
			st.load(app)
			seen.Set(seen.Peek() + 1)
		}
	})
	expanded := ui.NewSignal(true)
	scope := ui.NewSignalFunc([]recapChange(nil), func(a, b []recapChange) bool { return reflect.DeepEqual(a, b) })
	ui.Watch(func() string { return fmt.Sprintf("%s:%d", recapKey(app), seen.Get()) }, func(string, string) {
		changes, baseline := recapCompute(app, st.previous)
		if !reflect.DeepEqual(changes, scope.Peek()) {
			scope.Set(changes)
		}
		if !hidden() {
			st.save(app, baseline)
		}
	})
	shown := func() []recapChange {
		return slices.DeleteFunc(slices.Clone(scope.Get()), func(c recapChange) bool { return !keep(c.TaskID) })
	}
	ui.Show(func() bool { return len(shown()) > 0 }, func() {
		changes := shown()
		ui.Column().Style(s.Width(s.Fill), s.Padding(0, 8, 4, 8)).Children(func() {
			hovered := ui.NewSignal(false)
			ui.Row().Style(
				s.Width(s.Fill), s.Height(28), s.Padding(0, 6), s.Gap(6), s.Align(s.Center), s.Radius(6),
				s.Cursor(s.CursorPointer),
				s.Background(func() s.Color {
					if hovered.Get() {
						return app.Palette.Get().Hover
					}
					return s.Transparent
				}),
			).OnHover(hovered.Set).OnClick(func() { expanded.Set(!expanded.Get()) }).
				Key("sessions-recap").Role(ui.RoleButton).Label(func() string { return i18n.T("sessions.recap") }).
				Expanded(func() bool { return expanded.Get() }).Children(func() {
				if expanded.Get() {
					icons.Icon("chevron-down").Style(s.Width(12), s.Height(12), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
				} else {
					icons.Icon("chevron-right").Style(s.Width(12), s.Height(12), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
				}
				ui.Text(func() string { return i18n.T("sessions.recap") }).Style(
					s.FontSize(12), s.FontWeight(s.Semibold), s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				for _, group := range recapGroups {
					n := 0
					for _, c := range changes {
						if c.Group == group {
							n++
						}
					}
					if n == 0 {
						continue
					}
					ui.Text(fmt.Sprintf("%s %d", i18n.T("sessions."+group), n)).Style(
						s.FontSize(11), s.TextColor(func() s.Color {
							p := app.Palette.Get()
							switch group {
							case "completed":
								return p.Success
							case "pending":
								return p.Warning
							}
							return p.Error
						}),
					)
				}
			})
			ui.Show(func() bool { return expanded.Get() }, func() {
				ui.ScrollView().Style(
					s.Width(s.Fill), s.MaxHeight(240), s.Gap(2), s.PaddingBottom(4),
					s.BorderWidth(0, 0, 1, 0), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
				).Children(func() {
					for _, group := range recapGroups {
						for _, c := range changes {
							if c.Group != group {
								continue
							}
							change := c
							rowHover := ui.NewSignal(false)
							ui.Row().Key("recap:"+change.TaskID).Role(ui.RoleButton).
								Label(change.Label).Tooltip(change.Label).
								OnHover(rowHover.Set).
								OnClick(func() {
									app.Select(change.TaskID)
									app.SetBootTab(change.TaskID, change.TabID)
								}).
								Style(
									s.Width(s.Fill), s.MinHeight(28), s.Padding(0, 6), s.Gap(6), s.Align(s.Center), s.Radius(6),
									s.Background(func() s.Color {
										if rowHover.Get() {
											return app.Palette.Get().Hover
										}
										return s.Transparent
									}),
								).Children(func() {
								ui.Text(change.Label).Style(
									s.FontSize(12), s.Grow(1), s.SingleLine(true),
									s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
								)
								ui.Text(recapReason(change)).Style(
									s.FontSize(11), s.NoShrink(true),
									s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
								)
							})
						}
					}
				})
			}, func() {})
		})
	}, func() {})
}

func recapReason(c recapChange) string {
	key := map[string]string{
		"turn_complete": "sessions.turn", "done": "sessions.completed",
		"permission_needed": "inbox.state.needsInput", "decision_needed": "inbox.state.decision",
		"report_missing": "inbox.state.reportMissing", "rate_limited": "inbox.state.rateLimited",
		"dead": "inbox.state.dead", "error": "inbox.state.error",
	}[c.Reason]
	return i18n.T(cmp.Or(key, "sessions.blocked"))
}
