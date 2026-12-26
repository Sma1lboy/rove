package shell

import (
	"regexp"
	"slices"
	"strconv"
	"strings"
	"unicode"

	"rove-native/internal/state"
)

var (
	prURL    = regexp.MustCompile(`([^/\s]+/[^/\s]+)/pull/(\d+)`)
	prNumber = regexp.MustCompile(`^#?(\d+)$`)
)

func lowerRunes(text string) []rune {
	out := []rune(text)
	for i, r := range out {
		out[i] = unicode.ToLower(r)
	}
	return out
}

func subsequence(word, text []rune) bool {
	i := 0
	for _, r := range text {
		if i < len(word) && r == word[i] {
			i++
		}
	}
	return i == len(word)
}

func fuzzyMatch(query, text string) bool {
	low := lowerRunes(text)
	for _, word := range strings.Fields(query) {
		if !subsequence(lowerRunes(word), low) {
			return false
		}
	}
	return true
}

func matchesAction(query, name, chord string) bool {
	return fuzzyMatch(query, name) || fuzzyMatch(query, chord)
}

func runeIndex(text, part []rune) int {
	for at := 0; at+len(part) <= len(text); at++ {
		if slices.Equal(text[at:at+len(part)], part) {
			return at
		}
	}
	return -1
}

func matchScore(query, text string) int {
	q, t := lowerRunes(strings.TrimSpace(query)), lowerRunes(text)
	if len(q) == 0 || len(t) == 0 {
		return 0
	}
	at := runeIndex(t, q)
	switch {
	case at == 0 && len(t) == len(q):
		return 1000
	case at == 0:
		return 800 - min(len(t)-len(q), 100)
	case at > 0:
		if before := t[at-1]; unicode.IsSpace(before) || strings.ContainsRune("/-_:.", before) {
			return 650 - min(at, 100)
		}
		return 450 - min(at, 100)
	case fuzzyMatch(query, text):
		return 100
	}
	return 0
}

func prMatches(query string, task state.Task) bool {
	q := strings.TrimSpace(query)
	prs := task.SessionPRs
	if task.PR != nil {
		prs = append([]state.TaskPR{*task.PR}, prs...)
	}
	if link := prURL.FindString(q); link != "" {
		return slices.ContainsFunc(prs, func(pr state.TaskPR) bool { return strings.EqualFold(prURL.FindString(pr.URL), link) })
	}
	if m := prNumber.FindStringSubmatch(q); m != nil {
		return slices.ContainsFunc(prs, func(pr state.TaskPR) bool {
			return pr.Number > 0 && strings.HasPrefix(strconv.Itoa(pr.Number), m[1])
		})
	}
	return false
}

func scoreTask(query string, task state.Task, visitRank int) int {
	base := max(matchScore(query, task.Branch), matchScore(query, projectName(task)))
	if title := max(matchScore(query, task.Label), matchScore(query, task.Title)); title > 0 {
		base = max(base, title+50)
	}
	if prMatches(query, task) {
		base = max(base, 900)
	}
	if base == 0 {
		return 0
	}
	if visitRank >= 0 {
		base += max(0, 20-visitRank)
	}
	if task.Archived {
		base -= 200
	}
	return base
}
