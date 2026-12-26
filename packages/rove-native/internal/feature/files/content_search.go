package files

import (
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/egoist/mygo/ui/editor"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
)

const (
	searchFileMaxMB = 128
	searchTyping    = 200 * time.Millisecond
)

type contentRow struct {
	kind   string
	path   string
	hit    searchHit
	count  int
	closed bool
}

func (m *Model) askSearch(s *session, wait time.Duration, again, quiet bool) {
	m.haltSearch(s)
	s.searchSeq++
	seq := s.searchSeq
	q := s.query.Peek()
	s.find.typed = q
	if strings.TrimSpace(q) == "" {
		s.contentHits, s.contentEnd, s.contentErr, s.contentRunning = nil, nil, "", false
		s.find.stale, s.find.enter, s.find.cursor = false, false, 0
		m.bump(s)
		return
	}
	s.find.again, s.find.quiet = again, quiet
	if !quiet {
		s.contentRunning, s.contentEnd, s.contentErr = true, nil, ""
		s.find.stale = len(s.contentHits) > 0
		m.bump(s)
	}
	run := func() {
		s.searchCancel = nil
		m.runContentSearch(s, q, seq)
	}
	if wait > 0 && m.ctx != nil {
		s.searchCancel = m.ctx.After(wait, run)
	} else {
		run()
	}
}

func (m *Model) haltSearch(s *session) {
	if s.searchCancel != nil {
		s.searchCancel()
		s.searchCancel = nil
	}
	token := s.find.token
	if token == "" {
		return
	}
	s.find.token = ""
	var out map[string]any
	m.async(func() error {
		return m.do("files.searchStop", map[string]any{"search": token}, &out)
	}, func(error) {})
}

func (m *Model) stopSearch(s *session) {
	if !s.contentRunning {
		return
	}
	m.haltSearch(s)
	s.searchSeq++
	if s.find.stale {
		s.contentHits = nil
	}
	s.contentRunning, s.find.stale, s.find.enter = false, false, false
	s.contentEnd = &searchEnd{Matches: hitCount(s.contentHits), Files: len(s.contentHits), Stopped: true}
	s.find.at = time.Now()
	m.bump(s)
}

func (m *Model) resumeSearch(s *session) {
	if s.contentRunning && s.searchCancel == nil && s.find.token == "" {
		m.askSearch(s, 0, true, false)
	}
}

func (m *Model) refreshSearch(s *session, changed bool) {
	end := s.contentEnd
	if s.contentRunning || s.find.token != "" || end == nil || end.Stopped || strings.TrimSpace(s.query.Peek()) == "" {
		return
	}
	rest := s.find.took * 20
	if changed {
		rest = s.find.took * 5
	}
	if t, ok := m.taskRow(s.id); ok && t.Machine != nil && !changed {
		rest = max(rest, 30*time.Second)
	}
	if time.Since(s.find.at) >= rest {
		m.askSearch(s, 0, true, true)
	}
}

