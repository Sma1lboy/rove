package artifacts

import (
	"github.com/egoist/mygo/ui"
	"strings"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

const (
	kindPage     = "page"
	kindTable    = "table"
	kindJSON     = "json"
	kindNotebook = "notebook"
)

var byExtension = map[string]string{
	"html":    kindPage,
	"htm":     kindPage,
	"svg":     kindPage,
	"csv":     kindTable,
	"tsv":     kindTable,
	"json":    kindJSON,
	"jsonc":   kindJSON,
	"jsonl":   kindJSON,
	"ndjson":  kindJSON,
	"geojson": kindJSON,
	"ipynb":   kindNotebook,
}

func KindOf(path string) string {
	name := path
	if i := strings.LastIndexByte(name, '/'); i >= 0 {
		name = name[i+1:]
	}
	dot := strings.LastIndexByte(name, '.')
	if dot < 0 {
		return ""
	}
	return byExtension[strings.ToLower(name[dot+1:])]
}

func Match(path string) bool { return KindOf(path) != "" }

func Register(r *feature.Registry) {
	r.SetNotesBar(func(app *state.App, taskID, path string) { notesBar(app, r, ui.Current(), taskID, path) })
	r.AddPreview(feature.Preview{
		ID:    "artifacts",
		Match: Match,
		View:  func(app *state.App, taskID, path string) { view(r, app, taskID, path) },
	})
}

func view(reg *feature.Registry, app *state.App, taskID, path string) {
	kind := KindOf(path)
	ui := viewer{
		reg:    reg,
		app:    app,
		taskID: taskID,
		path:   path,
		kind:   kind,
	}
	ui.render()
}

func fill(tpl string, pairs ...string) string {
	if len(pairs) == 0 {
		return tpl
	}
	var b strings.Builder
	for i := 0; i < len(tpl); i++ {
		if tpl[i] == '{' {
			if end := strings.IndexByte(tpl[i:], '}'); end > 0 {
				key := tpl[i+1 : i+end]
				found := false
				for j := 0; j+1 < len(pairs); j += 2 {
					if pairs[j] == key {
						b.WriteString(pairs[j+1])
						i += end
						found = true
						break
					}
				}
				if found {
					continue
				}
			}
		}
		b.WriteByte(tpl[i])
	}
	return b.String()
}

func tr(key string) string { return i18n.T(key) }

func trPeek(key string) string { return i18n.Peek(key) }
