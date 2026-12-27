package newsession

import (
	"fmt"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"rove-native/internal/i18n"
)

func spawnArgs(input startInput) map[string]any {
	args := map[string]any{}
	var primary startRepo
	var extras []startRepo
	if len(input.Repos) > 0 {
		primary = input.Repos[0]
		extras = input.Repos[1:]
	}
	if primary.Repo == "" && len(input.Clones) == 0 {
		return nil
	}
	title := ""
	if input.At != nil {
		title = deriveTitleFromPrompt(input.Prompt)
	}
	compare := len(input.Engines) > 1
	if primary.Repo != "" {
		args["repo"] = primary.Repo
		if primary.BaseRef != "" {
			args["baseBranch"] = primary.BaseRef
		}
	}
	if len(extras) > 0 {
		rows := make([]map[string]any, 0, len(extras))
		for _, e := range extras {
			row := map[string]any{"repo": e.Repo}
			if e.BaseRef != "" {
				row["baseRef"] = e.BaseRef
			}
			rows = append(rows, row)
		}
		args["extraRepos"] = rows
	}
	if len(input.Clones) > 0 {
		args["clones"] = slices.Clone(input.Clones)
	}
	if !compare && len(input.Repos)+len(input.Clones) > 1 && input.Branch != "" {
		args["branch"] = input.Branch
	}
	if input.At != nil {
		args["scheduleAt"] = input.At.UTC().Format("2006-01-02T15:04:05.000Z")
		args["schedulePrompt"] = input.Prompt
	} else if input.Prompt != "" {
		args["prompt"] = input.Prompt
	}
	if title != "" {
		args["title"] = title
	}
	if compare {
		agents := make([]string, 0, len(input.Engines))
		for _, id := range input.Engines {
			agents = append(agents, id+":1")
		}
		args["agents"] = strings.Join(agents, ",")
		if m := agentPins("model", input.Engines, input.PinsOf); len(m) > 0 {
			args["agentModels"] = m
		}
		if m := agentPins("effort", input.Engines, input.PinsOf); len(m) > 0 {
			args["agentEfforts"] = m
		}
	} else {
		if input.Engine != "" {
			args["engine"] = input.Engine
			if input.CommandFrom != "" {
				args["commandFrom"] = input.CommandFrom
			}
		}
		if input.Pins.Model != "" {
			args["model"] = input.Pins.Model
		}
		if input.Pins.Effort != "" {
			args["effort"] = input.Pins.Effort
		}
	}
	return args
}

func agentPins(field string, ids []string, pinsOf map[string]enginePins) map[string]string {
	out := map[string]string{}
	for _, id := range ids {
		pins := pinsOf[id]
		value := pins.Model
		if field == "effort" {
			value = pins.Effort
		}
		value = strings.TrimSpace(value)
		if value != "" {
			out[id] = value
		}
	}
	return out
}

func remoteSpawnArgs(pick remotePickState, machine, engine, prompt, baseRef, checkout string, engineThere bool, pins enginePins) map[string]any {
	args := map[string]any{"repo": pick.Ref, "machine": machine}
	if checkout != "" {
		args["repo"] = checkout
		args["noWorktree"] = true
	}
	if pick.Clone {
		args["clone"] = true
	}
	if baseRef != "" && checkout == "" {
		args["baseBranch"] = baseRef
	}
	if prompt != "" {
		args["prompt"] = prompt
	}
	if engine != "" {
		args["engine"] = engine
	}
	if engineThere {
		args["engineThere"] = true
	}
	if pins.Model != "" {
		args["model"] = pins.Model
	}
	if pins.Effort != "" {
		args["effort"] = pins.Effort
	}
	if pick.Clone && !engineThere && prompt != "" {
		args["background"] = true
	}
	return args
}

var attachmentLine = regexp.MustCompile(`^(?:images|pdf|files)\[\d+\]: (?:\/.+)$`)

