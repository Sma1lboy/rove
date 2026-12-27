package files

import (
	"encoding/json"
	"fmt"
	"slices"
	"strconv"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func compareView(app *state.App, _ *feature.Registry) {
	m := modelFor(app)
	app.Attach(ui.Current())
	c := m.compareStore()
	c.ctx, c.visible = ui.Current(), true
	ui.OnCleanup(func() {
		c.visible = false
		if c.stopPoll != nil {
			c.stopPoll()
			c.stopPoll = nil
		}
		if c.ask != nil && !c.ask.busy {
			c.ask = nil
		}
		c.askOpen.Set(false)
	})
	signature := func() string {
		tasks := app.Payload.Get().Tasks
		group := compareGroupOf(tasks, app.PageArg.Get(), app.Selected.Get(), c.group)
		rows, _ := json.Marshal(compareRound(tasks, group))
		return group + string(rows)
	}
	m.compareSync()
	m.compareSchedulePoll()
	ui.Watch(signature, func(_, _ string) { m.compareSync() })
	closePage := func() { app.Page.Set("") }
	ui.Shortcut(0, ui.KeyEscape, closePage)
	ui.Shortcut(0, ui.KeyQ, closePage)
	ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Padding(16)).Children(func() {
		ui.DynamicOn(func() string {
			return fmt.Sprintf("%d|%s|%s", c.rev.Get(), i18n.T("files.compare.title"), signature())
		}, func(string) {
			compareBody(app, m)
		})
	})
	m.compareDialog(app)
}

func compareBody(app *state.App, m *Model) {
	c := m.cmp
	sz := kit.Type(app)
	tasks := app.Payload.Peek().Tasks
	round := compareRound(tasks, compareGroupOf(tasks, app.PageArg.Peek(), app.Selected.Peek(), c.group))
	ui.Column().Style(s.Width(s.Fill), s.Gap(12)).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(10)).Children(func() {
			ui.Text(i18n.Peek("files.compare.title")).Style(s.FontSize(sz.Display), s.FontWeight(s.Semibold),
				compareInk(app, func(p theme.Palette) s.Color { return p.Ink }))
			if len(round) > 0 {
				compareMeta(app, compareFill("files.compare.attempts", "count", len(round)))
			}
		})
		if p := c.prompt.value; p != nil && len(round) > 0 {
			if prompt := strings.TrimSpace(p.Task.Prompt); prompt != "" {
				ui.Text(prompt).Selectable().Tooltip(prompt).Style(
					s.Padding(8, 12), s.Radius(8), s.MaxWidth(720), s.MaxLines(4), s.Wrap(true),
					s.FontSize(sz.Body), s.LineHeight(theme.BodyLineHeight),
					s.Background(func() s.Color { return app.Palette.Get().Surface }),
					compareInk(app, func(p theme.Palette) s.Color { return p.Ink }))
			}
		}
		if len(round) == 0 {
			compareEmpty(app, c)
			return
		}
		ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Wrap(true), s.Align(s.Stretch)).Children(func() {
			for _, row := range round {
				compareCard(app, m, row, round)
			}
		})
	})
}

func compareEmpty(app *state.App, c *compareState) {
	var away []string
	if c.machines.value != nil {
		for _, r := range c.machines.value.Machines {
			if r.State != "online" {
				name := r.HostLabel
				if name == "" {
					name = r.Alias
				}
				away = append(away, name)
			}
		}
	}
	text := i18n.Peek("files.compare.empty")
	if len(away) > 0 {
		text = compareFill("files.compare.emptyAway", "machines", strings.Join(away, ", "))
	}
	kit.Empty(app, kit.EmptyProps{Message: text})
}

func compareInk(app *state.App, pick func(theme.Palette) s.Color) s.Attr {
	return s.TextColor(func() s.Color { return pick(app.Palette.Get()) })
}

func compareMeta(app *state.App, text string) ui.Element {
	return ui.Text(text).Style(s.FontSize(kit.Type(app).Meta), s.Wrap(true),
		compareInk(app, func(p theme.Palette) s.Color { return p.Muted }))
}

func compareChip(app *state.App, text string, pick func(theme.Palette) s.Color) {
	ui.Text(text).Style(
		s.Padding(1, 6), s.Radius(6), s.FontSize(kit.Type(app).Meta), s.SingleLine(true),
		s.Background(func() s.Color { return pick(app.Palette.Get()).Alpha(0.12) }),
		compareInk(app, pick),
	)
}

