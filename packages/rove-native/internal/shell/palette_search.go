package shell

import (
	"context"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/state"
)

const (
	searchMinChars = 2
	searchMaxHits  = 100
	searchDebounce = 300 * time.Millisecond
	searchTimeout  = 60 * time.Second
)

type conversationHit struct {
	TaskID    string `json:"taskId"`
	Title     string `json:"title"`
	TabID     string `json:"tabId"`
	SessionID string `json:"sessionId"`
	Machine   string `json:"machine"`
	Role      string `json:"role"`
	At        string `json:"at"`
	Snippet   string `json:"snippet"`
}

type searchReply struct {
	Matches []conversationHit `json:"matches"`
	Skipped []struct {
		TaskID string `json:"taskId"`
	} `json:"skipped"`
	Truncated   bool `json:"truncated"`
	NotSearched []struct {
		Machine string `json:"machine"`
		Reason  string `json:"reason"`
	} `json:"notSearched"`
}

type searchPhase int

const (
	searchIdle searchPhase = iota
	searchRunning
	searchDone
	searchFailed
)

type searchState struct {
	phase   searchPhase
	query   string
	reply   searchReply
	waiting bool
	message string
}

type conversationSearch struct {
	app   *state.App
	ctx   *ui.Context
	state *ui.Signal[searchState]
	turn  int
	stops []func()
}

func newConversationSearch(app *state.App) *conversationSearch {
	c := &conversationSearch{app: app, ctx: ui.Current(), state: ui.NewSignalFunc(searchState{}, nil)}
	ui.OnCleanup(c.stop)
	return c
}

func (c *conversationSearch) stop() {
	c.turn++
	for _, stop := range c.stops {
		stop()
	}
	c.stops = nil
}

func (c *conversationSearch) run(text string) {
	c.stop()
	query := strings.TrimSpace(text)
	if len([]rune(query)) < searchMinChars {
		if c.state.Peek().phase != searchIdle {
			c.state.Set(searchState{})
		}
		return
	}
	c.stops = append(c.stops, c.ctx.After(searchDebounce, func() { c.request(query) }))
}

func (c *conversationSearch) request(query string) {
	turn := c.turn
	ctx, cancel := context.WithTimeout(context.Background(), searchTimeout)
	c.stops = append(c.stops, cancel)
	c.state.Set(searchState{phase: searchRunning, query: query})
	args := map[string]any{"query": query}
	elsewhere := make(chan *searchReply, 1)
	go func() {
		var there searchReply
		if err := c.app.Client.Request(ctx, "sessions.searchElsewhere", args, &there); err != nil {
			elsewhere <- nil
			return
		}
		elsewhere <- &there
	}()
	report := func(next searchState) {
		c.app.Post(func() {
			if c.turn == turn {
				c.state.Set(next)
			}
		})
	}
	go func() {
		defer cancel()
		var here searchReply
		if err := c.app.Client.Request(ctx, "sessions.search", args, &here); err != nil {
			report(searchState{phase: searchFailed, query: query, message: bridge.ErrorText(err)})
			return
		}
		report(searchState{phase: searchDone, query: query, reply: here, waiting: true})
		if there := <-elsewhere; there != nil {
			here = withOtherMachines(query, here, *there)
		}
		report(searchState{phase: searchDone, query: query, reply: here})
	}()
}

func hitTime(at string) time.Time {
	parsed, _ := time.Parse(time.RFC3339Nano, at)
	return parsed
}

func flatLower(text string) string { return strings.ToLower(strings.Join(strings.Fields(text), " ")) }

func withOtherMachines(query string, here, there searchReply) searchReply {
	out := here
	if len(there.Matches) > 0 {
		out.Matches = slices.Concat(here.Matches, there.Matches)
		phrase := flatLower(query)
		slices.SortStableFunc(out.Matches, func(a, b conversationHit) int {
			exactA, exactB := strings.Contains(flatLower(a.Snippet), phrase), strings.Contains(flatLower(b.Snippet), phrase)
			if exactA != exactB {
				if exactA {
					return -1
				}
				return 1
			}
			return hitTime(b.At).Compare(hitTime(a.At))
		})
	}
	out.Truncated = here.Truncated || there.Truncated || len(out.Matches) > searchMaxHits
	out.Matches = out.Matches[:min(len(out.Matches), searchMaxHits)]
	out.Skipped = slices.Concat(here.Skipped, there.Skipped)
	out.NotSearched = there.NotSearched
	return out
}

func compactAge(age time.Duration) string {
	round := func(n, unit time.Duration) int { return int((n + unit/2) / unit) }
	age = max(age, 0)
	if n := round(age, time.Second); n < 60 {
		return strconv.Itoa(n) + "s"
	}
	if n := round(age, time.Minute); n < 60 {
		return strconv.Itoa(n) + "m"
	}
	if n := round(age, time.Hour); n < 48 {
		return strconv.Itoa(n) + "h"
	}
	return strconv.Itoa(round(age, 24*time.Hour)) + "d"
}

func markedSpans(text, query string, mark s.Attr) []ui.Span {
	runes, low := []rune(text), lowerRunes(text)
	wanted := [][]rune{lowerRunes(strings.Join(strings.Fields(query), " "))}
	if runeIndex(low, wanted[0]) < 0 {
		wanted = nil
		for _, word := range strings.Fields(query) {
			wanted = append(wanted, lowerRunes(word))
		}
		slices.SortStableFunc(wanted, func(a, b []rune) int { return len(b) - len(a) })
	}
	var spans []ui.Span
	from := 0
	plain := func(to int) {
		if to > from {
			spans = append(spans, ui.Span{Text: string(runes[from:to])})
		}
	}
	for at := 0; at < len(runes); {
		hit := slices.IndexFunc(wanted, func(word []rune) bool {
			return len(word) > 0 && at+len(word) <= len(low) && slices.Equal(low[at:at+len(word)], word)
		})
		if hit < 0 {
			at++
			continue
		}
		plain(at)
		from = at + len(wanted[hit])
		spans = append(spans, ui.Span{Text: string(runes[at:from]), Style: mark})
		at = from
	}
	plain(len(runes))
	return spans
}

func oneLine(text string) string {
	return strings.Map(func(r rune) rune {
		if unicode.IsSpace(r) {
			return ' '
		}
		return r
	}, text)
}
