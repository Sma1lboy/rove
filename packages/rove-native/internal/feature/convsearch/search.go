// Package convsearch searches what was said across every session and opens a hit.
package convsearch

import (
	"context"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/kit"
	"rove-native/internal/state"
)

const (
	MinChars = 2
	maxHits  = 100
	debounce = 300 * time.Millisecond
)

type Hit struct {
	TaskID    string `json:"taskId"`
	Title     string `json:"title"`
	TabID     string `json:"tabId"`
	SessionID string `json:"sessionId"`
	Machine   string `json:"machine"`
	Role      string `json:"role"`
	At        string `json:"at"`
	Snippet   string `json:"snippet"`
}

// Key names a hit the same way across replies, so a selection can follow it.
func (h Hit) Key() string {
	return strings.Join([]string{"hit", h.TaskID, h.TabID, h.SessionID, h.Role, h.At}, ":")
}

type Missed struct {
	Machine string `json:"machine"`
	Reason  string `json:"reason"`
}

type Skip struct {
	TaskID string `json:"taskId"`
}

type reply struct {
	Matches     []Hit    `json:"matches"`
	Skipped     []Skip   `json:"skipped"`
	Truncated   bool     `json:"truncated"`
	NotSearched []Missed `json:"notSearched"`
}

type Kind int

const (
	Idle Kind = iota
	Searching
	Done
	Failed
)

type State struct {
	Kind    Kind
	Query   string
	Waiting bool
	Message string
	reply
}

func (st State) Hits() []Hit {
	if st.Kind != Done {
		return nil
	}
	return st.Matches
}

type Search struct {
	app    *state.App
	repo   string
	State  *ui.Signal[State]
	turn   int
	query  string
	timer  *time.Timer
	cancel context.CancelFunc
}

var searches sync.Map

// For returns the search one surface keeps: key tells surfaces apart.
func For(app *state.App, key string) *Search {
	type id struct {
		app *state.App
		key string
	}
	v, loaded := searches.LoadOrStore(id{app, key}, &Search{app: app, State: ui.NewSignalFunc(State{}, nil)})
	s := v.(*Search)
	if !loaded {
		app.Client.OnOpen(func() { app.Post(s.retry) })
	}
	return s
}

// Pending reports that the results for query are not all here yet.
func (s *Search) Pending(query string) bool {
	q := strings.TrimSpace(query)
	if utf8.RuneCountInString(q) < MinChars {
		return false
	}
	st := s.State.Peek()
	return !((st.Kind == Done || st.Kind == Failed) && st.Query == q && !st.Waiting)
}

func (s *Search) Stop() {
	s.turn++
	s.query = ""
	if s.timer != nil {
		s.timer.Stop()
		s.timer = nil
	}
	if s.cancel != nil {
		s.cancel()
		s.cancel = nil
	}
}

func (s *Search) retry() {
	if s.State.Peek().Kind != Failed {
		return
	}
	q, repo := s.query, s.repo
	s.query = ""
	s.Run(q, repo)
}

func (s *Search) Reset() {
	s.Stop()
	s.State.Set(State{})
}

// Run searches text in repo, or everywhere when repo is empty, after a pause in typing.
func (s *Search) Run(text, repo string) {
	q := strings.TrimSpace(text)
	if q == s.query && repo == s.repo && q != "" {
		return
	}
	s.Stop()
	s.query, s.repo = q, repo
	if utf8.RuneCountInString(q) < MinChars {
		s.State.Set(State{})
		return
	}
	turn := s.turn
	ctx, cancel := context.WithCancel(context.Background())
	s.cancel = cancel
	s.timer = time.AfterFunc(debounce, func() {
		s.app.Post(func() {
			if turn == s.turn {
				s.start(ctx, turn, q, repo)
			}
		})
	})
}

func (s *Search) start(ctx context.Context, turn int, q, repo string) {
	s.State.Set(State{Kind: Searching, Query: q})
	there := make(chan *reply, 1)
	go func() {
		out, err := s.ask(ctx, "sessions.searchElsewhere", q, repo)
		if err != nil {
			there <- nil
			return
		}
		there <- &out
	}()
	go func() {
		here, err := s.ask(ctx, "sessions.search", q, repo)
		s.app.Post(func() {
			if turn != s.turn {
				return
			}
			if err != nil {
				s.State.Set(State{Kind: Failed, Query: q, Message: kit.ErrorText(err)})
				return
			}
			s.State.Set(State{Kind: Done, Query: q, Waiting: true, reply: here})
		})
		if err != nil {
			return
		}
		found := <-there
		s.app.Post(func() {
			if turn != s.turn {
				return
			}
			merged := here
			if found != nil {
				merged = merge(q, here, *found)
			}
			s.State.Set(State{Kind: Done, Query: q, reply: merged})
		})
	}()
}

func (s *Search) ask(parent context.Context, op, q, repo string) (reply, error) {
	call := func(args map[string]any) (reply, error) {
		ctx, cancel := context.WithTimeout(parent, 20*time.Second)
		defer cancel()
		var out reply
		err := s.app.Client.Request(ctx, op, args, &out)
		return out, err
	}
	switch {
	case repo == "":
		return call(map[string]any{"query": q})
	case strings.Contains(repo, "://"):
		return call(map[string]any{"query": q, "limit": maxHits})
	}
	out, err := call(map[string]any{"query": q, "repo": repo})
	if kit.ErrorCode(err) == "REPO_UNRESOLVABLE" {
		return call(map[string]any{"query": q, "limit": maxHits})
	}
	return out, err
}

func merge(q string, here, there reply) reply {
	matches := here.Matches
	if len(there.Matches) > 0 {
		matches = append(slices.Clone(here.Matches), there.Matches...)
		phrase := strings.ToLower(flat(q))
		exact := func(h Hit) bool { return strings.Contains(strings.ToLower(flat(h.Snippet)), phrase) }
		slices.SortStableFunc(matches, func(a, b Hit) int {
			if x, y := exact(a), exact(b); x != y {
				if x {
					return -1
				}
				return 1
			}
			return parsed(b.At).Compare(parsed(a.At))
		})
	}
	out := here
	out.Truncated = here.Truncated || there.Truncated || len(matches) > maxHits
	out.Matches = matches[:min(len(matches), maxHits)]
	out.Skipped = append(slices.Clone(here.Skipped), there.Skipped...)
	out.NotSearched = there.NotSearched
	return out
}

func parsed(at string) time.Time {
	t, _ := time.Parse(time.RFC3339Nano, at)
	return t
}

func flat(text string) string { return strings.Join(strings.Fields(text), " ") }

// markWords splits text so the odd parts are what query matched.
func markWords(text, query string) []string {
	low := strings.ToLower(text)
	if len(low) != len(text) {
		return []string{text}
	}
	wanted := []string{strings.ToLower(flat(query))}
	if !strings.Contains(low, wanted[0]) {
		wanted = strings.Fields(strings.ToLower(query))
		slices.SortStableFunc(wanted, func(a, b string) int { return len(b) - len(a) })
	}
	var parts []string
	from := 0
	for at := 0; at < len(text); {
		i := slices.IndexFunc(wanted, func(w string) bool { return w != "" && strings.HasPrefix(low[at:], w) })
		if i < 0 {
			at++
			continue
		}
		parts = append(parts, text[from:at], text[at:at+len(wanted[i])])
		at += len(wanted[i])
		from = at
	}
	return append(parts, text[from:])
}
