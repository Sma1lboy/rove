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
	if len(a)*len(b) > 4_000_000 {
		return nil
	}
	dp := make([][]int, len(a)+1)
	for i := range dp {
		dp[i] = make([]int, len(b)+1)
	}
	for i := len(a) - 1; i >= 0; i-- {
		for j := len(b) - 1; j >= 0; j-- {
			if a[i] == b[j] {
				dp[i][j] = dp[i+1][j+1] + 1
			} else if dp[i+1][j] >= dp[i][j+1] {
				dp[i][j] = dp[i+1][j]
			} else {
				dp[i][j] = dp[i][j+1]
			}
		}
	}
	var out []DiffLine
	i, j := 0, 0
	for i < len(a) && j < len(b) {
		if a[i] == b[j] {
			out = append(out, DiffLine{Kind: ' ', OldNo: i + 1, NewNo: j + 1, Text: a[i]})
			i++
			j++
		} else if dp[i+1][j] >= dp[i][j+1] {
			out = append(out, DiffLine{Kind: '-', OldNo: i + 1, Text: a[i]})
			i++
		} else {
			out = append(out, DiffLine{Kind: '+', NewNo: j + 1, Text: b[j]})
			j++
		}
	}
	for ; i < len(a); i++ {
		out = append(out, DiffLine{Kind: '-', OldNo: i + 1, Text: a[i]})
	}
	for ; j < len(b); j++ {
		out = append(out, DiffLine{Kind: '+', NewNo: j + 1, Text: b[j]})
	}
	return out
}

func PatchView(app *state.App, lines []DiffLine) ui.Element {
	sz := typeScale(app)
	const most = 800
	if len(lines) > most {
		lines = lines[:most]
	}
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
					}
					return app.Palette.Get().Ink
				}),
			)
		}
	})
}

func PatchLines(app *state.App, patch string, tooDifferent func() string) ui.Element {
	lines := ParsePatch(patch)
	if len(lines) == 0 {
		return placeholderLine(app, tooDifferent)
	}
	return PatchView(app, lines)
}
