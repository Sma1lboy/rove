package artifacts

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/editorui"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

func (l *fileLoader) reading() string {
	if l.progressRead > 0 && l.progressRead < l.progressTotal {
		return fill(tr("dataView.reading"), "read", kit.FileSize(l.progressRead), "total", kit.FileSize(l.progressTotal))
	}
	return ""
}

// loadStates draws the reading, failed and loading states until the file has been
// read once, then the view.
func loadStates(app *state.App, l *fileLoader, rev *ui.Signal[int], key string, view func()) {
	ui.Show(func() bool { rev.Get(); return l.parts == nil }, func() {
		ui.Show(func() bool { rev.Get(); return l.reading() != "" }, func() {
			editorui.NoteLine(app, func() string { rev.Get(); return l.reading() })
		}, func() {})
		ui.Show(func() bool { rev.Get(); return l.errTxt != "" }, func() {
			editorui.ErrorRow(app, func() string { rev.Get(); return l.errTxt }, l.retry, key+"-retry", 12, 12, 12, 12)
		}, func() {
			editorui.PendingRows(app, 8, 8, 12, 8, 12)
		})
	}, view)
}

// loadNotice is the read error and the "only the first part was read" line.
func loadNotice(app *state.App, l *fileLoader, rev *ui.Signal[int], partlyKey, key string) {
	sz := kit.Type(app)
	ui.Show(func() bool { rev.Get(); return l.errTxt != "" }, func() {
		editorui.ErrorRow(app, func() string { rev.Get(); return l.errTxt }, nil, "", 4, 12, 4, 12)
	}, func() {})
	ui.Show(func() bool { rev.Get(); return l.parts != nil && !l.parts.whole }, func() {
		ui.Row().Style(s.Width(s.Fill), s.Padding(4, 12), s.Gap(4), s.Align(s.Center), s.Wrap(true), s.NoShrink(true)).Children(func() {
			ui.Text(func() string {
				rev.Get()
				if l.parts == nil {
					return ""
				}
				return fill(tr(partlyKey), "shown", kit.FileSize(int64(len(l.parts.bytes))), "size", kit.FileSize(l.parts.size))
			}).Style(s.FontSize(sz.Meta), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
			ui.Show(func() bool { rev.Get(); return l.parts != nil && int64(len(l.parts.bytes)) < mostBytes }, func() {
				kit.Link(app, key+"-read-more", func() string {
					rev.Get()
					if r := l.reading(); r != "" {
						return r
					}
					return tr("dataView.readAll")
				}, l.readMore, kit.Muted).Disabled(func() bool { rev.Get(); return l.progressTotal > 0 })
			}, func() {})
		})
	}, func() {})
}
