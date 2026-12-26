package files

import (
	"fmt"
	"sort"
	"strconv"
	"strings"
	"time"

	"rove-native/internal/i18n"
)

const (
	panelScopes = iota
	panelBase
	panelTurn
)

type scopeChoice struct {
	value int
	key   string
}

func scopeName(s *session) string {
	switch s.scope.Peek() {
	case scopeAll:
		return i18n.T("files.scopeAll")
	case scopeCommitted:
		return i18n.T("files.scopeCommitted")
	case scopeTurn:
		return i18n.T("files.scopeTurn")
	}
	return i18n.T("files.scopeWorking")
}

func scopeChoices(s *session) []scopeChoice {
	if s.base == "" {
		return []scopeChoice{
			{scopeWorking, "files.scopeWorking"},
			{scopeTurn, "files.scopeTurn"},
		}
	}
	return []scopeChoice{
		{scopeAll, "files.scopeAll"},
		{scopeWorking, "files.scopeWorking"},
		{scopeCommitted, "files.scopeCommitted"},
		{scopeTurn, "files.scopeTurn"},
	}
}

// scopeAgainst is the base or turn the picker compares against: a picked
// base applies to the all-changes scope only.
func scopeAgainst(s *session) string {
	if s.scope.Peek() == scopeTurn {
		return turnLabel(s)
	}
	if s.scope.Peek() == scopeAll && s.pickedBase != "" {
		return s.pickedBase
	}
	return s.base
}

func turnLabel(s *session) string {
	if s.turnShown == nil {
		return i18n.Peek("files.turnLatest")
	}
	if s.turnShown.Live {
		return fmt.Sprintf(i18n.Peek("files.turnLive"), s.turnShown.N)
	}
	return fmt.Sprintf(i18n.Peek("files.turnNumber"), s.turnShown.N)
}

func (m *Model) scopeLabel(s *session) string {
	s.rev.Get()
	shown := ""
	switch s.scope.Peek() {
	case scopeAll:
		shown = i18n.T("files.scopeAll")
	case scopeWorking:
		shown = i18n.T("files.scopeWorking")
	case scopeCommitted:
		shown = i18n.T("files.scopeCommitted")
	case scopeTurn:
		shown = i18n.T("files.scopeTurn")
	}
	if shown == "" {
		shown = i18n.T("files.scopeWorking")
	}
	against := scopeAgainst(s)
	if against == "" {
		return shown
	}
	if s.scope.Peek() == scopeTurn {
		return shown + " · " + against
	}
	return fmt.Sprintf(i18n.T("files.scopeMenu"), against, shown)
}

func (m *Model) ensureRefs(s *session) {
	if s.refsBusy || (s.refs != nil && s.refsErr == "") {
		return
	}
	s.refsBusy = true
	id := s.id
	var reply diffRefsReply
	m.async(func() error {
		return m.do("diff.refs", map[string]any{"taskId": id}, &reply)
	}, func(err error) {
		s.refsBusy = false
		if err != nil {
			s.refsErr = errorText(err)
			if s.refs == nil {
				s.refs = &diffRefsReply{}
			}
		} else {
			s.refsErr = ""
			r := reply
			s.refs = &r
		}
		m.bump(s)
	})
}

func (m *Model) openBasePanel(s *session) {
	s.menuPanel.Set(panelBase)
	s.refQuery.Set("")
	m.ensureRefs(s)
}

func (m *Model) openTurnPanel(s *session) {
	s.menuPanel.Set(panelTurn)
	s.refQuery.Set("")
	m.ensureRefs(s)
}

func (m *Model) pickBase(s *session, ref string) {
	s.menuOpen.Set(false)
	s.pickedBase = ref
	if s.scope.Peek() != scopeAll {
		s.scope.Set(scopeAll)
	}
	m.bump(s)
	m.requestDoc(s, false)
}

func (m *Model) pickTurn(s *session, n int) {
	s.menuOpen.Set(false)
	s.turnPick = n
	if s.scope.Peek() != scopeTurn {
		s.scope.Set(scopeTurn)
	}
	m.bump(s)
	m.requestDoc(s, false)
}

type refChoice struct {
	ref    string
	text   string
	dim    string
	accent bool
}

func baseChoices(s *session, typed string) []refChoice {
	all := []refChoice{{ref: "", text: s.base, dim: i18n.Peek("files.baseDefault"), accent: true}}
	if s.refs != nil {
		add := func(list []string, kind string) {
			for _, ref := range list {
				if ref != s.base {
					all = append(all, refChoice{ref: ref, text: ref, dim: kind})
				}
			}
		}
		add(s.refs.Branches, i18n.Peek("files.baseBranch"))
		add(s.refs.Remotes, i18n.Peek("files.baseRemote"))
		add(s.refs.Tags, i18n.Peek("files.baseTag"))
		for _, c := range s.refs.Commits {
			all = append(all, refChoice{ref: c.SHA, text: c.SHA, dim: c.Subject})
		}
	}
	q := strings.ToLower(strings.TrimSpace(typed))
	if q == "" {
		if len(all) > 40 {
			all = all[:40]
		}
		return all
	}
	type ranked struct {
		c refChoice
		r int
	}
	var hits []ranked
	for _, c := range all {
		t := strings.ToLower(c.text)
		d := strings.ToLower(c.dim)
		r := -1
		switch {
		case t == q:
			r = 0
		case strings.Contains(t, q) || strings.Contains(d, q):
			r = 1
		case segmentsMatch(c.text, q):
			r = 2
		}
		if r >= 0 {
			hits = append(hits, ranked{c, r})
		}
	}
	sort.SliceStable(hits, func(i, j int) bool { return hits[i].r < hits[j].r })
	if len(hits) > 40 {
		hits = hits[:40]
	}
	out := make([]refChoice, 0, len(hits))
	for _, h := range hits {
		out = append(out, h.c)
	}
	return out
}

func segmentsMatch(text, q string) bool {
	for _, seg := range strings.FieldsFunc(strings.ToLower(text), func(r rune) bool {
		return r == '/' || r == '-' || r == '_'
	}) {
		if strings.HasPrefix(seg, q) {
			return true
		}
	}
	return false
}

type turnChoice struct {
	n      int
	text   string
	dim    string
	accent bool
}

func turnChoices(s *session, typed string) []turnChoice {
	all := []turnChoice{{n: 0, text: i18n.Peek("files.turnLatest"), accent: true}}
	if s.refs != nil {
		for i := len(s.refs.Turns) - 1; i >= 0; i-- {
			t := s.refs.Turns[i]
			all = append(all, turnChoice{n: t.N, text: fmt.Sprintf("#%d", t.N), dim: clockOf(t.At)})
		}
	}
	q := strings.TrimPrefix(strings.TrimSpace(typed), "#")
	if q == "" {
		return all
	}
	out := make([]turnChoice, 0, len(all))
	for _, c := range all {
		if c.n > 0 && strings.HasPrefix(strconv.Itoa(c.n), q) {
			out = append(out, c)
		}
	}
	if len(out) > 40 {
		out = out[:40]
	}
	return out
}

func clockOf(at string) string {
	t, err := time.Parse(time.RFC3339, at)
	if err != nil {
		return ""
	}
	t = t.Local()
	now := time.Now()
	if t.Year() == now.Year() && t.YearDay() == now.YearDay() {
		return t.Format("15:04")
	}
	return t.Format("01-02")
}
