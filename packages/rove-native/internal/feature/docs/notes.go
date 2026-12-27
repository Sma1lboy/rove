package docs

import (
	"encoding/json"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
)

type NotePlace struct {
	From   int     `json:"from"`
	To     int     `json:"to"`
	Text   string  `json:"text"`
	Source string  `json:"source"`
	Above  *string `json:"above"`
	Below  *string `json:"below"`
	Fate   string  `json:"fate"`
}

type DocNote struct {
	ID   string `json:"id"`
	Body string `json:"body"`
	NotePlace
}

type noteForm struct {
	Body    string     `json:"body"`
	Editing string     `json:"editing,omitempty"`
	Place   *NotePlace `json:"place,omitempty"`
}

type noteStore struct {
	forms map[string]noteForm
	mu    sync.Mutex
	path  string
	items map[string][]DocNote
	next  int
}

func newNoteStore(stateDir string) *noteStore {
	s := &noteStore{items: map[string][]DocNote{}, forms: map[string]noteForm{}}
	if stateDir != "" {
		s.path = filepath.Join(stateDir, "doc-notes.json")
		data, err := os.ReadFile(s.path)
		if err == nil {
			var saved struct {
				Items map[string][]DocNote `json:"items"`
				Next  int                  `json:"next"`
				Forms map[string]noteForm  `json:"forms"`
			}
			if json.Unmarshal(data, &saved) == nil {
				if saved.Items != nil {
					s.items = saved.Items
				}
				s.next = saved.Next
				if saved.Forms != nil {
					s.forms = saved.Forms
				}
			}
		}
	}
	return s
}

func (s *noteStore) get(key string) []DocNote {
	s.mu.Lock()
	defer s.mu.Unlock()
	return append([]DocNote(nil), s.items[key]...)
}

func (s *noteStore) all() map[string][]DocNote {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make(map[string][]DocNote, len(s.items))
	for k, v := range s.items {
		out[k] = append([]DocNote(nil), v...)
	}
	return out
}

func (s *noteStore) put(key string, notes []DocNote) {
	s.mu.Lock()
	if len(notes) == 0 {
		delete(s.items, key)
	} else {
		s.items[key] = append([]DocNote(nil), notes...)
	}
	s.mu.Unlock()
	s.flush()
}

func (s *noteStore) form(key string) (noteForm, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	f, ok := s.forms[key]
	return f, ok
}

func (s *noteStore) setForm(key string, f noteForm) {
	s.mu.Lock()
	_, had := s.forms[key]
	keep := strings.TrimSpace(f.Body) != ""
	if keep {
		s.forms[key] = f
	} else {
		delete(s.forms, key)
	}
	s.mu.Unlock()
	if keep || had {
		s.flush()
	}
}

func (s *noteStore) newID() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.next++
	return fmt.Sprintf("n%d", s.next)
}

func (s *noteStore) flush() {
	if s.path == "" {
		return
	}
	s.mu.Lock()
	data, err := json.Marshal(struct {
		Items map[string][]DocNote `json:"items"`
		Next  int                  `json:"next"`
		Forms map[string]noteForm  `json:"forms"`
	}{s.items, s.next, s.forms})
	s.mu.Unlock()
	if err != nil {
		return
	}
	_ = os.MkdirAll(filepath.Dir(s.path), 0o700)
	tmp := s.path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o600); err != nil {
		return
	}
	_ = os.Rename(tmp, s.path)
}

func linesOf(text string) []string {
	return strings.Split(strings.ReplaceAll(text, "\r\n", "\n"), "\n")
}

func filledLine(line string) bool { return strings.TrimSpace(line) != "" }

func nextFilled(lines []string, from, step int) *string {
	for i := from; i >= 0 && i < len(lines); i += step {
		if filledLine(lines[i]) {
			v := lines[i]
			return &v
		}
	}
	return nil
}

func nearestLine(lines []string, at int, wanted func(string, int) bool) int {
	best := -1
	for i, line := range lines {
		if wanted(line, i) && (best < 0 || absInt(i-at) < absInt(best-at)) {
			best = i
		}
	}
	return best
}

func around(lines []string, from, to int) (above, below *string) {
	return nextFilled(lines, from-2, -1), nextFilled(lines, to, 1)
}

func placeOf(doc string, from, to int, text string) NotePlace {
	lines := linesOf(doc)
	if from < 1 {
		from = 1
	}
	if to > len(lines) {
		to = len(lines)
	}
	if to < from {
		to = from
	}
	source := ""
	if from-1 < len(lines) {
		end := min(to, len(lines))
		source = strings.Join(lines[from-1:end], "\n")
	}
	above, below := around(lines, from, to)
	return NotePlace{From: from, To: to, Text: text, Source: source, Above: above, Below: below, Fate: "same"}
}

func samePlaceLines(lines []string, place NotePlace) int {
	want := strings.Split(place.Source, "\n")
	best, bestScore := -1, -1.0
	for i := 0; i+len(want) <= len(lines); i++ {
		ok := true
		for k := range want {
			if lines[i+k] != want[k] {
				ok = false
				break
			}
		}
		if !ok {
			continue
		}
		near := 1 / (2 + math.Abs(float64(i+1-place.From)))
		above, below := around(lines, i+1, i+len(want))
		score := near
		if sameStrPtr(above, place.Above) {
			score++
		}
		if sameStrPtr(below, place.Below) {
			score++
		}
		if score > bestScore {
			best = i
			bestScore = score
		}
	}
	return best
}

func sameStrPtr(a, b *string) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return *a == *b
}

