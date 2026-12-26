package files

import (
	"fmt"
	"regexp"
	"sort"
	"strconv"
	"strings"

	"github.com/egoist/mygo/ui/editor"

	"rove-native/internal/i18n"
)

const (
	stubNotShown = "Text not shown"
	stubRepo     = "Separate repository"
)

var stubLargeRe = regexp.MustCompile(`^Text not shown: \+(\d+) -(\d+)$`)

// readStub reads one of rove-core's stub lines inside a patch.
func readStub(line string) *diffNote {
	if line == stubRepo {
		return &diffNote{Kind: "repo"}
	}
	if line == stubNotShown {
		return &diffNote{Kind: "unlisted"}
	}
	if m := stubLargeRe.FindStringSubmatch(line); m != nil {
		added, _ := strconv.Atoi(m[1])
		deleted, _ := strconv.Atoi(m[2])
		return &diffNote{Kind: "large", Added: added, Deleted: deleted}
	}
	return nil
}

// docBlock is one file of the whole-tree patch: its header, its git meta
// lines, and its parsed patch when it has hunks.
type docBlock struct {
	path     string
	name     string
	dir      string
	meta     []string
	chunk    string
	hasHunks bool
	note     *diffNote
	added    int
	removed  int
	hash     string
	patch    editor.FilePatch
	hasPatch bool
	parseErr string

	// oldFile and newFile map each line of that side's patch buffer to its
	// 1-based line in the file, as SetPatch orders the hunks' lines.
	oldFile []int
	newFile []int
	// gutter lists the patch's hunk lines in display order with both line
	// numbers and the buffer index of each side, for the unified view's
	// self-drawn number columns.
	gutter []gutterRow
}

type gutterRow struct {
	kind             byte // ' ', '+' or '-'
	oldLine, newLine int
	oldIdx, newIdx   int
	hunk             int
}

// anchor finds the side and buffer line a file line shows on, preferring
// the new side.
func (b *docBlock) anchor(line int) (editor.DiffSide, int, bool) {
	for i, n := range b.newFile {
		if n == line {
			return editor.DiffNew, i, true
		}
	}
	for i, n := range b.oldFile {
		if n == line {
			return editor.DiffOld, i, true
		}
	}
	return editor.DiffNew, 0, false
}

func linesInRange(arr []int, start, end int) (int, int, bool) {
	if len(arr) == 0 {
		return 0, 0, false
	}
	s, e := start, end-1
	if s < 0 {
		s = 0
	}
	if e >= len(arr) {
		e = len(arr) - 1
	}
	if s > e || s >= len(arr) {
		return 0, 0, false
	}
	lo, hi := arr[s], arr[s]
	for i := s; i <= e; i++ {
		if arr[i] < lo {
			lo = arr[i]
		}
		if arr[i] > hi {
			hi = arr[i]
		}
	}
	return lo, hi, true
}

// pickRange turns a diff line selection into buffer lines and file lines.
func (b *docBlock) pickRange(r editor.DiffLineRange) (firstBuf, lastBuf, startLine, endLine int, ok bool) {
	arr := b.newFile
	if r.Side == editor.DiffOld {
		arr = b.oldFile
	}
	lo, hi, ok := linesInRange(arr, r.Start, r.End)
	if !ok {
		return 0, 0, 0, 0, false
	}
	s, e := r.Start, r.End-1
	if s < 0 {
		s = 0
	}
	if e >= len(arr) {
		e = len(arr) - 1
	}
	return s, e, lo, hi, true
}

// splitPatchChunks splits a combined `git diff` at each "diff --git " line.
func splitPatchChunks(text string) []string {
	var chunks []string
	var b strings.Builder
	flush := func() {
		if b.Len() > 0 {
			chunks = append(chunks, b.String())
			b.Reset()
		}
	}
	for len(text) > 0 {
		line := text
		rest := ""
		if i := strings.IndexByte(text, '\n'); i >= 0 {
			line, rest = text[:i+1], text[i+1:]
		}
		if strings.HasPrefix(line, "diff --git ") {
			flush()
		}
		b.WriteString(line)
		text = rest
	}
	flush()
	return chunks
}

