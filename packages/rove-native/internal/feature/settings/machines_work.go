package settings

import (
	"reflect"
	"strconv"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type taskLine struct {
	id, label, branch string
}

type taskGroup struct {
	state string
	tasks []taskLine
}

var taskStates = []struct{ id, label string }{
	{"needs", "sessions.stateNeeds"},
	{"working", "sessions.stateWorking"},
	{"ready", "sessions.stateReady"},
	{"idle", "sessions.stateIdle"},
}

func taskStateOf(t state.Task) string {
	if t.RowStatus != nil {
		switch t.RowStatus.Kind {
		case "attention", "needs-input", "unseen":
			return "needs"
		case "busy", "running":
			return "working"
		}
	}
	switch t.Group {
	case "waiting-on-you":
		return "needs"
	case "working":
		return "working"
	case "landing", "ready-for-review":
		return "ready"
	}
	if t.Status == "done" || t.PR != nil && t.PR.Lifecycle == "open" {
		return "ready"
	}
	return "idle"
}

func tasksByState(tasks []state.Task, alias string) []taskGroup {
	found := map[string][]taskLine{}
	for _, t := range tasks {
		there := t.WorkspaceOn == alias || t.Machine != nil && t.Machine.ID == alias
		if !there || t.Routine || t.Deleting {
			continue
		}
		at := taskStateOf(t)
		found[at] = append(found[at], taskLine{id: t.ID, label: t.Name(), branch: t.Branch})
	}
	var groups []taskGroup
	for _, one := range taskStates {
		if lines := found[one.id]; len(lines) > 0 {
			groups = append(groups, taskGroup{state: one.label, tasks: lines})
		}
	}
	return groups
}

func groupCounts(groups []taskGroup) string {
	counts := make([]string, len(groups))
	for i, group := range groups {
		counts[i] = strconv.Itoa(len(group.tasks)) + " " + i18n.T(group.state)
	}
	return strings.Join(counts, " · ")
}

func machineTasks(app *state.App, m *machinesModel, groups func() []taskGroup) {
	ui.DynamicOnFunc(groups, func(groups []taskGroup) {
		for _, group := range groups {
			ui.Column().Style(s.Width(s.Fill)).Children(func() {
				metaText(app, tr(group.state), subtleTone).Style(s.MarginTop(8), s.MarginBottom(2))
				for _, task := range group.tasks {
					hovered := ui.NewSignal(false)
					bareButton("machine-task:"+task.id, func() string { return task.label }, nil, func() {
						m.open.Set(false)
						app.Select(task.id)
					}).OnHover(hovered.Set).Style(
						s.Width(s.Fill), s.Radius(8), s.Background(paint(app, func(p theme.Palette) s.Color {
							if hovered.Get() {
								return p.Hover
							}
							return s.Transparent
						})),
					).Children(func() { machineItem(app, task.label, task.branch) })
				}
			})
		}
	}, func(a, b []taskGroup) bool { return reflect.DeepEqual(a, b) })
}

func machineItem(app *state.App, title, meta string) {
	ui.Row().Style(s.Width(s.Fill), s.MinWidth(0), s.Gap(8), s.Padding(2, 0, 2, 8), s.Align(s.Baseline)).Children(func() {
		metaText(app, func() string { return title }, inkTone).
			Style(s.Grow(1), s.MinWidth(0), s.SingleLine(true)).TooltipTruncated()
		if meta != "" {
			metaText(app, func() string { return meta }, mutedTone).
				Style(s.MaxWidth(s.Percent(55)), s.NoShrink(true), s.SingleLine(true)).TooltipTruncated()
		}
	})
}

func machineRepos(app *state.App, w *machineWork) {
	failed := func() string {
		if w.repos.loaded.Get() == 2 {
			return w.repos.err.Get()
		}
		data := w.repos.data.Get()
		if data.Reason == "" {
			return ""
		}
		return firstNonEmpty(data.Message, data.Reason)
	}
	ui.Show(func() bool { return w.repos.loaded.Get() == 0 }, func() {
		ui.Box().Style(s.Width(s.Fill), s.PaddingLeft(8)).Children(func() { pendingBars(app, 2, 20) })
	})
	ui.Show(func() bool { return failed() != "" }, func() {
		metaText(app, func() string { return tf("machines.reposFailed", "message", failed()) }, mutedTone)
	})
	ui.DynamicOnFunc(func() []remoteRepo {
		if w.repos.loaded.Get() != 1 || failed() != "" {
			return nil
		}
		return w.repos.data.Get().Repos
	}, func(repos []remoteRepo) {
		if len(repos) == 0 {
			ui.Show(func() bool { return w.repos.loaded.Get() == 1 && failed() == "" }, func() {
				metaText(app, tr("machines.noRepos"), mutedTone)
			})
			return
		}
		for _, repo := range repos {
			machineItem(app, remoteRepoLabel(repo, repos), repo.path())
		}
	}, func(a, b []remoteRepo) bool { return reflect.DeepEqual(a, b) })
}

func pathTail(parts []string, depth int) string {
	return strings.Join(parts[max(0, len(parts)-depth):], "/")
}

func remoteRepoLabel(repo remoteRepo, all []remoteRepo) string {
	const root = "root:"
	if !strings.HasPrefix(repo.ID, root) {
		return repo.ID
	}
	split := func(path string) []string {
		return strings.FieldsFunc(path, func(r rune) bool { return r == '/' || r == '\\' })
	}
	parts := split(repo.path())
	for depth := 1; depth < len(parts); depth++ {
		tail, clash := pathTail(parts, depth), false
		for _, other := range all {
			if other.ID != repo.ID && strings.HasPrefix(other.ID, root) && pathTail(split(other.path()), depth) == tail {
				clash = true
				break
			}
		}
		if !clash {
			return tail
		}
	}
	return firstNonEmpty(strings.Join(parts, "/"), repo.path())
}
