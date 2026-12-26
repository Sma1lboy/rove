package artifacts

import (
	"regexp"
	"strings"
	"unicode/utf8"
)

const (
	jsonObject = 0
	jsonArray  = 1
	jsonString = 2
	jsonNumber = 3
	jsonWord   = 4
	jsonBroken = 5
	jsonKeyed  = 8
	jsonNone   = -1
)

type jsonTree struct {
	text        string
	lines       bool
	kinds       []uint8
	names       []int
	starts      []int
	ends        []int
	nexts       []int
	counts      []int
	fault       *jsonFault
	brokenLines int
}

type jsonFault struct {
	at      int
	problem string
}

func jsonKindOf(t *jsonTree, node int) uint8 { return t.kinds[node] & 7 }

func jsonIsBranch(t *jsonTree, node int) bool {
	k := jsonKindOf(t, node)
	return k == jsonObject || k == jsonArray
}

func jsonIsKeyed(t *jsonTree, node int) bool { return t.kinds[node]&jsonKeyed != 0 }

var (
	jsonNumbersRe = regexp.MustCompile(`^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?`)
	jsonWordsRe   = regexp.MustCompile(`^(?:true|false|null|NaN|-?Infinity|undefined)`)
)

func skipBlank(text string, from, end int) int {
	at := from
	for at < end {
		code := text[at]
		if code == ' ' || code == '\n' || code == '\r' || code == '\t' {
			at++
		} else if at+2 < end && code == 0xef && text[at+1] == 0xbb && text[at+2] == 0xbf {
			at += 3
		} else if code == '/' && at+1 < end && text[at+1] == '/' {
			line := strings.IndexByte(text[at:end], '\n')
			if line < 0 {
				return end
			}
			at += line
		} else if code == '/' && at+1 < end && text[at+1] == '*' {
			close := strings.Index(text[at+2:end], "*/")
			if close < 0 {
				return end
			}
			at += close + 4
		} else {
			break
		}
	}
	if at > end {
		return end
	}
	return at
}

func jsonStringEnd(text string, from, end int) int {
	if end > len(text) {
		end = len(text)
	}
	for at := from + 1; at < end; at++ {
		switch text[at] {
		case '"':
			return at + 1
		case '\\':
			at++
		case '\n':
			return -1
		}
	}
	return -1
}

type jsonBuilder struct {
	kinds  []uint8
	names  []int
	starts []int
	ends   []int
	nexts  []int
	counts []int
}

func (b *jsonBuilder) add(kind uint8, name int, keyed bool, start, end int) int {
	k := kind
	if keyed {
		k |= jsonKeyed
	}
	b.kinds = append(b.kinds, k)
	b.names = append(b.names, name)
	b.starts = append(b.starts, start)
	b.ends = append(b.ends, end)
	b.counts = append(b.counts, 0)
	b.nexts = append(b.nexts, len(b.kinds))
	return len(b.kinds) - 1
}

func (b *jsonBuilder) cutTo(length int) {
	b.kinds = b.kinds[:length]
	b.names = b.names[:length]
	b.starts = b.starts[:length]
	b.ends = b.ends[:length]
	b.nexts = b.nexts[:length]
	b.counts = b.counts[:length]
}

func (b *jsonBuilder) closeNode(node, end int) {
	b.ends[node] = end
	b.nexts[node] = len(b.kinds)
}

