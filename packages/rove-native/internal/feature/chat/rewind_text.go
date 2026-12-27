package chat

import (
	"fmt"
	"path"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
)

func (m *Model) note(id, title, typ string, timeout time.Duration) {
	if m.ctx != nil {
		m.ctx.AddToast(ui.Toast{ID: id, Type: typ, Title: title, Timeout: timeout})
	}
}

const namedFiles = 3

var rewindCopies = regexp.MustCompile(`^.*?/\.?rove-rewind-[^/]+/`)

func copyFolder(p string) string {
	if m := rewindCopies.FindString(p); m != "" {
		return strings.TrimSuffix(m, "/")
	}
	return path.Dir(p)
}

func withinFolder(p string) string {
	inside := strings.TrimPrefix(p, copyFolder(p)+"/")
	if parts := strings.Split(inside, "/"); len([]rune(inside)) > 40 && len(parts) > 2 {
		return parts[0] + "/…/" + parts[len(parts)-1]
	}
	return inside
}

func namedList(paths []string, show func(string) string) string {
	var names []string
	for _, p := range paths[:min(len(paths), namedFiles)] {
		names = append(names, show(p))
	}
	out := strings.Join(names, ", ")
	if len(paths) > namedFiles {
		return fmt.Sprintf(i18n.Peek("chat.rewind.andMore"), out, len(paths)-namedFiles)
	}
	return out
}

func largeNames(large *rewindLarge) string {
	names := strings.Join(large.Names, ", ")
	if large.Count > len(large.Names) {
		return fmt.Sprintf(i18n.Peek("chat.rewind.andMore"), names, large.Count-len(large.Names))
	}
	return names
}

func asideTimeout(aside []string) time.Duration {
	if len(aside) > 0 {
		return 30 * time.Second
	}
	return 0
}

// withAside adds where Rove kept the copies of files still being written.
func withAside(text string, aside []string) string {
	if len(aside) == 0 {
		return text
	}
	var folders []string
	for _, p := range aside {
		if f := copyFolder(p); !slices.Contains(folders, f) {
			folders = append(folders, f)
		}
	}
	said := fmt.Sprintf(i18n.Peek("chat.rewind.aside"), len(aside))
	return text + " " + fmt.Sprintf(i18n.Peek("rewind.asideIn"), said, strings.Join(folders, ", "), namedList(aside, withinFolder))
}

func flippedText(redone bool, reply rewindReply) string {
	edited := 0
	var left []string
	for _, f := range reply.Files {
		if !f.Reverts {
			left = append(left, f.Path)
		} else if f.Owner == "hand" || f.Owner == "mixed" {
			edited++
		}
	}
	said := []string{i18n.Peek("rewind.undone")}
	if redone {
		said[0] = i18n.Peek("rewind.redone")
	}
	if edited > 0 {
		said = append(said, fmt.Sprintf(i18n.Peek("rewind.flippedEdits"), edited))
	}
	if len(left) > 0 {
		said = append(said, fmt.Sprintf(i18n.Peek("rewind.flippedLeft"), namedList(left, path.Base)))
	}
	return withAside(strings.Join(said, " "), reply.Aside)
}
