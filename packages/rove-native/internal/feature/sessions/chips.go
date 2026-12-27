package sessions

import (
	"cmp"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/egoist/mygo"
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

const rowTipDelay = 450 * time.Millisecond

// taskNow is findTask for bindings: it rebuilds what reads it when the payload changes.
func taskNow(app *state.App, id string) (state.Task, []state.Task, bool) {
	rows := app.Payload.Get().Tasks
	for _, t := range rows {
		if t.ID == id {
			return t, rows, true
		}
	}
	return state.Task{}, rows, false
}

type prEntry struct {
	pr     state.TaskPR
	title  string
	state  string // open, merged or closed
	checks string
}

func markPR(pr state.TaskPR, chip, fallback string) (prEntry, bool) {
	e := prEntry{pr: pr, title: cmp.Or(pr.Title, fallback)}
	switch pr.Lifecycle {
	case "merged", "closed":
		e.state = pr.Lifecycle
		return e, true
	case "open", "ready_to_merge", "unknown":
		e.state = "open"
	default:
		return e, false
	}
	switch {
	case chip == "conflict" || chip == "failing" || chip == "passing":
		e.checks = chip
	case pr.CheckState == "pending":
		e.checks = "pending"
	}
	return e, true
}

func (e prEntry) rank() int {
	switch {
	case e.state == "open" && (e.checks == "conflict" || e.checks == "failing"):
		return 0
	case e.state == "open":
		return 1
	case e.state == "merged":
		return 2
	}
	return 3
}

func (e prEntry) stateRank() int {
	return slices.Index([]string{"open", "merged", "closed"}, e.state)
}

func (e prEntry) icon() string {
	switch e.state {
	case "merged":
		return "git-merge"
	case "closed":
		return "git-pr-closed"
	}
	return "git-pull-request"
}

func (e prEntry) color(app *state.App) s.Color {
	p := app.Palette.Get()
	switch {
	case e.state == "merged":
		return p.Merged
	case e.state == "closed":
		return p.Muted
	case e.checks == "conflict":
		return p.Warning
	case e.checks == "failing":
		return p.Error
	}
	return p.Success
}

func (e prEntry) detail() string {
	var parts []string
	if e.checks != "" {
		parts = append(parts, i18n.T("sessions.pr"+strings.ToUpper(e.checks[:1])+e.checks[1:]))
	}
	where := ""
	if m := prURL.FindStringSubmatch(e.pr.URL); m != nil {
		where = m[1] + " "
	}
	if e.pr.Number != 0 {
		where += "#" + strconv.Itoa(e.pr.Number)
	}
	if where = strings.TrimSpace(where); where != "" {
		parts = append(parts, where)
	}
	if len(parts) == 0 {
		return ""
	}
	return ", " + strings.Join(parts, ", ")
}

func (e prEntry) stateName() string {
	return i18n.T("sessions.prState" + strings.ToUpper(e.state[:1]) + e.state[1:])
}

func taskPRs(t state.Task) []state.TaskPR {
	var out []state.TaskPR
	if t.PR != nil {
		out = append(out, *t.PR)
	}
	return append(out, t.SessionPRs...)
}

// prEntries lists each PR once across the tasks, preferring a polled record over an unknown one.
func prEntries(tasks []state.Task) []prEntry {
	var keys []string
	byKey := map[string]prEntry{}
	add := func(t state.Task, e prEntry, ok bool) {
		if !ok {
			return
		}
		key := cmp.Or(e.pr.URL, t.Repo+"#"+strconv.Itoa(e.pr.Number))
		kept, seen := byKey[key]
		if !seen {
			keys = append(keys, key)
		}
		unpolled, keptUnpolled := e.pr.Lifecycle == "unknown", kept.pr.Lifecycle == "unknown"
		if !seen || (keptUnpolled && !unpolled) || (unpolled == keptUnpolled && e.rank() < kept.rank()) {
			byKey[key] = e
		}
	}
	for _, t := range tasks {
		if t.PR != nil {
			e, ok := markPR(*t.PR, t.PrChip, t.Name())
			add(t, e, ok)
		}
		for _, pr := range t.SessionPRs {
			chip := pr.CheckState
			if strings.EqualFold(pr.Mergeable, "CONFLICTING") {
				chip = "conflict"
			}
			e, ok := markPR(pr, chip, t.Name())
			add(t, e, ok)
		}
	}
	out := make([]prEntry, len(keys))
	for i, k := range keys {
		out[i] = byKey[k]
	}
	return out
}

func prCard(app *state.App, panel ui.Element, entries []prEntry) {
	sz := kit.Type(app)
	sorted := slices.Clone(entries)
	slices.SortStableFunc(sorted, func(a, b prEntry) int { return cmp.Compare(a.stateRank(), b.stateRank()) })
	panel.Style(
		s.Width(340), s.MaxHeight(380), s.Overflow(s.Scroll), s.Padding(4), s.Radius(12),
		s.Background(func() s.Color { return app.Palette.Get().Menu }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	)
	ink := func() s.Color { return app.Palette.Get().Ink }
	muted := func() s.Color { return app.Palette.Get().Muted }
	for i, e := range sorted {
		hovered := ui.NewSignal(false)
		row := ui.Column().Key("pr:"+strconv.Itoa(i)).Style(
			s.Width(s.Fill), s.Gap(4), s.Padding(8, 12), s.Radius(8), s.Background(hoverFill(app, hovered)),
		)
		if url := e.pr.URL; url != "" {
			row.Style(s.Cursor(s.CursorPointer)).OnHover(hovered.Set).Role(ui.RoleButton).Label(e.title).
				OnClick(func() { go func() { _ = mygo.Shell.OpenExternal(url) }() })
		}
		row.Children(func() {
			ui.Text(e.title).Style(s.FontSize(sz.Body()), s.FontWeight(s.Semibold), s.SingleLine(true), s.TextColor(ink))
			ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(4)).Children(func() {
				color := func() s.Color { return e.color(app) }
				icons.Icon(e.icon()).Style(s.Width(12), s.Height(12), s.NoShrink(true), s.TextColor(color))
				ui.Text(e.stateName()).Style(s.FontSize(sz.Meta()), s.SingleLine(true), s.NoShrink(true), s.TextColor(color))
				ui.Text(e.detail()).Style(s.FontSize(sz.Meta()), s.SingleLine(true), s.Grow(1), s.Shrink(1), s.MinWidth(0), s.TextColor(muted))
				if e.pr.Additions != 0 || e.pr.Deletions != 0 {
					ui.Text("+"+strconv.Itoa(e.pr.Additions)).Style(s.FontSize(sz.Meta()), s.NoShrink(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Success }))
					ui.Text("−"+strconv.Itoa(e.pr.Deletions)).Style(s.FontSize(sz.Meta()), s.NoShrink(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Error }))
				}
			})
		})
	}
}

