package artifacts

import (
	"encoding/json"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"
)

const (
	maxJSONHits = 10000
	openRows    = 200
	shownChars  = 400
)

func readJSON(path, text string) *jsonTree {
	lines := strings.HasSuffix(strings.ToLower(path), ".jsonl") || strings.HasSuffix(strings.ToLower(path), ".ndjson")
	var tree *jsonTree
	if lines {
		tree = parseJSONLines(text)
	} else {
		tree = parseJSON(text)
	}
	if !lines && tree.fault != nil && tree.fault.problem == "after" {
		asLines := parseJSONLines(text)
		if asLines.brokenLines == 0 {
			return asLines
		}
	}
	if lines && len(tree.kinds) > 0 && tree.brokenLines*2 > tree.counts[0] {
		whole := parseJSON(text)
		if whole.fault == nil {
			return whole
		}
	}
	return tree
}

func firstOpen(tree *jsonTree) []byte {
	open := make([]byte, len(tree.kinds))
	level := []int{}
	if len(tree.kinds) > 0 {
		level = []int{0}
	}
	rows := len(level)
	for {
		var inside []int
		more := 0
		for _, node := range level {
			if jsonIsBranch(tree, node) {
				more += tree.counts[node]
			}
		}
		if more == 0 || (rows > 1 && (rows+more > openRows || tree.lines)) {
			return open
		}
		for _, node := range level {
			if !jsonIsBranch(tree, node) {
				continue
			}
			open[node] = 1
			if more > openRows {
				continue
			}
			for at := node + 1; at < tree.nexts[node]; at = tree.nexts[at] {
				inside = append(inside, at)
			}
		}
		rows += more
		if more > openRows {
			return open
		}
		level = inside
	}
}

func shownJSONRows(tree *jsonTree, open []byte) (nodes []int, depths []int) {
	total := len(tree.kinds)
	var ends []int
	for at := 0; at < total; {
		for len(ends) > 0 && at >= ends[len(ends)-1] {
			ends = ends[:len(ends)-1]
		}
		depth := len(ends)
		if depth > 0xffff {
			depth = 0xffff
		}
		nodes = append(nodes, at)
		depths = append(depths, depth)
		if open[at] != 0 {
			if jsonIsBranch(tree, at) {
				ends = append(ends, tree.nexts[at])
			}
			at++
		} else {
			next := tree.nexts[at]
			if next <= at {
				break
			}
			at = next
		}
	}
	return nodes, depths
}

func jsonParentsOf(tree *jsonTree, node int) []int {
	var parents []int
	at := 0
	for at < node {
		if node < tree.nexts[at] {
			parents = append(parents, at)
			at++
		} else {
			next := tree.nexts[at]
			if next <= at {
				break
			}
			at = next
		}
	}
	return parents
}

func plainJSONString(raw string) string {
	var s string
	if json.Unmarshal([]byte(raw), &s) == nil {
		return s
	}
	return strings.TrimSuffix(strings.TrimPrefix(raw, `"`), `"`)
}

func cutJSONString(text string, start, end int) string {
	if end > len(text) {
		end = len(text)
	}
	if start < 0 || start >= end {
		return ""
	}
	if end-start <= shownChars {
		return plainJSONString(text[start:end])
	}
	head := text[start:min(end, start+shownChars)]
	for drop := range 8 {
		try := `"` + head[1:len(head)-drop] + `"`
		var s string
		if json.Unmarshal([]byte(try), &s) == nil {
			return s + "…"
		}
	}
	return head[1:] + "…"
}

func jsonKeyText(tree *jsonTree, node int) string {
	at := tree.names[node]
	if at < 0 {
		return ""
	}
	return cutJSONString(tree.text, at, jsonStringEnd(tree.text, at, len(tree.text)))
}

func jsonValueText(tree *jsonTree, node int) string {
	start, end := tree.starts[node], tree.ends[node]
	if end > len(tree.text) {
		end = len(tree.text)
	}
	if start < 0 || start > end {
		return ""
	}
	if jsonKindOf(tree, node) == jsonString {
		return cutJSONString(tree.text, start, end)
	}
	if end-start <= shownChars {
		return tree.text[start:end]
	}
	return tree.text[start:start+shownChars] + "…"
}

func jsonFullValue(tree *jsonTree, node int) string {
	start, end := tree.starts[node], tree.ends[node]
	if end > len(tree.text) {
		end = len(tree.text)
	}
	if start < 0 || start > end {
		return ""
	}
	raw := tree.text[start:end]
	if jsonKindOf(tree, node) == jsonString {
		return plainJSONString(raw)
	}
	return raw
}

