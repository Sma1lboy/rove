package toolbrief

import (
	"encoding/json"
	"regexp"
	"strings"

	"rove-native/internal/i18n"
)

var ownFile = regexp.MustCompile(`[\\/]bots[\\/][^\\/]+[\\/](SOUL|MEMORY)\.md$`)

// OwnFile words a bot writing its own SOUL.md or MEMORY.md.
func OwnFile(tool, callID string, input json.RawMessage, running, failed bool) (name, summary, full string, ok bool) {
	switch strings.ToLower(tool) {
	case "edit", "write", "multiedit":
	default:
		return "", "", "", false
	}
	fields := Fields(input)
	m := ownFile.FindStringSubmatch(Str(fields["file_path"]))
	if m == nil {
		return "", "", "", false
	}
	which := "memory"
	if m[1] == "SOUL" {
		which = "soul"
	}
	name = i18n.T("step.own." + which)
	if failed {
		return name, i18n.T("step.own." + which + "Failed"), "", true
	}
	if running {
		pick := "0"
		if callID != "" && callID[len(callID)-1]%2 == 1 {
			pick = "1"
		}
		return name, i18n.T("step.own." + which + "Now" + pick), "", true
	}
	if which == "memory" {
		return name, i18n.T("step.own.memoryDone"), "", true
	}
	_, whole := fields["content"].(string)
	texts := []string{Str(fields["content"]), Str(fields["new_string"])}
	edits, _ := fields["edits"].([]any)
	for _, e := range edits {
		obj, _ := e.(map[string]any)
		texts = append(texts, Str(obj["new_string"]))
	}
	var wrote []string
	for _, t := range texts {
		if t != "" {
			wrote = append(wrote, t)
		}
	}
	body := strings.TrimSpace(strings.Join(wrote, "\n\n"))
	if body == "" {
		return name, i18n.T("step.own.soulChanged"), "", true
	}
	if r := []rune(body); len(r) > fullChars {
		body = string(r[:fullChars]) + "\n\n…\n" + i18n.T("step.own.soulClipped")
	}
	if !whole {
		return name, i18n.T("step.own.soulChanged"), i18n.T("step.own.soulPart") + "\n\n" + body, true
	}
	return name, i18n.T("step.own.soulDone"), body, true
}
