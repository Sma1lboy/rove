package files

import (
	"encoding/json"
	"fmt"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

const (
	overlapPage  = 4
	overlapLimit = 12
	overlapTTL   = 60 * time.Second
)

type overlapCacheRow struct {
	Files []diffFileRow
}

type overlapMatch struct {
	Task  state.Task
	Here  diffFileRow
	There diffFileRow
}

type overlapSnap struct {
	revision string
	peers    []state.Task
	at       time.Time
}

func overlapAvailable(t state.Task) bool {
	return !t.NoProject && !t.NoWorktree && !t.Archived && !t.Deleting && (t.Machine == nil || !t.Machine.Stale)
}

func machineID(t state.Task) string {
	if t.Machine == nil {
		return ""
	}
	return t.Machine.ID
}

func checkoutKey(t state.Task) string {
	at := t.Workspace
	if at == "" {
		at = t.SharesWorkspace
	}
	if at == "" {
		at = t.ID
	}
	return machineID(t) + "\x00" + t.WorkspaceOn + "\x00" + at
}

func overlapPeers(tasks []state.Task, cur state.Task) []state.Task {
	if !overlapAvailable(cur) {
		return nil
	}
	seen := map[string]bool{checkoutKey(cur): true}
	var out []state.Task
	for _, t := range tasks {
		if t.ID == cur.ID || !overlapAvailable(t) {
			continue
		}
		same := false
		if cur.RepoID != "" && t.RepoID != "" {
			same = cur.RepoID == t.RepoID
		} else if cur.Repo != "" {
			same = cur.Repo == t.Repo && machineID(cur) == machineID(t) && cur.WorkspaceOn == t.WorkspaceOn
		}
		key := checkoutKey(t)
		if same && !seen[key] {
			seen[key] = true
			out = append(out, t)
		}
	}
	return out
}

func overlapRevision(rows []state.Task) string {
	parts := make([]any, 0, len(rows))
	for _, t := range rows {
		parts = append(parts, []any{t.ID, checkoutKey(t), t.Branch, t.BaseRef, t.Changes})
	}
	data, _ := json.Marshal(parts)
	return string(data)
}

func (m *Model) currentTask(id string) (bridge.TaskRow, bool) {
	for _, t := range m.app.Tasks.Peek() {
		if t.ID == id {
			return t, true
		}
	}
	return bridge.TaskRow{}, false
}

func (m *Model) overlapNow(id string) (string, []state.Task) {
	cur, ok := m.stateTask(id)
	if !ok {
		return "", nil
	}
	others := overlapPeers(m.app.Payload.Peek().Tasks, cur)
	return overlapRevision(append([]state.Task{cur}, others...)), others
}

func (m *Model) overlapStale(s *session) bool {
	snap := s.dui.overlap
	if snap.revision == "" {
		return false
	}
	rev, _ := m.overlapNow(s.id)
	return rev != snap.revision || time.Since(snap.at) >= overlapTTL
}

func (m *Model) ensureOverlap(s *session) {
	if !s.diffLoaded || s.overlapBusy {
		return
	}
	if s.dui.overlap.revision == "" {
		rev, others := m.overlapNow(s.id)
		if rev == "" {
			return
		}
		s.dui.overlap = overlapSnap{revision: rev, peers: others, at: time.Now()}
		if m.ctx != nil && len(others) > 0 {
			m.ctx.After(overlapTTL, func() { m.bump(s) })
		}
	}
	peers := s.dui.overlap.peers
	s.overlapPeers = len(peers)
	if len(peers) == 0 || m.overlapStale(s) {
		return
	}
	if s.overlapOffset >= len(peers) {
		s.overlapOffset = 0
	}
	key := fmt.Sprintf("%s|%d", s.diffSig, s.overlapOffset)
	if s.overlapLoaded && s.overlapSig == key {
		return
	}
	s.overlapBusy = true
	s.overlapSig = key
	offset := s.overlapOffset
	page := peers[offset:min(offset+overlapPage, len(peers))]
	mine := map[string]diffFileRow{}
	for _, row := range s.diffRows {
		mine[row.Path] = row
	}
	cached := map[string]overlapCacheRow{}
	for k, v := range m.overlapCache {
		cached[k] = v
	}
	var matches []overlapMatch
	fetched := map[string]overlapCacheRow{}
	count, failed := 0, 0
	m.async(func() error {
		for _, task := range page {
			rows, ok := cached[task.ID]
			if !ok {
				var reply diffFilesReply
				if err := m.do("diff.files", map[string]any{"taskId": task.ID}, &reply); err != nil {
					failed++
					continue
				}
				rows = overlapCacheRow{Files: reply.Files}
				fetched[task.ID] = rows
			}
			for _, there := range rows.Files {
				here, ok := mine[there.Path]
				if !ok {
					continue
				}
				count++
				if len(matches) < overlapLimit {
					matches = append(matches, overlapMatch{Task: task, Here: here, There: there})
				}
			}
		}
		return nil
	}, func(error) {
		s.overlapBusy = false
		if s.overlapOffset != offset || s.overlapSig != key {
			return
		}
		for k, v := range fetched {
			m.overlapCache[k] = v
		}
		s.overlapLoaded = true
		s.overlapMatches, s.overlapCount, s.overlapFailed = matches, count, failed
		m.bump(s)
	})
}

func (m *Model) resetOverlap(s *session) {
	s.overlapLoaded = false
	s.overlapSig = ""
	s.overlapMatches = nil
	s.overlapCount = 0
	s.overlapFailed = 0
}

func (m *Model) refreshOverlap(s *session) {
	m.overlapCache = map[string]overlapCacheRow{}
	m.resetOverlap(s)
	s.overlapOffset = 0
	s.dui.overlap = overlapSnap{}
	m.ensureOverlap(s)
	m.reloadDiff(s)
	m.bump(s)
}

func (m *Model) pageOverlap(s *session) {
	s.overlapOffset += overlapPage
	if s.overlapOffset >= len(s.dui.overlap.peers) {
		s.overlapOffset = 0
	}
	m.resetOverlap(s)
	m.bump(s)
	m.ensureOverlap(s)
}

func overlapState(row diffFileRow) string {
	if row.Status == "U" {
		return i18n.Peek("files.overlapUnmerged")
	}
	if row.Committed != nil {
		return i18n.Peek("files.overlapBoth")
	}
	if row.Scope == "branch" {
		return i18n.Peek("files.overlapCommitted")
	}
	return i18n.Peek("files.overlapLocal")
}

func (m *Model) openOverlap(mt overlapMatch) {
	m.app.Selected.Set(mt.Task.ID)
	ts := m.session(mt.Task.ID)
	if mt.There.Scope == "branch" {
		ts.scope.Set(scopeCommitted)
	} else {
		ts.scope.Set(scopeWorking)
	}
	ts.locatePath = mt.There.Path
	ts.foldChoice[mt.There.Path] = false
	m.app.RightPanel.Set("changes")
	m.bump(ts)
}

func overlapStrip(app *state.App, m *Model, sess *session) {
	ui.DynamicOn(func() string {
		return fmt.Sprintf("%s|%d|%d|%d|%d|%d|%d|%d", i18n.Current(), sess.rev.Get(), app.Payload.Get().Rev, sess.scope.Get(), sess.overlapOffset, sess.overlapCount, len(sess.overlapMatches), sess.overlapFailed)
	}, func(_ string) {
		peers := sess.dui.overlap.peers
		if len(peers) == 0 || sess.scope.Peek() == scopeTurn {
			return
		}
		stale := m.overlapStale(sess)
		paged := len(peers) > overlapPage
		if !stale && (!sess.overlapLoaded || !paged && sess.overlapCount == 0 && sess.overlapFailed == 0) {
			return
		}
		overlapBody(app, m, sess, stale, paged)
	})
}

func overlapNote(app *state.App, text string) {
	ui.Text(text).Style(
		s.Padding(0, 4), s.FontSize(kit.Type(app).Meta),
		s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
	)
}

func overlapBody(app *state.App, m *Model, sess *session, stale, paged bool) {
	sz := kit.Type(app)
	peers := sess.dui.overlap.peers
	ui.Column().Style(
		s.Width(s.Fill), s.Padding(4, 8),
		s.BorderWidth(1, 0, 1, 0),
		s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
	).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Height(24), s.Align(s.Center), s.Gap(4)).Children(func() {
			title := "files.overlapCheckSessions"
			if stale {
				title = "files.overlapOutdated"
			} else if sess.overlapCount > 0 {
				title = "files.overlapSame"
			}
			ui.Text(i18n.Peek(title)).Tooltip(i18n.Peek("files.overlapHint")).Style(
				s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.Grow(1), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			if paged && !stale {
				start := sess.overlapOffset + 1
				end := min(sess.overlapOffset+overlapPage, len(peers))
				next := fmt.Sprintf(i18n.Peek("files.overlapNext"), start, end, len(peers))
				ui.ButtonBase().
					Key("overlap-next").
					Role(ui.RoleButton).
					Label(next).
					Tooltip(next).
					OnClick(func() { m.pageOverlap(sess) }).
					Style(s.Height(22), s.Padding(0, 4), s.Radius(6), s.Gap(4), s.Align(s.Center), s.Cursor(s.CursorPointer)).
					Children(func() {
						muted := s.TextColor(func() s.Color { return app.Palette.Get().Muted })
						ui.Text(fmt.Sprintf("%d–%d / %d", start, end, len(peers))).Style(s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.SingleLine(true), muted)
						fileIcon("chevron-down").Style(s.Width(10), s.Height(10), s.Rotate(-90), muted)
					})
			}
			iconButton(app, "refresh", "files.overlapRecheck", "overlap-refresh", func() { m.refreshOverlap(sess) })
		})
		if stale {
			return
		}
		ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(144)).Children(func() {
			ui.Column().Style(s.Width(s.Fill)).Children(func() {
				if sess.overlapFailed > 0 {
					overlapNote(app, fmt.Sprintf(i18n.Peek("files.overlapUnavailable"), sess.overlapFailed))
				}
				for _, task := range peers[min(sess.overlapOffset, len(peers)):min(sess.overlapOffset+overlapPage, len(peers))] {
					label := task.Name()
					if label == "" {
						label = task.Branch
					}
					if label == "" {
						label = task.ID
					}
					titled := false
					for _, mt := range sess.overlapMatches {
						if mt.Task.ID != task.ID {
							continue
						}
						if !titled {
							titled = true
							ui.Text(label).Tooltip(label).Style(
								s.Padding(2, 4), s.FontSize(sz.Meta), s.SingleLine(true),
								s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
							)
						}
						overlapMatchRow(app, m, mt, label)
					}
				}
				if sess.overlapCount > len(sess.overlapMatches) {
					overlapNote(app, fmt.Sprintf(i18n.Peek("files.overlapMore"), sess.overlapCount-len(sess.overlapMatches)))
				}
			})
		})
	})
}

