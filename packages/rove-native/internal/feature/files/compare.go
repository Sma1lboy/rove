package files

import (
	"encoding/json"
	"fmt"
	"sort"
	"strings"
	"sync"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type compareAttempt struct {
	Task    bridge.TaskRow
	Reply   string
	Files   []diffFileRow
	Diff    []string
	More    int
	Verdict string
	Finding int
	Current bool
	Err     string
}

type compareVerdict struct {
	Verdict  string `json:"verdict"`
	Findings int    `json:"findings"`
	Current  bool   `json:"current"`
}

func compareView(app *state.App, _ *feature.Registry) {
	m := modelFor(app)
	m.loadCompare(app)
	ui.Watch(func() string {
		// The attempts of a round just started are listed a moment later.
		return fmt.Sprintf("%s|%d|%d", app.Selected.Get(), m.compareRev.Get(), len(app.Tasks.Get()))
	}, func(_, _ string) { m.loadCompare(app) })
	ui.DynamicOn(func() string {
		return fmt.Sprintf("%s|%d", app.Selected.Get(), m.compareRev.Get())
	}, func(_ string) {
		compareBody(app, m)
	})
}

func (m *Model) loadCompare(app *state.App) {
	cur, ok := app.SelectedTask()
	if !ok {
		return
	}
	tasks := app.Tasks.Peek()
	group := cur.Group
	var attempts []bridge.TaskRow
	for _, t := range tasks {
		if t.Archived || t.Deleting {
			continue
		}
		if group != "" && t.Group == group {
			attempts = append(attempts, t)
		}
	}
	if group == "" || len(attempts) == 0 {
		attempts = []bridge.TaskRow{cur}
	}
	sort.SliceStable(attempts, func(i, j int) bool {
		a, b := attempts[i], attempts[j]
		if a.Order != nil && b.Order != nil && *a.Order != *b.Order {
			return *a.Order < *b.Order
		}
		if a.Rank != b.Rank {
			return a.Rank > b.Rank
		}
		return a.CreatedAt < b.CreatedAt
	})
	sig := group
	for _, t := range attempts {
		sig += "|" + t.ID + ":" + t.UpdatedAt + ":" + t.Status
	}
	if sig == m.compareSig {
		return
	}
	m.compareSig = sig
	m.compareGroup = group
	ids := make([]string, len(attempts))
	for i, t := range attempts {
		ids[i] = t.ID
	}
	out := make([]compareAttempt, len(attempts))
	for i, t := range attempts {
		out[i] = compareAttempt{Task: t}
	}
	m.dispatch(func() {
		m.compareBusy = true
		m.compareErr = ""
		m.compareRev.Set(m.compareRev.Peek() + 1)
	})
	var verdicts map[string]compareVerdict
	var unread []string
	var vErr error
	var wg sync.WaitGroup
	verdictCh := make(chan error, 1)
	go func() {
		var vres struct {
			Verdicts map[string]compareVerdict `json:"verdicts"`
			Unread   []string                  `json:"unread"`
		}
		err := m.do("verify.verdicts", map[string]any{"taskIds": ids}, &vres)
		if err == nil {
			verdicts, unread = vres.Verdicts, vres.Unread
		}
		verdictCh <- err
	}()
	for i, t := range attempts {
		i, t := i, t
		wg.Add(1)
		go func() {
			defer wg.Done()
			var da diffFilesReply
			if err := m.do("diff.files", map[string]any{"taskId": t.ID}, &da); err == nil {
				out[i].Files = da.Files
			}
			var raw json.RawMessage
			if err := m.do("output.read", map[string]any{"taskId": t.ID, "limit": 6}, &raw); err == nil {
				out[i].Reply = outputExcerpt(raw)
			}
			var prev previewReply
			if err := m.do("diff.file", map[string]any{"taskId": t.ID, "path": ".", "scope": "working"}, &prev); err == nil {
				switch prev.Kind {
				case "diff":
					out[i].Diff, out[i].More = compareDiffLines(prev.Text, 120)
				case "code":
					out[i].Diff, out[i].More = compareDiffLines(prev.Text, 120)
				}
			}
		}()
	}
	wg.Wait()
	vErr = <-verdictCh
	m.dispatch(func() {
		if vErr != nil && len(verdicts) == 0 {
			m.compareErr = errorText(vErr)
		}
		for i := range out {
			if v, ok := verdicts[out[i].Task.ID]; ok {
				out[i].Verdict = v.Verdict
				out[i].Finding = v.Findings
				out[i].Current = v.Current
			}
			for _, u := range unread {
				if u == out[i].Task.ID {
					out[i].Err = i18n.Peek("files.compare.empty")
				}
			}
		}
		m.compareAttempts = out
		m.compareBusy = false
		m.compareRev.Set(m.compareRev.Peek() + 1)
	})
}

func outputExcerpt(raw json.RawMessage) string {
	if len(raw) == 0 {
		return ""
	}
	var v any
	if json.Unmarshal(raw, &v) != nil {
		return ""
	}
	var texts []string
	var walk func(any, int)
	walk = func(x any, depth int) {
		if depth > 8 || x == nil {
			return
		}
		switch t := x.(type) {
		case map[string]any:
			if b, ok := t["blocks"].([]any); ok {
				for _, bl := range b {
					if m, ok := bl.(map[string]any); ok {
						if txt, ok := m["text"].(string); ok && strings.TrimSpace(txt) != "" {
							texts = append(texts, txt)
						}
					}
				}
			}
			for _, k := range []string{"reply", "tail", "text", "output", "assistant", "excerpt"} {
				if s, ok := t[k].(string); ok && strings.TrimSpace(s) != "" {
					texts = append(texts, s)
				}
			}
			for _, k := range []string{"history", "messages", "terminal", "turn", "result", "data"} {
				if sub, ok := t[k]; ok {
					walk(sub, depth+1)
				}
			}
		case []any:
			for _, it := range t {
				walk(it, depth+1)
			}
		}
	}
	walk(v, 0)
	if len(texts) == 0 {
		return ""
	}
	txt := strings.TrimSpace(texts[len(texts)-1])
	lines := strings.Split(txt, "\n")
	if len(lines) > 8 {
		txt = strings.Join(lines[:8], "\n")
	}
	if len(txt) > 420 {
		r := []rune(txt)
		txt = string(r[:420]) + "…"
	}
	return txt
}

func compareDiffLines(text string, limit int) ([]string, int) {
	all := strings.Split(strings.TrimRight(text, "\n"), "\n")
	var out []string
	for _, l := range all {
		if strings.HasPrefix(l, "diff --git") || strings.HasPrefix(l, "index ") || strings.HasPrefix(l, "--- ") || strings.HasPrefix(l, "+++ ") {
			continue
		}
		out = append(out, l)
	}
	if len(out) > limit {
		return out[:limit], len(out) - limit
	}
	return out, 0
}

func compareStatusKey(t bridge.TaskRow) (string, string) {
	kind := t.Status
	if t.RowStatus != nil && t.RowStatus.Kind != "" {
		kind = t.RowStatus.Kind
	}
	switch kind {
	case "working", "waiting", "error", "done", "idle":
		return "files.compare.status" + strings.ToUpper(kind[:1]) + kind[1:], kind
	}
	return "files.compare.statusIdle", "idle"
}

func compareBody(app *state.App, m *Model) {
	sz := typeScale(app)
	ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Padding(16)).Children(func() {
		ui.Column().Style(s.Width(s.Fill), s.Gap(12)).Children(func() {
			ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(10)).Children(func() {
				ui.Text(func() string { return i18n.T("files.compare.title") }).Style(
					s.FontSize(sz.Title), s.FontWeight(s.Bold),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				ui.Text(func() string {
					m.compareRev.Get()
					return fmt.Sprintf(i18n.T("files.compare.attempts"), len(m.compareAttempts))
				}).Style(s.FontSize(sz.Meta), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
				ui.Show(func() bool { m.compareRev.Get(); return m.compareNotice != "" }, func() {
					ui.Text(func() string { m.compareRev.Get(); return m.compareNotice }).Style(
						s.FontSize(sz.Meta), s.TextColor(func() s.Color { return app.Palette.Get().Success }),
					)
				}, func() {})
			})
			ui.Show(func() bool { m.compareRev.Get(); return m.compareErr != "" }, func() {
				ui.Text(func() string { m.compareRev.Get(); return m.compareErr }).Style(
					s.FontSize(sz.Meta), s.TextColor(func() s.Color { return app.Palette.Get().Error }),
				)
			}, func() {})
			ui.Show(func() bool { m.compareRev.Get(); return m.compareBusy && len(m.compareAttempts) == 0 }, func() {
				pendingRows(app, 8, 80, 0, 0, 0, 0)
			}, func() {
				ui.Show(func() bool { m.compareRev.Get(); return len(m.compareAttempts) == 0 }, func() {
					hintRow(app, func() string { return i18n.T("files.compare.empty") })
				}, func() {
					ui.Box().Style(
						s.Width(s.Fill), s.Grow(1), s.MinHeight(0),
						s.Overflow(s.ScrollX), s.Direction(s.Horizontal),
					).Children(func() {
						ui.Row().Style(s.Gap(12), s.Align(s.Start)).Children(func() {
							m.compareRev.Get()
							for _, a := range m.compareAttempts {
								a := a
								ui.Column().Style(s.Width(330), s.NoShrink(true)).Children(func() {
									compareCard(app, m, a)
								})
							}
						})
					})
				})
			})
		})
	})
}

func compareCard(app *state.App, m *Model, a compareAttempt) {
	sz := typeScale(app)
	pal := app.Palette.Get()
	t := a.Task
	title := t.Name()
	if title == "" {
		title = t.Branch
	}
	ui.Column().Style(
		s.Width(s.Fill), s.Padding(10), s.Gap(6), s.Radius(10),
		s.Background(pal.Paper), s.BorderWidth(1), s.BorderColor(pal.Line),
	).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(8)).Children(func() {
			ui.Text(title).Style(
				s.FontSize(sz.Title), s.FontWeight(s.Medium), s.Grow(1), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			if t.Kept {
				ui.Text(func() string { return i18n.T("files.compare.kept") }).Style(
					s.FontSize(sz.Meta), s.TextColor(func() s.Color { return app.Palette.Get().Success }),
				)
			}
		})
		ui.Row().Style(s.Align(s.Center), s.Gap(8), s.Wrap(true)).Children(func() {
			statusKey, _ := compareStatusKey(t)
			ui.Text(func() string { return i18n.T(statusKey) }).Style(
				s.FontSize(sz.Meta), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			if t.Engine != nil {
				name := t.Engine.Name
				if name == "" {
					name = t.Engine.ID
				}
				ui.Text(name).Style(
					s.FontSize(sz.Meta), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			}
			if t.Branch != "" {
				ui.Text(t.Branch).Style(
					s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
			}
		})
		if a.Verdict != "" {
			ui.Text(compareVerdictText(a)).Style(
				s.FontSize(sz.Meta),
				s.TextColor(func() s.Color {
					switch a.Verdict {
					case "PASS":
						return app.Palette.Get().Success
					case "WARN", "BLOCK":
						return app.Palette.Get().Warning
					}
					return app.Palette.Get().Muted
				}),
			)
		}
		if a.Err != "" {
			ui.Text(a.Err).Style(s.FontSize(sz.Meta), s.TextColor(func() s.Color { return app.Palette.Get().Error }))
		}
		reply := a.Reply
		if reply == "" {
			reply = i18n.T("files.compare.noReply")
		}
		ui.Text(reply).Style(
			s.FontSize(sz.Body), s.MaxHeight(92), s.Overflow(s.Clip),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(8)).Children(func() {
			if len(a.Files) == 0 {
				ui.Text(func() string { return i18n.T("files.compare.noChanges") }).Style(
					s.FontSize(sz.Meta), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			} else {
				added, deleted := 0, 0
				for _, f := range a.Files {
					if f.Added != nil {
						added += *f.Added
					}
					if f.Deleted != nil {
						deleted += *f.Deleted
					}
				}
				ui.Text(fmt.Sprintf(i18n.T("files.compare.files"), len(a.Files))).Style(
					s.FontSize(sz.Meta), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
				ui.Text(fmt.Sprintf("+%d", added)).Style(s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.TextColor(func() s.Color { return app.Palette.Get().Success }))
				ui.Show(func() bool { return deleted > 0 }, func() {
					ui.Text(fmt.Sprintf("−%d", deleted)).Style(s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.TextColor(func() s.Color { return app.Palette.Get().Warning }))
				}, func() {})
			}
		})
		for _, dl := range a.Diff {
			ui.Text(dl).Style(
				s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.SingleLine(true),
				s.TextColor(func() s.Color {
					switch {
					case strings.HasPrefix(dl, "+++"), strings.HasPrefix(dl, "---"):
						return app.Palette.Get().Muted
					case strings.HasPrefix(dl, "+"):
						return app.Palette.Get().Success
					case strings.HasPrefix(dl, "-"):
						return app.Palette.Get().DiffRemoved
					case strings.HasPrefix(dl, "@@"):
						return app.Palette.Get().Muted
					}
					return app.Palette.Get().Ink
				}),
			)
		}
		if a.More > 0 {
			ui.Text(fmt.Sprintf(i18n.T("files.compare.moreLines"), a.More)).Style(
				s.FontSize(sz.Meta), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		}
		ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(8)).Children(func() {
			label := i18n.T("files.compare.keep")
			kept := t.Kept
			if kept {
				label = i18n.T("files.compare.unkeep")
			}
			neutralButton(app, func() string { return label }, "compare-keep-"+t.ID, func() {
				m.keepAttempt(t, !kept)
			}, false)
			neutralButton(app, func() string { return i18n.T("files.compare.open") }, "compare-open-"+t.ID, func() {
				app.Selected.Set(t.ID)
				app.Page.Set("")
			}, false)
		})
	})
}

func compareVerdictText(a compareAttempt) string {
	var text string
	switch a.Verdict {
	case "PASS":
		text = i18n.Peek("files.compare.verdictPass")
	case "WARN":
		text = fmt.Sprintf(i18n.Peek("files.compare.verdictWarn"), a.Finding)
	case "BLOCK":
		text = fmt.Sprintf(i18n.Peek("files.compare.verdictBlock"), a.Finding)
	case "SKIPPED":
		text = i18n.Peek("files.compare.verdictSkipped")
	default:
		text = a.Verdict
	}
	if !a.Current {
		text = fmt.Sprintf(i18n.Peek("files.compare.outdated"), text)
	}
	return text
}

func (m *Model) keepAttempt(t bridge.TaskRow, keep bool) {
	m.async(func() error {
		return m.do("task.keep", map[string]any{"taskId": t.ID, "kept": keep}, nil)
	}, func(err error) {
		m.dispatch(func() {
			if err != nil {
				m.compareNotice = fmt.Sprintf(i18n.Peek("files.compare.keepFailed"), errorText(err))
			} else if keep {
				m.compareNotice = fmt.Sprintf(i18n.Peek("files.compare.keptToast"), t.Name())
			} else {
				m.compareNotice = fmt.Sprintf(i18n.Peek("files.compare.unkeptToast"), t.Name())
			}
			m.compareSig = ""
			m.compareRev.Set(m.compareRev.Peek() + 1)
			m.loadCompare(m.app)
		})
	})
}