func (m *Model) runContentSearch(s *session, q string, seq int) {
	if s.searchSeq != seq {
		return
	}
	token := fmt.Sprintf("%.40s-%d", s.id, time.Now().UnixNano())
	s.find.token = token
	args := map[string]any{"taskId": s.id, "query": q, "search": token}
	if s.contentCase {
		args["matchCase"] = true
	}
	if s.contentWord {
		args["wholeWord"] = true
	}
	if s.contentRegex {
		args["regex"] = true
	}
	if s.find.dir != "" {
		args["dir"] = s.find.dir
	}
	quiet, again := s.find.quiet, s.find.again
	fresh := true
	var held []searchFile
	asked := time.Now()
	var reply searchEnd
	m.async(func() error {
		return m.doProgress("files.search", args, &reply, func(line json.RawMessage) {
			m.dispatch(func() {
				files := progressFiles(line)
				if s.searchSeq != seq || len(files) == 0 {
					return
				}
				if quiet {
					held = mergeContentHits(held, files)
					return
				}
				if fresh {
					fresh = false
					s.contentHits, s.find.stale = nil, false
					if !again {
						s.contentClosed, s.find.cursor = nil, 0
					}
				}
				s.contentHits = mergeContentHits(s.contentHits, files)
				m.bump(s)
				if s.find.enter {
					s.find.enter = false
					m.takeResult(s, true)
				}
			})
		})
	}, func(err error) {
		if s.searchSeq != seq {
			return
		}
		s.find.token = ""
		s.contentRunning = false
		s.find.at = time.Now()
		s.find.took = s.find.at.Sub(asked)
		switch {
		case err != nil && quiet:
		case err != nil:
			s.contentErr = searchFailure(err)
			if fresh {
				s.contentHits, s.contentEnd, s.find.stale = nil, nil, false
			} else {
				s.contentEnd = &searchEnd{Matches: hitCount(s.contentHits), Files: len(s.contentHits)}
			}
		default:
			if quiet {
				swapResults(s, held)
			} else if fresh {
				s.contentHits, s.find.stale = nil, false
			}
			end := reply
			s.contentEnd, s.contentErr = &end, ""
		}
		if s.find.enter {
			s.find.enter = false
			m.takeResult(s, true)
		}
		m.bump(s)
	})
}

func searchFailure(err error) string {
	var api *bridge.APIError
	if errors.As(err, &api) && api.Code == "BAD_PATTERN" {
		return i18n.Peek("files.searchBadPattern")
	}
	return errorText(err)
}

func progressFiles(raw json.RawMessage) []searchFile {
	var line string
	if json.Unmarshal(raw, &line) != nil || line == "" {
		return nil
	}
	var files []searchFile
	if json.Unmarshal([]byte(line), &files) != nil {
		return nil
	}
	return files
}

func mergeContentHits(into, batch []searchFile) []searchFile {
	at := make(map[string]int, len(into))
	for i, f := range into {
		at[f.Path] = i
	}
	for _, f := range batch {
		if i, ok := at[f.Path]; ok {
			into[i] = f
			continue
		}
		at[f.Path] = len(into)
		into = append(into, f)
	}
	return into
}

func swapResults(s *session, files []searchFile) {
	var on contentRow
	if rows := contentRows(s); s.find.cursor < len(rows) {
		on = rows[s.find.cursor]
	}
	s.contentHits = files
	for i, r := range contentRows(s) {
		if r.kind == on.kind && r.path == on.path && r.hit.Line == on.hit.Line {
			s.find.cursor = i
			return
		}
	}
}

func contentRows(s *session) []contentRow {
	var rows []contentRow
	for _, f := range s.contentHits {
		closed := s.contentClosed[f.Path]
		rows = append(rows, contentRow{kind: "file", path: f.Path, count: len(f.Hits) + f.More, closed: closed})
		if closed {
			continue
		}
		for _, h := range f.Hits {
			rows = append(rows, contentRow{kind: "hit", path: f.Path, hit: h})
		}
		if f.More > 0 {
			rows = append(rows, contentRow{kind: "more", path: f.Path, count: f.More})
		}
	}
	return rows
}

func (m *Model) moveResult(s *session, by int) {
	rows := contentRows(s)
	for i := s.find.cursor + by; i >= 0 && i < len(rows); i += by {
		if rows[i].kind != "more" {
			s.find.cursor = i
			if s.find.list != nil {
				s.find.list.Reveal(i, 0, 28)
			}
			m.bump(s)
			return
		}
	}
}

func (m *Model) enterResult(s *session) {
	if s.contentRunning && (s.find.stale || len(s.contentHits) == 0) {
		s.find.enter = true
		return
	}
	m.takeResult(s, false)
}

func (m *Model) takeResult(s *session, held bool) {
	rows := contentRows(s)
	if len(rows) == 0 {
		return
	}
	at := min(s.find.cursor, len(rows)-1)
	r := rows[at]
	if held && r.kind == "file" && !r.closed && at+1 < len(rows) {
		r = rows[at+1]
	}
	switch r.kind {
	case "file":
		m.toggleResultFile(s, r.path)
	case "hit":
		m.openFileAtLine(s, resultPath(s, r.path), r.hit.Line)
	}
}

