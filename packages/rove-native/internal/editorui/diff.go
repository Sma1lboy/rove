package editorui

import (
	"strconv"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/state"
)

type DiffLine struct {
	Kind  byte
	OldNo int
	NewNo int
	Text  string
}

func ParsePatch(patch string) []DiffLine {
	var out []DiffLine
	oldNo, newNo := 0, 0
	for _, raw := range strings.Split(patch, "\n") {
		line := strings.TrimSuffix(raw, "\r")
		if strings.HasPrefix(line, "@@") {
			if a, b, ok := parseHunkHeader(line); ok {
				oldNo, newNo = a, b
			}
			continue
		}
		if strings.HasPrefix(line, "--- ") || strings.HasPrefix(line, "+++ ") || strings.HasPrefix(line, "diff --git ") || strings.HasPrefix(line, "index ") {
			continue
		}
		if strings.HasPrefix(line, "+") {
			out = append(out, DiffLine{Kind: '+', NewNo: newNo, Text: line[1:]})
			newNo++
			continue
		}
		if strings.HasPrefix(line, "-") {
			out = append(out, DiffLine{Kind: '-', OldNo: oldNo, Text: line[1:]})
			oldNo++
			continue
		}
		if strings.HasPrefix(line, " ") {
			out = append(out, DiffLine{Kind: ' ', OldNo: oldNo, NewNo: newNo, Text: line[1:]})
			oldNo++
			newNo++
		}
	}
	return out
}

func parseHunkHeader(line string) (int, int, bool) {
	fields := strings.Fields(line)
	if len(fields) < 3 {
		return 0, 0, false
	}
	parse := func(s string) (int, bool) {
		s = strings.TrimPrefix(s, "-")
		s = strings.TrimPrefix(s, "+")
		if i := strings.IndexByte(s, ','); i >= 0 {
			s = s[:i]
		}
		n, err := strconv.Atoi(s)
		if err != nil {
			return 0, false
		}
		return n, true
	}
	a, ok1 := parse(fields[1])
	b, ok2 := parse(fields[2])
	return a, b, ok1 && ok2
}

func SimpleDiff(disk, mine string) []DiffLine {
	if disk == mine {
		return nil
	}
	a := strings.Split(disk, "\n")
	b := strings.Split(mine, "\n")
	head := 0
	for head < len(a) && head < len(b) && a[head] == b[head] {
		head++
	}
	tail := 0
	for tail < len(a)-head && tail < len(b)-head && a[len(a)-1-tail] == b[len(b)-1-tail] {
		tail++
	}
	x, y := a[head:len(a)-tail], b[head:len(b)-tail]
	if len(x)*len(y) > 4_000_000 {
		return nil
	}
	dp := make([][]int32, len(x)+1)
	for i := range dp {
		dp[i] = make([]int32, len(y)+1)
	}
	for i := len(x) - 1; i >= 0; i-- {
		for j := len(y) - 1; j >= 0; j-- {
			if x[i] == y[j] {
				dp[i][j] = dp[i+1][j+1] + 1
			} else {
				dp[i][j] = max(dp[i+1][j], dp[i][j+1])
			}
		}
	}
	var all []DiffLine
	same := func(i, j int) {
		all = append(all, DiffLine{Kind: ' ', OldNo: i + 1, NewNo: j + 1, Text: a[i]})
	}
	for i := range head {
		same(i, i)
	}
	i, j := 0, 0
	for i < len(x) || j < len(y) {
		switch {
		case i < len(x) && j < len(y) && x[i] == y[j]:
			same(head+i, head+j)
			i++
			j++
		case i < len(x) && (j == len(y) || dp[i+1][j] >= dp[i][j+1]):
			all = append(all, DiffLine{Kind: '-', OldNo: head + i + 1, Text: x[i]})
			i++
		default:
			all = append(all, DiffLine{Kind: '+', NewNo: head + j + 1, Text: y[j]})
			j++
		}
	}
	for k := range tail {
		same(len(a)-tail+k, len(b)-tail+k)
	}
	return hunks(all, 3)
}

func hunks(all []DiffLine, context int) []DiffLine {
	near := make([]bool, len(all))
	for i, line := range all {
		if line.Kind != ' ' {
			for k := max(i-context, 0); k <= min(i+context, len(all)-1); k++ {
				near[k] = true
			}
		}
	}
	var out []DiffLine
	for i, line := range all {
		if !near[i] {
			continue
		}
		if i == 0 || !near[i-1] {
			out = append(out, DiffLine{Kind: '@', Text: "@@ " + strconv.Itoa(max(line.OldNo, 1))})
		}
		out = append(out, line)
	}
	return out
}

func PatchView(app *state.App, lines []DiffLine) ui.Element {
	sz := typeScale(app)
	const most = 800
	more := max(len(lines)-most, 0)
	lines = lines[:len(lines)-more]
	return ui.Column().Style(
		s.Width(s.Fill), s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }), s.Radius(6),
	).Children(func() {
		for _, line := range lines {
			row := line
			prefix := "  "
			switch row.Kind {
			case '+':
				prefix = "+ "
			case '-':
				prefix = "- "
			case '@':
				prefix = ""
			}
			ui.Text(prefix+row.Text).Selectable().Style(
				s.Width(s.Fill), s.Padding(0, 8), s.FontSize(sz.Mono), s.Font("monospace"), s.SingleLine(true),
				s.LineHeight(1.45),
				s.Background(func() s.Color {
					switch row.Kind {
					case '+':
						return app.Palette.Get().DiffAddedBg
					case '-':
						return app.Palette.Get().DiffRemovedBg
					}
					return s.Transparent
				}),
				s.TextColor(func() s.Color {
					switch row.Kind {
					case '+':
						return app.Palette.Get().DiffAdded
					case '-':
						return app.Palette.Get().DiffRemoved
					case '@':
						return app.Palette.Get().Subtle
					}
					return app.Palette.Get().Ink
				}),
			)
		}
		if more > 0 {
			placeholderLine(app, func() string { return fillKey("editor.moreLines", "count", strconv.Itoa(more)) })
		}
	})
}

func PatchLines(app *state.App, patch string) ui.Element {
	lines := ParsePatch(patch)
	if len(lines) == 0 {
		return placeholderLine(app, func() string { return tr("editor.sameText") })
	}
	return PatchView(app, lines)
}