func unquoteGitPath(s string) string {
	if len(s) < 2 || s[0] != '"' || s[len(s)-1] != '"' {
		return s
	}
	var b strings.Builder
	body := s[1 : len(s)-1]
	for i := 0; i < len(body); i++ {
		c := body[i]
		if c != '\\' || i+1 >= len(body) {
			b.WriteByte(c)
			continue
		}
		i++
		switch c = body[i]; c {
		case 'a':
			b.WriteByte('\a')
		case 'b':
			b.WriteByte('\b')
		case 'f':
			b.WriteByte('\f')
		case 'n':
			b.WriteByte('\n')
		case 'r':
			b.WriteByte('\r')
		case 't':
			b.WriteByte('\t')
		case 'v':
			b.WriteByte('\v')
		case '\\', '"':
			b.WriteByte(c)
		default:
			if c >= '0' && c <= '7' && i+2 < len(body) {
				if v, err := strconv.ParseUint(body[i:i+3], 8, 8); err == nil {
					b.WriteByte(byte(v))
					i += 2
					continue
				}
			}
			b.WriteByte(c)
		}
	}
	return b.String()
}

func stripGitSide(tok string) (string, bool) {
	if tok == "/dev/null" {
		return "", false
	}
	p := unquoteGitPath(tok)
	if strings.HasPrefix(p, "a/") || strings.HasPrefix(p, "b/") {
		p = p[2:]
	}
	return p, true
}

func gitQuoteToken(s string) (tok, rest string) {
	if strings.HasPrefix(s, `"`) {
		for i := 1; i < len(s); i++ {
			if s[i] == '\\' {
				i++
				continue
			}
			if s[i] == '"' {
				return unquoteGitPath(s[:i+1]), strings.TrimLeft(s[i+1:], " ")
			}
		}
	}
	if i := strings.IndexByte(s, ' '); i >= 0 {
		return s[:i], strings.TrimLeft(s[i+1:], " ")
	}
	return s, ""
}

// headerPath is rove-core's headerPath: the new path of a "diff --git" line.
func headerPath(header string) string {
	if strings.HasPrefix(header, `"`) {
		aTok, rest := gitQuoteToken(header)
		bTok, _ := gitQuoteToken(rest)
		a, aok := stripGitSide(aTok)
		b, bok := stripGitSide(bTok)
		if aok && bok && a == b {
			return b
		}
		if bok {
			return b
		}
		return header
	}
	for i := strings.Index(header, " b/"); i >= 0; {
		a, aok := stripGitSide(header[:i])
		b, bok := stripGitSide(header[i+1:])
		if aok && bok && a == b {
			return b
		}
		next := strings.Index(header[i+1:], " b/")
		if next < 0 {
			break
		}
		i += next + 1
	}
	if last := strings.LastIndex(header, " b/"); last >= 0 {
		if b, ok := stripGitSide(header[last+1:]); ok {
			return b
		}
	}
	return header
}

// patchPathLine is rove-core's patchPath for lines after "diff --git".
func patchPathLine(line, was string) string {
	switch {
	case strings.HasPrefix(line, "rename to "):
		return unquoteGitPath(strings.TrimSuffix(line[10:], "\r"))
	case strings.HasPrefix(line, "copy to "):
		return unquoteGitPath(strings.TrimSuffix(line[8:], "\r"))
	case strings.HasPrefix(line, "--- "), strings.HasPrefix(line, "+++ "):
		if p, ok := stripGitSide(strings.TrimSuffix(line[4:], "\r")); ok {
			return p
		}
	}
	return was
}

func sideOf(line string) string {
	if i := strings.IndexByte(line, '\t'); i >= 0 {
		return line[:i]
	}
	return line
}