func (m *Model) toggleResultFile(s *session, path string) {
	if s.contentClosed == nil {
		s.contentClosed = map[string]bool{}
	}
	s.contentClosed[path] = !s.contentClosed[path]
	m.bump(s)
}

func allResultsFolded(s *session) bool {
	for _, f := range s.contentHits {
		if !s.contentClosed[f.Path] {
			return false
		}
	}
	return len(s.contentHits) > 0
}

func (m *Model) foldResults(s *session) {
	closed := !allResultsFolded(s)
	s.contentClosed = map[string]bool{}
	for _, f := range s.contentHits {
		s.contentClosed[f.Path] = closed
	}
	s.find.cursor = 0
	m.bump(s)
}

func resultPath(s *session, p string) string {
	if s.find.dir == "" {
		return p
	}
	return underRoot(s.root, strings.TrimSuffix(s.find.dir, "/")+"/"+p)
}

func underRoot(root, p string) string {
	if root == "" {
		return p
	}
	if rest, ok := strings.CutPrefix(p, strings.TrimSuffix(root, "/")+"/"); ok {
		return rest
	}
	return p
}

func hitCount(files []searchFile) int {
	n := 0
	for _, f := range files {
		n += len(f.Hits) + f.More
	}
	return n
}

func formatCount(n int) string {
	out := strconv.Itoa(n)
	for i := len(out) - 3; i > 0; i -= 3 {
		out = out[:i] + "," + out[i:]
	}
	return out
}

func contentSearchStatus(s *session) string {
	if s.contentRunning {
		n := hitCount(s.contentHits)
		if s.find.stale {
			n = 0
		}
		return fmt.Sprintf(i18n.T("files.searchSoFar"), formatCount(n))
	}
	end := s.contentEnd
	if end == nil {
		return ""
	}
	if s.contentErr != "" {
		return fmt.Sprintf(i18n.T("files.searchUnfinished"), formatCount(end.Matches))
	}
	large := ""
	switch {
	case end.TooLarge == 1:
		large = fmt.Sprintf(i18n.T("files.searchTooLargeOne"), searchFileMaxMB)
	case end.TooLarge > 1:
		large = fmt.Sprintf(i18n.T("files.searchTooLarge"), formatCount(end.TooLarge), searchFileMaxMB)
	}
	if end.Matches == 0 && !end.Stopped && !end.TimedOut {
		return strings.TrimSpace(i18n.T("files.searchNoMatches") + " " + large)
	}
	out := i18n.T("files.searchMatchesOne")
	if end.Matches != 1 {
		out = fmt.Sprintf(i18n.T("files.searchMatches"), formatCount(end.Matches))
	}
	if end.Files == 1 {
		out += " " + i18n.T("files.searchInFile")
	} else {
		out += " " + fmt.Sprintf(i18n.T("files.searchInFiles"), formatCount(end.Files))
	}
	switch {
	case end.Stopped:
		out += " · " + i18n.T("files.searchStopped")
	case end.TimedOut:
		out += " · " + i18n.T("files.searchTimedOut")
	case end.Truncated:
		out += " · " + i18n.T("files.searchTruncated")
	}
	return strings.TrimSpace(out + " " + large)
}

func (m *Model) toggleContentOption(s *session, which string) {
	switch which {
	case "case":
		s.contentCase = !s.contentCase
	case "word":
		s.contentWord = !s.contentWord
	case "regex":
		s.contentRegex = !s.contentRegex
	}
	m.askSearch(s, searchTyping, false, false)
}

func (m *Model) openFileAtLine(s *session, path string, line int) {
	m.openFile(s, path)
	if c := s.content; c != nil && line > 0 {
		c.revealLine = line
		if c.ready && c.editor != nil && c.kind != contentMarkdown {
			c.editor.GoTo(editor.Pos{Line: line - 1})
			c.revealLine = 0
		} else {
			m.applyReveal(s, c)
		}
		m.bump(s)
	}
}