func prChip(app *state.App, taskID string, tasks []state.Task) {
	entries := prEntries(tasks)
	if len(entries) == 0 {
		return
	}
	lead := slices.MinFunc(entries, func(a, b prEntry) int { return cmp.Compare(a.rank(), b.rank()) })
	label := func() string {
		if len(entries) == 1 {
			return "PR #" + strconv.Itoa(entries[0].pr.Number) + ", " + lead.stateName()
		}
		return strings.ReplaceAll(i18n.T("sessions.prMany"), "{count}", strconv.Itoa(len(entries)))
	}
	chip := ui.Row().Style(s.Gap(4), s.Align(s.Center), s.NoShrink(true)).Key("pr-chip:" + taskID).Label(label)
	chip.Children(func() {
		color := func() s.Color { return lead.color(app) }
		icons.Icon(lead.icon()).Style(s.Width(14), s.Height(14), s.TextColor(color))
		if len(entries) > 1 {
			ui.Text(strconv.Itoa(len(entries))).Style(s.FontSize(kit.Type(app).Meta()), s.TextColor(color))
		}
	})
	ui.PreviewCard(chip, func(panel ui.Element) { prCard(app, panel, entries) }, ui.PreviewCardOptions{
		Placement: ui.Placement{Side: ui.SideRight, Offset: 8}, Delay: 50 * time.Millisecond, CloseDelay: 140 * time.Millisecond,
	})
}

func startsText(at, now time.Time) string {
	if y, d := at.Year(), at.YearDay(); y == now.Year() && d == now.YearDay() {
		return at.Format("15:04")
	}
	// ponytail: weekday names come from two tables; a locale-aware date formatter if a third language lands.
	day := at.Format("Mon")
	if i18n.Current() == "zh" {
		day = [...]string{"周日", "周一", "周二", "周三", "周四", "周五", "周六"}[at.Weekday()]
	}
	return day + " " + at.Format("15:04")
}

func chipText(app *state.App, text string, color func() s.Color, maxWidth float32) ui.Element {
	el := ui.Text(text).Style(s.FontSize(kit.Type(app).Meta()), s.SingleLine(true), s.NoShrink(true), s.TextColor(color))
	if maxWidth > 0 {
		el.Style(s.MaxWidth(maxWidth))
	}
	return el
}