var jsonIdentRe = regexp.MustCompile(`^[A-Za-z_$][\w$]*$`)

func jsonPathOf(tree *jsonTree, node int) string {
	steps := append(jsonParentsOf(tree, node), node)
	path := "$"
	for _, step := range steps[1:] {
		if !jsonIsKeyed(tree, step) {
			path += "[" + itoa(tree.names[step]) + "]"
		} else {
			at := tree.names[step]
			key := plainJSONString(tree.text[at:jsonStringEnd(tree.text, at, len(tree.text))])
			if jsonIdentRe.MatchString(key) {
				path += "." + key
			} else {
				b, _ := json.Marshal(key)
				path += "[" + string(b) + "]"
			}
		}
	}
	return path
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	neg := n < 0
	if neg {
		n = -n
	}
	var buf [24]byte
	i := len(buf)
	for n > 0 {
		i--
		buf[i] = byte('0' + n%10)
		n /= 10
	}
	if neg {
		i--
		buf[i] = '-'
	}
	return string(buf[i:])
}

// grouped writes n with thousands separators.
func grouped(n int) string {
	s := itoa(n)
	for i := len(s) - 3; i > 0 && s[i-1] != '-'; i -= 3 {
		s = s[:i] + "," + s[i:]
	}
	return s
}

func jsonNameKey(tree *jsonTree, node int) string {
	if jsonIsKeyed(tree, node) {
		at := tree.names[node]
		return "s:" + tree.text[at:jsonStringEnd(tree.text, at, len(tree.text))]
	}
	return "i:" + itoa(tree.names[node])
}

func carryOpen(from *jsonTree, open []byte, to *jsonTree) []byte {
	if from.lines != to.lines || len(from.kinds) == 0 || len(to.kinds) == 0 {
		return firstOpen(to)
	}
	next := make([]byte, len(to.kinds))
	type pair struct{ was, now int }
	pairs := []pair{{0, 0}}
	for len(pairs) > 0 {
		p := pairs[len(pairs)-1]
		pairs = pairs[:len(pairs)-1]
		was, now := p.was, p.now
		if was >= len(open) || open[was] == 0 || !jsonIsBranch(to, now) {
			continue
		}
		next[now] = 1
		wanted := map[string]int{}
		for at := was + 1; at < from.nexts[was]; at = from.nexts[at] {
			if open[at] != 0 {
				wanted[jsonNameKey(from, at)] = at
			}
		}
		if len(wanted) == 0 {
			continue
		}
		for at := now + 1; at < to.nexts[now]; at = to.nexts[at] {
			if old, ok := wanted[jsonNameKey(to, at)]; ok {
				pairs = append(pairs, pair{old, at})
			}
		}
	}
	return next
}

func foldIndex(text, query string, from int) int {
	if query == "" {
		return -1
	}
	var q []rune
	for _, r := range query {
		q = append(q, unicode.ToLower(r))
	}
	for i := from; i < len(text); {
		rest := text[i:]
		matched := true
		at := 0
		for _, want := range q {
			if at >= len(rest) {
				matched = false
				break
			}
			r, size := utf8.DecodeRuneInString(rest[at:])
			if unicode.ToLower(r) != want {
				matched = false
				break
			}
			at += size
		}
		if matched {
			return i
		}
		_, size := utf8.DecodeRuneInString(text[i:])
		if size == 0 {
			break
		}
		i += size
	}
	return -1
}

func findJSONNodes(tree *jsonTree, query string) []int {
	asked := strings.TrimSpace(query)
	if asked == "" {
		return nil
	}
	var hits []int
	total := len(tree.kinds)
	from := func(node int) int {
		if jsonIsKeyed(tree, node) {
			return tree.names[node]
		}
		return tree.starts[node]
	}
	for hit := foldIndex(tree.text, asked, 0); hit >= 0 && len(hits) < maxJSONHits; hit = foldIndex(tree.text, asked, hit+1) {
		low, high := 0, total-1
		for low < high {
			mid := (low + high + 1) >> 1
			if from(mid) <= hit {
				low = mid
			} else {
				high = mid - 1
			}
		}
		start := tree.starts[low]
		end := tree.ends[low]
		if end > len(tree.text) {
			end = len(tree.text)
		}
		inKey := jsonIsKeyed(tree, low) && hit < jsonStringEnd(tree.text, tree.names[low], len(tree.text))
		inValue := !jsonIsBranch(tree, low) && hit >= start && hit < end
		if (inKey || inValue) && (len(hits) == 0 || hits[len(hits)-1] != low) {
			hits = append(hits, low)
		}
	}
	return hits
}