func parseDocBlock(chunk string) *docBlock {
	b := &docBlock{chunk: chunk, hash: contentHash(chunk)}
	text := strings.TrimSuffix(chunk, "\n")
	lines := strings.Split(text, "\n")
	if len(lines) > 0 && strings.HasPrefix(lines[0], "diff --git ") {
		b.path = headerPath(sideOf(strings.TrimSuffix(lines[0][11:], "\r")))
		lines = lines[1:]
	}
	var (
		inHunk               bool
		binary               bool
		oldNo, newNo         int
		hunkIdx              int
		oldMode, newMode     string
		renameFrom, renameTo string
		emptyChange          string
		stub                 *diffNote
	)
	for _, raw := range lines {
		line := strings.TrimSuffix(raw, "\r")
		if !inHunk {
			if strings.HasPrefix(line, "@@") {
				inHunk = true
				b.hasHunks = true
				hunkIdx++
				if m := hunkHeaderRe.FindStringSubmatch(line); m != nil {
					oldNo, _ = strconv.Atoi(m[1])
					newNo, _ = strconv.Atoi(m[2])
				}
				continue
			}
			if p := patchPathLine(line, b.path); p != b.path {
				b.path = p
			}
			b.meta = append(b.meta, line)
			if st := readStub(line); st != nil {
				if stub == nil {
					stub = st
				}
				continue
			}
			switch {
			case strings.HasPrefix(line, "old mode "):
				oldMode = strings.TrimSpace(line[9:])
			case strings.HasPrefix(line, "new mode "):
				newMode = strings.TrimSpace(line[9:])
			case strings.HasPrefix(line, "rename from "):
				renameFrom = strings.TrimSuffix(line[12:], "\r")
			case strings.HasPrefix(line, "rename to "):
				renameTo = strings.TrimSuffix(line[10:], "\r")
			case strings.HasPrefix(line, "new file mode "):
				emptyChange = "added"
			case strings.HasPrefix(line, "deleted file mode "):
				emptyChange = "deleted"
			case strings.HasPrefix(line, "Binary files "), strings.HasPrefix(line, "GIT binary patch"):
				binary = true
			}
			continue
		}
		switch {
		case strings.HasPrefix(line, "@@"):
			b.hasHunks = true
			hunkIdx++
			if m := hunkHeaderRe.FindStringSubmatch(line); m != nil {
				oldNo, _ = strconv.Atoi(m[1])
				newNo, _ = strconv.Atoi(m[2])
			}
		case line == "", strings.HasPrefix(line, "\\"):
		case line[0] == ' ':
			oi, ni := len(b.oldFile), len(b.newFile)
			b.gutter = append(b.gutter, gutterRow{kind: ' ', oldLine: oldNo, newLine: newNo, oldIdx: oi, newIdx: ni, hunk: hunkIdx})
			b.oldFile = append(b.oldFile, oldNo)
			b.newFile = append(b.newFile, newNo)
			oldNo++
			newNo++
		case line[0] == '+':
			ni := len(b.newFile)
			b.gutter = append(b.gutter, gutterRow{kind: '+', newLine: newNo, oldIdx: -1, newIdx: ni, hunk: hunkIdx})
			b.added++
			b.newFile = append(b.newFile, newNo)
			newNo++
		case line[0] == '-':
			oi := len(b.oldFile)
			b.gutter = append(b.gutter, gutterRow{kind: '-', oldLine: oldNo, newIdx: -1, oldIdx: oi, hunk: hunkIdx})
			b.removed++
			b.oldFile = append(b.oldFile, oldNo)
			oldNo++
		}
	}
	b.name, b.dir = splitPath(b.path)
	if b.hasHunks {
		b.note = nil
		patches, err := editor.ParsePatch(chunk)
		if err != nil {
			b.parseErr = err.Error()
		} else if len(patches) > 0 {
			b.patch = patches[0]
			b.hasPatch = true
		}
		return b
	}
	switch {
	case stub != nil:
		b.note = stub
		if stub.Kind == "large" {
			b.added, b.removed = stub.Added, stub.Deleted
		}
	case binary:
		b.note = &diffNote{Kind: "binary"}
	case renameFrom != "" && renameTo != "":
		b.note = &diffNote{Kind: "rename", From: renameFrom, To: renameTo}
	case emptyChange != "":
		b.note = &diffNote{Kind: "empty-file", Change: emptyChange}
	case oldMode != "" && newMode != "":
		b.note = &diffNote{Kind: "mode", From: oldMode, To: newMode}
	}
	return b
}

// buildDocBlocks parses a whole-tree patch into file blocks ordered the way
// rove-web orders them: source, tests, config, docs, generated.
func buildDocBlocks(text string) []*docBlock {
	chunks := splitPatchChunks(text)
	blocks := make([]*docBlock, 0, len(chunks))
	for _, c := range chunks {
		b := parseDocBlock(c)
		if b.path == "" {
			continue
		}
		blocks = append(blocks, b)
	}
	sort.SliceStable(blocks, func(i, j int) bool {
		return groupRank(blocks[i].path) < groupRank(blocks[j].path)
	})
	return blocks
}