// leadChips are the chips the web puts before the fold toggle.
func leadChips(app *state.App, it Item) {
	task, _, ok := taskNow(app, it.ID)
	if !ok {
		return
	}
	p := func() s.Color { return app.Palette.Get().Subtle }
	now := float64(time.Now().UnixMilli())
	for i, token := range task.RowTokens {
		if token.ExpiresAt > 0 && token.ExpiresAt < now {
			continue
		}
		tone := token.Tone
		chipText(app, token.Text, func() s.Color {
			pal := app.Palette.Get()
			switch tone {
			case "info":
				return pal.Info
			case "success":
				return pal.Success
			case "warning":
				return pal.Warning
			case "error":
				return pal.Error
			}
			return pal.Subtle
		}, 128).Key("token:" + strconv.Itoa(i)).Tooltip(token.Source)
	}
	bot := task.Connector == "bot" || task.Connector == "bot-chat"
	if modesFor(app).group != GroupProject && it.Level == 1 && !bot && !task.NoProject && task.Repo != "" && task.Repo != "." {
		chipText(app, filepath.Base(task.Repo), p, 96)
	}
	if it.Level > MaxRowDepth {
		chipText(app, strconv.Itoa(it.Level), p, 0)
	}
	if n := task.ExtraRepoCount; n > 0 {
		key := "sessions.extraRepos"
		if n == 1 {
			key = "sessions.extraReposOne"
		}
		tip := strings.ReplaceAll(i18n.T(key), "{count}", strconv.Itoa(n))
		chipText(app, "+"+strconv.Itoa(n), p, 0).Key("extra").Tooltip(tip)
	}
	if total := len(task.Todos); total > 0 {
		done := 0
		for _, todo := range task.Todos {
			if todo.Done {
				done++
			}
		}
		key := "sessions.todos"
		if total == 1 {
			key = "sessions.todosOne"
		}
		tip := strings.NewReplacer("{done}", strconv.Itoa(done), "{total}", strconv.Itoa(total)).Replace(i18n.T(key))
		chipText(app, strconv.Itoa(done)+"/"+strconv.Itoa(total), p, 0).Key("todos").Tooltip(tip)
	}
}

// tailChips follow the fold toggle: kept, pin, schedule, pull requests, the other computer.
func tailChips(app *state.App, it Item) {
	task, rows, ok := taskNow(app, it.ID)
	if !ok {
		return
	}
	subtle := func() s.Color { return app.Palette.Get().Subtle }
	if task.Kept {
		icons.Icon("check").Style(s.Width(14), s.Height(14), s.TextColor(func() s.Color { return app.Palette.Get().Accent })).
			Key("kept").Label(i18n.T("sessions.kept")).Tooltip(i18n.T("sessions.kept"))
	}
	if task.Pinned && task.Connector != "bot" {
		icons.Icon("pin").Style(s.Width(17), s.Height(17), s.TextColor(subtle))
	}
	if at, err := time.Parse(time.RFC3339Nano, task.StartsAt); err == nil {
		text := startsText(at.Local(), time.Now())
		ui.Row().Key("starts").Style(s.Gap(4), s.Align(s.Center), s.NoShrink(true)).
			Tooltip(strings.ReplaceAll(i18n.T("sessions.startsAt"), "{time}", startsText(at.Local(), time.Time{}))).
			Children(func() {
				icons.Icon("clock").Style(s.Width(12), s.Height(12), s.TextColor(subtle))
				chipText(app, text, subtle, 0)
			})
	}
	// A folded row speaks for the sessions under it.
	owners := []state.Task{task}
	if it.Collapsed {
		reach := subtreeOf(rows, task.ID)
		owners = owners[:0]
		for _, t := range rows {
			if reach[t.ID] {
				owners = append(owners, t)
			}
		}
	}
	prChip(app, task.ID, owners)
	host := task.WorkspaceOn
	if task.Machine != nil {
		host = cmp.Or(task.Machine.Label, task.Machine.ID)
	}
	if host != "" {
		label := strings.ReplaceAll(i18n.T("sessions.runsOn"), "{host}", host)
		icons.Icon("cloud-computing").Style(s.Width(14), s.Height(14), s.TextColor(subtle)).
			Key("cloud").Label(label).Tooltip(label).TooltipPlacement(ui.Placement{Side: ui.SideRight, Offset: 8})
	}
}

// cursorTip shows a cut title beside the row the keyboard cursor rests on.
func (r *rail) cursorTip(anchor ui.Element, key string, name func() string, cut func() bool) {
	due := ui.NewSignal(false)
	var cancel func()
	stop := func() {
		if cancel != nil {
			cancel()
			cancel = nil
		}
	}
	ui.OnCleanup(stop)
	ui.Watch(func() bool { return r.ringed(key) }, func(on, _ bool) {
		stop()
		due.Set(false)
		if on {
			cancel = r.ctx.After(rowTipDelay, func() { due.Set(cut()) })
		}
	})
	ui.Show(due.Get, func() {
		ui.AttachTo(anchor, ui.Placement{Side: ui.SideRight, Offset: 8}, func(panel ui.Element) {
			panel.Style(
				s.Padding(4, 8), s.Radius(6), s.MaxWidth(320),
				s.Background(func() s.Color { return r.app.Palette.Get().Menu }),
				s.BorderWidth(1), s.BorderColor(func() s.Color { return r.app.Palette.Get().Line }),
			)
			panel.Children(func() {
				ui.Text(name).Style(s.FontSize(kit.Type(r.app).Meta()), s.Wrap(true),
					s.TextColor(func() s.Color { return r.app.Palette.Get().Ink }))
			})
		})
	}, func() {})
}