func deriveTitleFromPrompt(prompt string) string {
	lines := strings.Split(prompt, "\n")
	var kept []string
	var names []string
	for _, line := range lines {
		trimmed := strings.TrimSpace(line)
		if attachmentLine.MatchString(trimmed) {
			path := strings.TrimSpace(trimmed[strings.Index(trimmed, ":")+1:])
			if base, _ := splitRepoRow(path); base != "" {
				names = append(names, base)
			}
			continue
		}
		kept = append(kept, line)
	}
	collapsed := strings.Join(strings.Fields(strings.Join(kept, " ")), " ")
	if collapsed == "" {
		collapsed = strings.Join(names, ", ")
	}
	if collapsed == "" {
		return ""
	}
	if utf8.RuneCountInString(collapsed) <= 40 {
		return collapsed
	}
	r := []rune(collapsed)
	return string(r[:40]) + "…"
}

func withRefs(prompt string, attachments []attachment) string {
	if len(attachments) == 0 {
		return prompt
	}
	labels := map[string]string{"image": "images", "pdf": "pdf"}
	refs := make([]string, 0, len(attachments))
	for _, a := range attachments {
		if a.Path == "" {
			continue
		}
		label := labels[a.Kind]
		if label == "" {
			label = "files"
		}
		refs = append(refs, fmt.Sprintf("%s[%d]: %s", label, len(refs), a.Path))
	}
	if len(refs) == 0 {
		return prompt
	}
	if strings.TrimSpace(prompt) == "" {
		return strings.Join(refs, "\n")
	}
	return prompt + "\n\n" + strings.Join(refs, "\n")
}

var afterRe = regexp.MustCompile(`(?i)^\+\s*(?:(\d+)\s*h)?\s*(?:(\d+)\s*m)?$`)

var clockRe = regexp.MustCompile(`(?i)^(?:(today|tomorrow|今天|明天)\s*)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$`)

func parseStartAt(text string, now time.Time) *time.Time {
	input := strings.TrimSpace(text)
	if m := afterRe.FindStringSubmatch(input); m != nil && (m[1] != "" || m[2] != "") {
		hours, mins := 0, 0
		if m[1] != "" {
			fmt.Sscanf(m[1], "%d", &hours)
		}
		if m[2] != "" {
			fmt.Sscanf(m[2], "%d", &mins)
		}
		minutes := hours*60 + mins
		if minutes <= 0 {
			return nil
		}
		at := now.Add(time.Duration(minutes) * time.Minute)
		return &at
	}
	m := clockRe.FindStringSubmatch(input)
	if m == nil {
		return nil
	}
	day := strings.ToLower(m[1])
	hour := 0
	fmt.Sscanf(m[2], "%d", &hour)
	minute := 0
	if m[3] != "" {
		fmt.Sscanf(m[3], "%d", &minute)
	}
	meridiem := strings.ToLower(m[4])
	if meridiem != "" {
		if hour < 1 || hour > 12 {
			return nil
		}
		hour = hour%12 + 12*map[bool]int{true: 1}[meridiem == "pm"]
	}
	if hour > 23 || minute > 59 {
		return nil
	}
	loc := now.Location()
	at := time.Date(now.Year(), now.Month(), now.Day(), hour, minute, 0, 0, loc)
	tomorrow := day == "tomorrow" || day == "明天"
	if tomorrow {
		at = at.AddDate(0, 0, 1)
	} else if !at.After(now) {
		if day != "" {
			return nil
		}
		at = at.AddDate(0, 0, 1)
	}
	if !at.After(now) {
		return nil
	}
	return &at
}

func formatStartsAt(at, now time.Time) string {
	same := at.Year() == now.Year() && at.Month() == now.Month() && at.Day() == now.Day()
	if same {
		return fmt.Sprintf("%02d:%02d", at.Hour(), at.Minute())
	}
	weekdaysZh := []string{"周日", "周一", "周二", "周三", "周四", "周五", "周六"}
	weekdaysEn := []string{"Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"}
	day := weekdaysEn[int(at.Weekday())]
	if i18n.LocalePeek() == "zh" {
		day = weekdaysZh[int(at.Weekday())]
	}
	return fmt.Sprintf("%s %02d:%02d", day, at.Hour(), at.Minute())
}