func (b *jsonBuilder) value(text string, from, end int, rootName int) *jsonFault {
	type openFrame struct {
		node  int
		close byte
	}
	var open []openFrame
	at := from
	var fault *jsonFault
	fail := func(where int, problem string) {
		if where > end {
			where = end
		}
		if where >= end {
			problem = "end"
		}
		fault = &jsonFault{at: where, problem: problem}
	}
	for fault == nil {
		at = skipBlank(text, at, end)
		var parent *openFrame
		if len(open) > 0 {
			parent = &open[len(open)-1]
		}
		name := rootName
		keyed := false
		if parent != nil {
			if at < end && text[at] == parent.close {
				at++
				b.closeNode(parent.node, at)
				open = open[:len(open)-1]
				if len(open) == 0 {
					break
				}
				at = skipBlank(text, at, end)
				if at < end && text[at] == ',' {
					at++
				} else if at >= end || text[at] != open[len(open)-1].close {
					fail(at, "comma")
				}
				continue
			}
			name = b.counts[parent.node]
			if parent.close == '}' {
				if at >= end || text[at] != '"' {
					fail(at, "key")
					break
				}
				keyEnd := jsonStringEnd(text, at, end)
				if keyEnd < 0 {
					fail(at, "string")
					break
				}
				name = at
				keyed = true
				at = skipBlank(text, keyEnd, end)
				if at >= end || text[at] != ':' {
					fail(at, "colon")
					break
				}
				at = skipBlank(text, at+1, end)
			}
			b.counts[parent.node]++
		}
		var code byte
		if at < end {
			code = text[at]
		}
		if code == '{' || code == '[' {
			kind := uint8(jsonObject)
			closeCh := byte('}')
			if code == '[' {
				kind = jsonArray
				closeCh = ']'
			}
			node := b.add(kind, name, keyed, at, end)
			open = append(open, openFrame{node: node, close: closeCh})
			at++
			continue
		}
		kind := uint8(jsonString)
		stop := -1
		if code == '"' {
			stop = jsonStringEnd(text, at, end)
		} else {
			if m := jsonNumbersRe.FindString(text[at:min(end, at+64)]); m != "" && at+len(m) <= end {
				kind = jsonNumber
				stop = at + len(m)
			} else if m := jsonWordsRe.FindString(text[at:min(end, at+16)]); m != "" && at+len(m) <= end {
				kind = jsonWord
				stop = at + len(m)
			}
		}
		if stop < 0 || stop > end {
			if parent != nil {
				b.counts[parent.node]--
			}
			if code == '"' {
				fail(at, "string")
			} else {
				fail(at, "value")
			}
			break
		}
		b.add(kind, name, keyed, at, stop)
		at = stop
		if parent == nil {
			break
		}
		at = skipBlank(text, at, end)
		if at < end && text[at] == ',' {
			at++
		} else if at >= end || text[at] != parent.close {
			fail(at, "comma")
		}
	}
	for _, f := range open {
		b.closeNode(f.node, end)
	}
	if fault != nil {
		return fault
	}
	at = skipBlank(text, at, end)
	if at < end {
		return &jsonFault{at: at, problem: "after"}
	}
	return nil
}

func (b *jsonBuilder) done(text string, lines bool, fault *jsonFault, broken int) *jsonTree {
	return &jsonTree{
		text: text, lines: lines,
		kinds: b.kinds, names: b.names, starts: b.starts, ends: b.ends,
		nexts: b.nexts, counts: b.counts, fault: fault, brokenLines: broken,
	}
}

func parseJSON(text string) *jsonTree {
	b := &jsonBuilder{}
	fault := b.value(text, 0, len(text), jsonNone)
	return b.done(text, false, fault, 0)
}

func parseJSONLines(text string) *jsonTree {
	b := &jsonBuilder{}
	root := b.add(jsonArray, jsonNone, false, 0, len(text))
	broken := 0
	count := 0
	line := 0
	at := 0
	for at < len(text) {
		newline := strings.IndexByte(text[at:], '\n')
		end := len(text)
		if newline >= 0 {
			end = at + newline
		}
		from := skipBlank(text, at, end)
		if from < end {
			node := len(b.kinds)
			if b.value(text, from, end, line) != nil {
				b.cutTo(node)
				b.add(jsonBroken, line, false, from, end)
				broken++
			}
			count++
		}
		at = end + 1
		line++
	}
	b.counts[root] = count
	b.closeNode(root, len(text))
	return b.done(text, true, nil, broken)
}

func jsonPlaceOf(text string, at int) (line, column int) {
	line = 1
	from := 0
	if at > len(text) {
		at = len(text)
	}
	for i := range at {
		if text[i] == '\n' {
			line++
			from = i + 1
		}
	}
	return line, utf8.RuneCountInString(text[from:at]) + 1
}