func compareRetry(app *state.App, m *Model, err, key string, reset func()) {
	errorRow(app, func() string { return err }, func() {
		reset()
		m.compareSync()
		m.compareBump()
	}, key, 0, 0, 0, 0, true)
}

func compareLook(t state.Task) (string, func(theme.Palette) s.Color) {
	kind := ""
	if t.RowStatus != nil {
		kind = t.RowStatus.Kind
	}
	switch kind {
	case "busy", "running":
		return "working", func(p theme.Palette) s.Color { return p.Info }
	case "needs-input":
		return "waiting", func(p theme.Palette) s.Color { return p.Warning }
	case "attention":
		if !(t.RowStatus.Reason == "rate_limited" && t.RowStatus.AutoResumes) {
			return "error", func(p theme.Palette) s.Color { return p.Error }
		}
	case "unseen":
		return "done", func(p theme.Palette) s.Color { return p.Success }
	}
	return "idle", func(p theme.Palette) s.Color { return p.Muted }
}

func compareCard(app *state.App, m *Model, row state.Task, round []state.Task) {
	sz := kit.Type(app)
	a := m.compareAttemptOf(row.ID)
	offline := compareOffline(row)
	look, tone := compareLook(row)
	machine := ""
	if row.Machine != nil {
		machine = row.Machine.Label
	}
	pre := a.preflight.value
	landed := (pre != nil && pre.Landed) || (row.Machine != nil && row.PR != nil && row.PR.Lifecycle == "merged")
	refused := pre != nil && pre.Code == "MACHINE_INBOUND_DENIED"
	ui.Column().Key("compare-card-"+row.ID).Style(
		s.Basis(384), s.Grow(1), s.MinWidth(0), s.Gap(8), s.Padding(12, 16, 16, 16), s.Radius(12), s.BorderWidth(1),
		s.BorderColor(func() s.Color {
			if row.Kept {
				return app.Palette.Get().Accent
			}
			return s.Transparent
		}),
		s.Background(func() s.Color { return app.Palette.Get().Surface }),
	).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(8)).Children(func() {
			ui.Box().Style(s.Width(8), s.Height(8), s.Radius(999), s.NoShrink(true),
				s.Background(func() s.Color { return tone(app.Palette.Get()) }))
			name := row.Label
			if row.Engine != nil && row.Engine.Name != "" {
				name = row.Engine.Name
			}
			ui.Text(name).Style(s.FontSize(sz.Body), s.FontWeight(s.Semibold), s.SingleLine(true), s.Shrink(1), s.MinWidth(0),
				compareInk(app, func(p theme.Palette) s.Color { return p.Ink }))
			status := i18n.Peek("files.compare.status." + look)
			if offline {
				status = i18n.Peek("files.compare.offline")
			}
			compareMeta(app, status).Style(s.NoShrink(true))
			ui.Box().Style(s.Grow(1))
			if landed || row.Kept {
				key := "files.compare.kept"
				if landed {
					key = "files.compare.landed"
				}
				ui.Text(i18n.Peek(key)).Style(s.FontSize(sz.Meta), s.NoShrink(true),
					compareInk(app, func(p theme.Palette) s.Color { return p.Accent }))
			}
		})
		ui.Text(row.Branch).Tooltip(row.Branch).Style(s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.SingleLine(true),
			compareInk(app, func(p theme.Palette) s.Color { return p.Muted }))
		if !offline {
			compareActions(app, m, row, round, landed || refused)
		} else {
			compareMeta(app, compareFill("files.compare.unread", "machine", machine))
		}
		if refused {
			compareMeta(app, compareFill("files.compare.pushRefused", "machine", machine))
		}
		compareReply(app, m, row.ID, a, offline)
		compareEvidence(app, m, row, a)
		compareChangesView(app, m, row.ID, a, offline)
	})
}

func compareActions(app *state.App, m *Model, row state.Task, round []state.Task, noLand bool) {
	button := func(key, id string, run func()) {
		kit.Button(app, kit.ButtonProps{Key: id + row.ID, Label: func() string { return i18n.T(key) }, OnClick: run})
	}
	ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(8), s.Wrap(true)).Children(func() {
		if compareHasBranch(row) && !row.NoWorktree && !noLand {
			key := "files.compare.land"
			if row.Machine != nil {
				key = "files.compare.publish"
			}
			button(key, "compare-land-", func() { m.compareLand(row, slices.Clone(round)) })
		}
		if row.Kept {
			button("files.compare.unkeep", "compare-unkeep-", func() { m.compareUnkeep(row) })
		} else {
			button("files.compare.keep", "compare-keep-", func() { m.compareKeep(row, slices.Clone(round)) })
		}
		button("files.compare.terminal", "compare-terminal-", func() { app.Select(row.ID) })
		button("files.compare.diff", "compare-opendiff-", func() {
			scope := "working"
			if f := m.compareAttemptOf(row.ID).files.value; f != nil {
				scope, _, _, _ = compareChanges(f.Files)
			}
			m.compareOpenDiff(row.ID, ".", scope)
		})
	})
}

