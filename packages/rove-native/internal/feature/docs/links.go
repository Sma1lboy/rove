package docs

import (
	"net/url"
	"path"
	"slices"
	"strings"

	"github.com/egoist/mygo/ui/markdown"

	"rove-native/internal/state"
)

func (m *Model) linkedOptions(app *state.App, e *docEntry) *markdown.Options {
	options := docMarkdownOptions(app)
	options.OnLink = func(link string) bool { return m.openLinked(e, link) }
	return options
}

func (m *Model) openLinked(e *docEntry, link string) bool {
	target, err := url.Parse(strings.TrimSpace(link))
	if err != nil || target.Scheme != "" || target.Host != "" || target.Path == "" {
		return false
	}
	full := target.Path
	if !path.IsAbs(full) {
		full = path.Join(path.Dir(e.path()), full)
	}
	list := m.listFor(e.taskID)
	name := path.Base(full)
	if path.Dir(full) == path.Clean(list.dir) && slices.ContainsFunc(list.docs, func(doc DocRow) bool { return doc.Name == name }) {
		m.openDoc(e.taskID, name, false)
	}
	return true
}