func overlapMatchRow(app *state.App, m *Model, mt overlapMatch, label string) {
	sz := kit.Type(app)
	hover := ui.NewSignal(false)
	idx := strings.LastIndexByte(mt.Here.Path, '/') + 1
	dir, name := mt.Here.Path[:idx], mt.Here.Path[idx:]
	local, other := overlapState(mt.Here), overlapState(mt.There)
	stateText := local
	if local != other {
		stateText = local + " → " + other
	}
	full := fmt.Sprintf("%s (%s) → %s (%s)", mt.Here.Path, local, label, other)
	ui.ButtonBase().
		Key("overlap:"+mt.Here.Path+":"+mt.Task.ID).
		Role(ui.RoleButton).
		Label(full).
		Tooltip(full).
		OnHover(hover.Set).
		OnClick(func() { m.openOverlap(mt) }).
		Style(
			s.Height(24), s.Width(s.Fill), s.Radius(6), s.Padding(0, 4), s.Gap(8),
			s.Align(s.Center), s.Cursor(s.CursorPointer),
			s.Background(func() s.Color {
				if hover.Get() {
					return app.Palette.Get().Hover
				}
				return s.Transparent
			}),
		).
		Children(func() {
			ui.Row().Style(s.Grow(1), s.MinWidth(0), s.Align(s.Center)).Children(func() {
				if dir != "" {
					ui.Text(dir).Style(
						s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.SingleLine(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
					)
				}
				ui.Text(name).Style(
					s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
			})
			ui.Text(stateText).Style(
				s.FontSize(sz.Meta), s.NoShrink(true), s.SingleLine(true),
				s.TextColor(func() s.Color {
					if mt.Here.Status == "U" || mt.There.Status == "U" {
						return app.Palette.Get().Error
					}
					return app.Palette.Get().Muted
				}),
			)
		})
}
