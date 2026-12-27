package artifacts

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/editorui"
	"rove-native/internal/feature"
	"rove-native/internal/state"
)

type viewer struct {
	reg    *feature.Registry
	app    *state.App
	taskID string
	path   string
	kind   string
}

func (v viewer) render() {
	ctx := ui.Current()
	app := v.app
	ui.Column().Style(
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.MinWidth(0),
	).Children(func() {
		switch v.kind {
		case kindPage:
			pageBody(app, ctx, v.taskID, v.path)
		case kindTable:
			tableBody(app, ctx, v.taskID, v.path)
		case kindJSON:
			jsonBody(app, ctx, v.taskID, v.path)
		case kindNotebook:
			notebookBody(app, ctx, v.taskID, v.path)
		default:
			editorui.PlaceholderLine(app, func() string { return tr("artifact.notPreviewable") })
		}
		notesBar(app, v.reg, ctx, v.taskID, v.path)
	})
}