func followPlace(place NotePlace, doc string) NotePlace {
	lines := linesOf(doc)
	count := len(strings.Split(place.Source, "\n"))
	if same := samePlaceLines(lines, place); same >= 0 {
		above, below := around(lines, same+1, same+count)
		place.Fate = "same"
		place.Above, place.Below = above, below
		return place
	}
	start := -1
	if place.Above != nil {
		want := *place.Above
		start = nearestLine(lines, place.From-2, func(line string, _ int) bool { return line == want })
	}
	top := start >= 0 || place.Above == nil
	after := -1
	if place.Below != nil {
		want := *place.Below
		after = nearestLine(lines, place.To, func(line string, i int) bool { return i > start && line == want })
	}
	bottom := after >= 0 || place.Below == nil
	size := place.To - place.From + 1
	var first, last int
	if top {
		first = start + 1
	} else {
		first = after - size
	}
	if after >= 0 {
		last = after - 1
	} else if bottom {
		last = len(lines) - 1
	} else {
		last = start + size
	}
	if !top && after < 0 {
		own := map[string]bool{}
		for _, line := range strings.Split(place.Source, "\n") {
			if filledLine(line) {
				own[line] = true
			}
		}
		first = nearestLine(lines, place.From-1, func(line string, _ int) bool { return own[line] })
		last = first
	}
	first = max(first, 0)
	last = min(last, len(lines)-1)
	for first <= last && !filledLine(lines[first]) {
		first++
	}
	for last >= first && !filledLine(lines[last]) {
		last--
	}
	if last < first {
		place.Fate = "gone"
		return place
	}
	above, below := around(lines, first+1, last+1)
	place.Fate = "changed"
	place.From, place.To = first+1, last+1
	place.Above, place.Below = above, below
	return place
}

func (s *noteStore) add(key string, place NotePlace, body string) bool {
	body = strings.TrimSpace(body)
	if body == "" {
		return false
	}
	notes := s.get(key)
	notes = append(notes, DocNote{ID: s.newID(), Body: body, NotePlace: place})
	s.put(key, notes)
	return true
}

func (s *noteStore) edit(key, id, body string) bool {
	body = strings.TrimSpace(body)
	if body == "" {
		return false
	}
	notes := s.get(key)
	for i := range notes {
		if notes[i].ID == id {
			notes[i].Body = body
			s.put(key, notes)
			return true
		}
	}
	return false
}

func (s *noteStore) drop(key string, ids map[string]bool) {
	notes := s.get(key)
	out := notes[:0]
	for _, n := range notes {
		if !ids[n.ID] {
			out = append(out, n)
		}
	}
	s.put(key, out)
}

func (s *noteStore) dropSent(key string, sent []DocNote) {
	notes := s.get(key)
	out := notes[:0]
	for _, n := range notes {
		keep := true
		for _, one := range sent {
			if one.ID == n.ID && one.Body == n.Body {
				keep = false
				break
			}
		}
		if keep {
			out = append(out, n)
		}
	}
	s.put(key, out)
}

func (s *noteStore) move(from, to string) {
	if from == to {
		return
	}
	if f, ok := s.form(from); ok {
		s.setForm(to, f)
		s.setForm(from, noteForm{})
	}
	moving := s.get(from)
	if len(moving) == 0 {
		return
	}
	s.put(from, nil)
	toNotes := s.get(to)
	s.put(to, append(toNotes, moving...))
}

func (s *noteStore) followNotes(key, doc string, onChange func()) {
	notes := s.get(key)
	if len(notes) == 0 {
		return
	}
	next := make([]DocNote, len(notes))
	changed := false
	for i, n := range notes {
		next[i] = n
		next[i].NotePlace = followPlace(n.NotePlace, doc)
		if !sameNotePlace(n.NotePlace, next[i].NotePlace) {
			changed = true
		}
	}
	if changed {
		s.put(key, next)
		if onChange != nil {
			onChange()
		}
	}
}

func sameNotePlace(a, b NotePlace) bool {
	return a.From == b.From && a.To == b.To && a.Fate == b.Fate && sameStrPtr(a.Above, b.Above) && sameStrPtr(a.Below, b.Below)
}

func absInt(n int) int {
	if n < 0 {
		return -n
	}
	return n
}

func replyQuote(text string) string {
	if text == "" {
		return ""
	}
	lines := strings.Split(text, "\n")
	for i, line := range lines {
		lines[i] = "> " + line
	}
	return strings.Join(lines, "\n")
}

func linesLabel(place NotePlace) string {
	if place.Fate == "gone" {
		return trPeek("docNotes.gone")
	}
	if place.From == place.To {
		return fill(trPeek("docNotes.line"), "line", fmt.Sprint(place.From))
	}
	return fillMap(trPeek("docNotes.lines"), map[string]string{"from": fmt.Sprint(place.From), "to": fmt.Sprint(place.To)})
}

func notesMessage(path string, notes []DocNote) string {
	list := append([]DocNote(nil), notes...)
	sort.SliceStable(list, func(i, j int) bool { return list[i].From < list[j].From })
	blocks := make([]string, 0, len(list)+1)
	blocks = append(blocks, fill(trPeek("docNotes.message"), "path", path))
	for i, note := range list {
		text := note.Text
		if runes := []rune(text); len(runes) > 1500 {
			text = string(runes[:1500]) + "…"
		}
		quoted := replyQuote(text)
		since := ""
		if note.Fate == "changed" {
			since = " " + trPeek("docNotes.messageChanged")
		}
		blocks = append(blocks, fmt.Sprintf("%d. %s%s\n%s\n%s", i+1, linesLabel(note.NotePlace), since, strings.TrimRight(quoted, "\n"), note.Body))
	}
	return strings.Join(blocks, "\n\n")
}