var (
	hunkHeaderRe = regexp.MustCompile(`^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@`)
	lockfileRe   = regexp.MustCompile(`(^|/)(bun\.lockb?|package-lock\.json|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|poetry\.lock|uv\.lock|Gemfile\.lock|go\.sum|composer\.lock)$`)
	generatedRe  = regexp.MustCompile(`(^|/)(dist|build|generated|__generated__|\.next)/|\.min\.(js|css)$|\.snap$|\.generated\.|\.pb\.go$|\.map$`)
	testsRe      = regexp.MustCompile(`(^|/)(tests?|__tests__|spec|e2e)/|\.(test|spec)\.[cm]?[jt]sx?$|_test\.(go|py)$|(^|/)test_[^/]+\.py$`)
	docsRe       = regexp.MustCompile(`(?i)\.(md|mdx|rst|txt)$|(^|/)docs/`)
	configRe     = regexp.MustCompile(`(^|/)(\.[\w.-]+rc(\.\w+)?|[\w.-]*\.config\.[cm]?[jt]s|tsconfig[\w.-]*\.json|package\.json|biome\.json|Dockerfile|Makefile)$|\.(ya?ml|toml|ini|env)$|(^|/)\.(github|changeset|vscode)/`)
)

func isLockfile(p string) bool { return lockfileRe.MatchString(p) }

func groupOf(p string) string {
	switch {
	case isLockfile(p) || generatedRe.MatchString(p):
		return "generated"
	case testsRe.MatchString(p):
		return "tests"
	case docsRe.MatchString(p):
		return "docs"
	case configRe.MatchString(p):
		return "config"
	default:
		return "source"
	}
}

func groupRank(p string) int {
	switch groupOf(p) {
	case "source":
		return 0
	case "tests":
		return 1
	case "config":
		return 2
	case "docs":
		return 3
	default:
		return 4
	}
}

// foldedByDefault folds generated and lock files at first, as rove-web does.
func foldedByDefault(p string) bool { return groupOf(p) == "generated" }

func effortOf(blocks []*docBlock) int {
	n, lines := 0, 0
	for _, b := range blocks {
		if groupOf(b.path) == "generated" {
			continue
		}
		n++
		lines += b.added + b.removed
	}
	switch {
	case n == 0:
		return 1
	case n <= 2 && lines <= 30:
		return 1
	case n <= 5 && lines <= 150:
		return 2
	case n <= 10 && lines <= 400:
		return 3
	case n <= 20 && lines <= 1000:
		return 4
	default:
		return 5
	}
}

// shapeText is rove-web's shapeLine: empty for fewer than two files.
func shapeText(blocks []*docBlock) string { return shapeTextWith(i18n.T, blocks) }

func shapeTextPeek(blocks []*docBlock) string { return shapeTextWith(i18n.Peek, blocks) }

func shapeTextWith(t func(string) string, blocks []*docBlock) string {
	if len(blocks) < 2 {
		return ""
	}
	parts := []string{fmt.Sprintf(t("files.shapeEffort"), effortOf(blocks))}
	count := func(group string) int {
		n := 0
		for _, b := range blocks {
			g := groupOf(b.path)
			if g == group {
				if group == "generated" && isLockfile(b.path) {
					continue
				}
				n++
			}
		}
		return n
	}
	locks := 0
	for _, b := range blocks {
		if isLockfile(b.path) {
			locks++
		}
	}
	if locks > 0 {
		if locks == 1 {
			parts = append(parts, fmt.Sprintf(t("files.shapeLockfile"), locks))
		} else {
			parts = append(parts, fmt.Sprintf(t("files.shapeLockfiles"), locks))
		}
	}
	for _, g := range []struct{ group, key string }{
		{"generated", "files.shapeGenerated"},
		{"tests", "files.shapeTests"},
		{"config", "files.shapeConfig"},
		{"docs", "files.shapeDocs"},
		{"source", "files.shapeSource"},
	} {
		if n := count(g.group); n > 0 {
			parts = append(parts, fmt.Sprintf(t(g.key), n))
		}
	}
	return strings.Join(parts, " · ")
}

func seenInOf(scopeArg string, ws bool, custom string) string {
	if scopeArg == "turn" {
		return ""
	}
	wsTag := ""
	if ws {
		wsTag = "ws"
	}
	return scopeArg + "|" + wsTag + "|" + custom
}

func viewedMark(mark, hash string) bool {
	return mark != "" && strings.SplitN(mark, "@", 2)[0] == hash
}

// changedSinceViewed reports whether the file changed after it was marked
// viewed in the same comparison the user is looking at now.
func changedSinceViewed(mark, hash, seenIn string) bool {
	if mark == "" || seenIn == "" {
		return false
	}
	return strings.HasSuffix(mark, "@"+seenIn) && !strings.HasPrefix(mark, hash+"@")
}

func markValue(hash, seenIn string) string {
	if seenIn == "" {
		return hash
	}
	return hash + "@" + seenIn
}