func compareReply(app *state.App, m *Model, id string, a *compareAttempt, offline bool) {
	r := &a.output
	switch {
	case r.value == nil && offline:
	case r.value == nil && r.failed:
		compareRetry(app, m, r.err, "compare-retry-reply-"+id, r.reset)
	case r.value == nil:
		pendingRows(app, 2, 20, 0, 0, 0, 0)
	default:
		text := compareExcerpt(r.value)
		if text == "" {
			compareMeta(app, i18n.Peek("files.compare.noReply"))
			return
		}
		ui.Text(text).Selectable().Style(s.Width(s.Fill), s.MaxLines(4), s.Wrap(true),
			s.FontSize(kit.Type(app).Body), s.LineHeight(theme.BodyLineHeight),
			compareInk(app, func(p theme.Palette) s.Color { return p.Ink }))
	}
}

func compareEvidence(app *state.App, m *Model, row state.Task, a *compareAttempt) {
	checks := ""
	if pr := row.PR; pr != nil && (pr.Lifecycle == "open" || pr.Lifecycle == "ready_to_merge" || pr.Lifecycle == "unknown") {
		switch {
		case row.PrChip == "conflict" || row.PrChip == "failing" || row.PrChip == "passing":
			checks = row.PrChip
		case pr.CheckState == "pending":
			checks = "pending"
		}
	}
	r := &m.cmp.verdicts
	var verdict compareVerdict
	said, unread := false, r.failed && r.value == nil
	if r.value != nil {
		verdict, said = r.value.Verdicts[row.ID]
		unread = slices.Contains(r.value.Unread, row.ID)
	}
	unread = unread && row.Machine != nil
	if checks == "" && !said && !unread {
		return
	}
	ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(8), s.Wrap(true)).Children(func() {
		if checks != "" {
			compareChip(app, i18n.Peek("files.compare.checks."+checks), func(p theme.Palette) s.Color {
				switch checks {
				case "passing":
					return p.Success
				case "failing":
					return p.Error
				case "conflict":
					return p.Warning
				}
				return p.Muted
			})
		}
		if unread {
			compareMeta(app, compareFill("files.compare.verdictsUnread", "machine", row.Machine.Label))
		}
		if !said {
			return
		}
		text := compareFill("files.compare.verdict."+verdict.Verdict, "count", verdict.Findings)
		if !verdict.Current {
			text = compareFill("files.compare.outdated", "verdict", text)
		}
		compareChip(app, text, func(p theme.Palette) s.Color {
			if verdict.Current {
				switch verdict.Verdict {
				case "PASS":
					return p.Success
				case "WARN":
					return p.Warning
				case "BLOCK":
					return p.Error
				}
			}
			return p.Muted
		})
	})
}

func compareChangesView(app *state.App, m *Model, id string, a *compareAttempt, offline bool) {
	r := &a.files
	switch {
	case r.value == nil && offline:
		return
	case r.value == nil && r.failed:
		compareRetry(app, m, r.err, "compare-retry-files-"+id, r.reset)
		return
	case r.value == nil:
		pendingRows(app, 1, 20, 0, 0, 0, 0)
		return
	}
	scope, files, added, deleted := compareChanges(r.value.Files)
	if len(files) == 0 {
		compareMeta(app, i18n.Peek("files.compare.noChanges"))
		return
	}
	ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(8), s.Wrap(true)).Children(func() {
		compareMeta(app, compareFill("files.compare.files", "count", len(files)))
		if added > 0 {
			compareChip(app, "+"+strconv.Itoa(added), func(p theme.Palette) s.Color { return p.DiffAdded })
		}
		if deleted > 0 {
			compareChip(app, "−"+strconv.Itoa(deleted), func(p theme.Palette) s.Color { return p.DiffRemoved })
		}
		if scope == "working" {
			compareChip(app, i18n.Peek("files.compare.uncommitted"), func(p theme.Palette) s.Color { return p.Warning })
		}
	})
	compareDiffView(app, m, id, a, offline)
}
