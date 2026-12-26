package files

import (
	"encoding/json"
	"fmt"
	"strings"

	"rove-native/internal/i18n"
)

const searchFileMaxMB = 128

type contentRow struct {
	kind   string
	path   string
	hit    searchHit
	index  int
	count  int
	more   int
	closed bool
}

func (m *Model) runContentSearch(s *session, q string, seq int) {
	id := s.id
	token := id
	if len(token) > 64 {
		token = token[:64]
	}
	args := map[string]any{"taskId": id, "query": q, "search": token}
	if s.contentCase {
		args["matchCase"] = true
	}
	if s.contentWord {
		args["wholeWord"] = true
	}
	if s.contentRegex {
		args["regex"] = true
	}
	var reply searchEnd
	m.async(func() error {
		return m.doProgress("files.search", args, &reply, func(line json.RawMessage) {
			m.dispatch(func() { m.applyContentProgress(s, seq, line) })
		})
	}, func(err error) {
		if s.searchSeq != seq {
			return
		}
		s.contentRunning = false
		if err != nil {
			s.contentErr = errorText(err)
			m.bump(s)
			return
		}
		end := reply
		s.contentEnd = &end
		m.bump(s)
	})
}

func (m *Model) applyContentProgress(s *session, seq int, raw json.RawMessage) {
	if s.searchSeq != seq {
		return
	}
	var line string
	if json.Unmarshal(raw, &line) != nil || line == "" {
		return
	}
	var files []searchFile
	if json.Unmarshal([]byte(line), &files) != nil || len(files) == 0 {
		return
	}
	mergeContentHits(s, files)
	m.bump(s)
}

func mergeContentHits(s *session, batch []searchFile) {
	at := make(map[string]int, len(s.contentHits))
	for i, f := range s.contentHits {
		at[f.Path] = i
	}
	for _, f := range batch {
		if i, ok := at[f.Path]; ok {
			s.contentHits[i] = f
			continue
		}
		at[f.Path] = len(s.contentHits)
		s.contentHits = append(s.contentHits, f)
	}
}

func contentRows(s *session) []contentRow {
	var rows []contentRow
	for _, f := range s.contentHits {
		closed := s.contentClosed[f.Path]
		rows = append(rows, contentRow{kind: "file", path: f.Path, count: len(f.Hits) + f.More, more: f.More, closed: closed})
		if closed {
			continue
		}
		for i, h := range f.Hits {
			rows = append(rows, contentRow{kind: "hit", path: f.Path, hit: h, index: i, count: len(f.Hits) + f.More, more: f.More})
		}
	}
	return rows
}

func searchSoFar(s *session) int {
	if s.contentEnd != nil {
		return s.contentEnd.Matches
	}
	n := 0
	for _, f := range s.contentHits {
		n += len(f.Hits) + f.More
	}
	return n
}

func contentSearchStatus(s *session) string {
	if s.contentRunning {
		return fmt.Sprintf(i18n.T("files.searchSoFar"), searchSoFar(s))
	}
	end := s.contentEnd
	if end == nil || end.Matches == 0 {
		return i18n.T("files.searchNoMatches")
	}
	out := i18n.T("files.searchMatchesOne")
	if end.Matches != 1 {
		out = fmt.Sprintf(i18n.T("files.searchMatches"), end.Matches)
	}
	if end.Files == 1 {
		out += " " + i18n.T("files.searchInFile")
	} else {
		out += " " + fmt.Sprintf(i18n.T("files.searchInFiles"), end.Files)
	}
	switch {
	case end.Stopped:
		out += " " + i18n.T("files.searchStopped")
	case end.TimedOut:
		out += " " + i18n.T("files.searchTimedOut")
	case end.Truncated:
		out += " " + i18n.T("files.searchTruncated")
	}
	if end.TooLarge > 0 {
		out += " " + fmt.Sprintf(i18n.T("files.searchTooLarge"), end.TooLarge, searchFileMaxMB)
	}
	return out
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
	if q := s.query.Peek(); strings.TrimSpace(q) != "" {
		m.queryChanged(s, q)
	} else {
		m.bump(s)
	}
}

func (m *Model) openFileAtLine(s *session, path string, line int) {
	m.openFile(s, path)
	if c := s.content; c != nil && line > 0 {
		c.revealLine = line
		m.bump(s)
	}
}

func splitPathName(p string) (name, dir string) {
	i := strings.LastIndexByte(p, '/')
	if i < 0 {
		return p, ""
	}
	return p[i+1:], strings.TrimSuffix(p[:i], "/") + "/"
}
