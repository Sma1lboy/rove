package rich

import "strings"

// leftAlign drops the colons of table delimiter rows: rove-web's cells ignore a
// column's alignment and MyGo has no option for that. Each colon becomes a
// dash, so source offsets and line numbers stay as they were.
func leftAlign(src string) string {
	if !strings.Contains(src, ":-") && !strings.Contains(src, "-:") {
		return src
	}
	lines := strings.Split(src, "\n")
	fence := ""
	for i, line := range lines {
		text := strings.TrimLeft(line, " \t>")
		switch {
		case fence != "":
			if strings.HasPrefix(text, fence) {
				fence = ""
			}
		case strings.HasPrefix(text, "```") || strings.HasPrefix(text, "~~~"):
			fence = text[:3]
		case strings.Contains(text, "|") && strings.Contains(text, "-") && strings.Trim(text, "|:- \t\r") == "":
			lines[i] = strings.ReplaceAll(line, ":", "-")
		}
	}
	return strings.Join(lines, "\n")
}
