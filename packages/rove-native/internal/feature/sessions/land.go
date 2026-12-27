package sessions

import (
	"strings"

	"rove-native/internal/landflow"
	"rove-native/internal/state"
)

func codeHost(t state.Task) string {
	if t.Machine != nil && t.Machine.Label != "" {
		return t.Machine.Label
	}
	return t.WorkspaceOn
}

func firstLine(text string) string {
	line, _, _ := strings.Cut(text, "\n")
	return line
}

// Land reads the branch first and only writes after the person confirms.
func Land(app *state.App, id string) {
	landflow.Open(app, landflow.Target{TaskID: id, OnLanded: app.RefreshTasks})
}
