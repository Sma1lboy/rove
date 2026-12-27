package newsession

import (
	"context"
	"rove-native/internal/feature/composer"
	"rove-native/internal/kit"
	"slices"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func isPastedFolder(text string) bool {
	t := strings.ToLower(strings.TrimSpace(text))
	if t == "" {
		return false
	}
	if strings.HasPrefix(t, "~") || strings.HasPrefix(t, "/") || strings.HasPrefix(t, "'") || strings.HasPrefix(t, `"`) {
		return true
	}
	if strings.HasPrefix(t, "file:") {
		return true
	}
	if len(t) >= 3 && t[1] == ':' && (t[2] == '/' || t[2] == '\\') {
		return true
	}
	return strings.HasPrefix(t, `\\`)
}

func parentOf(base string) string {
	clean := stripTrailingSlash(base)
	_, dir := splitRepoRow(clean)
	if dir == "" {
		return base
	}
	return stripTrailingSlash(dir)
}

func folderBrowser(app *state.App, ns *session, start string, picked func() []string, onUse func(path string, add bool), onBack func()) {
	dir := ui.NewSignal(start)
	text := ui.NewSignal("")
	cursor := ui.NewSignal(0)
	listing := ui.NewSignalFunc(fsListing{}, func(a, b fsListing) bool {
		return a.Base == b.Base && a.Home == b.Home &&
			slices.Equal(a.Names, b.Names) && slices.Equal(a.Git, b.Git) && strPtrEqual(a.Dir, b.Dir)
	})
	failed := ui.NewSignal(false)
	seq := 0

	var input *ui.TextInputElement
	ui.Effect(func() {
		dirVal := dir.Get()
		textVal := text.Get()
		asked := dirVal + textVal
		if isPastedFolder(textVal) {
			asked = strings.TrimSpace(textVal)
		}
		seq++
		mySeq := seq
		go func(gen int, asked string) {
			ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
			defer cancel()
			var res fsListing
			err := ns.request(ctx, "fs.subdirs", map[string]any{"path": asked}, &res)
			ns.dispatch(func() {
				if gen != seq {
					return
				}
				if err != nil {
					failed.Set(true)
					listing.Set(fsListing{})
					return
				}
				failed.Set(false)
				listing.Set(res)
				if textVal == "" && res.Base != "" && res.Base != dir.Peek() {
					dir.Set(res.Base)
				}
			})
		}(mySeq, asked)
	})

	rowsFor := func() []folderRow {
		dirVal := dir.Peek()
		textVal := text.Peek()
		l := listing.Peek()
		baseVal := dirVal
		if l.Base != "" {
			baseVal = l.Base
		}
		here := stripTrailingSlash(baseVal)
		pasted := isPastedFolder(textVal)
		var typed string
		if pasted && l.Dir != nil {
			typed = *l.Dir
		}
		hereName := repoFolder(here)
		if hereName == "" {
			hereName = here
		}
		var rows []folderRow
		if typed != "" {
			rows = append(rows, folderRow{Key: "\x00use-typed", Text: sprintfUse(typed)})
		}
		if textVal == "" && parentOf(baseVal) != baseVal {
			rows = append(rows, folderRow{Key: "\x00up", Text: "..", Dim: i18n.T("newsession.folderParent")})
		}
		for _, name := range l.Names {
			dim := ""
			if slices.Contains(l.Git, name) {
				dim = i18n.T("newsession.folderGit")
			}
			rows = append(rows, folderRow{Key: name, Text: name + "/", Dim: dim})
		}
		if typed == "" {
			rows = append(rows, folderRow{Key: "\x00use", Text: sprintfUse(hereName)})
		}
		rows = append(rows, folderRow{Key: "\x00back", Text: i18n.T("newsession.folderBack")})
		return rows
	}
	rowPath := func(key, baseVal string) (string, bool) {
		switch key {
		case "\x00use-typed":
			l := listing.Peek()
			if l.Dir != nil {
				return stripTrailingSlash(*l.Dir), true
			}
			return "", false
		case "\x00use":
			return stripTrailingSlash(baseVal), true
		case "\x00up", "\x00back":
			return "", false
		default:
			sep := "/"
			if strings.HasSuffix(baseVal, "\\") {
				sep = "\\"
			} else if strings.HasSuffix(baseVal, "/") {
				sep = ""
			}
			return baseVal + sep + key, true
		}
	}
	currentBase := func() string {
		l := listing.Peek()
		if l.Base != "" {
			return l.Base
		}
		return dir.Peek()
	}
	goDir := func(next string) {
		dir.Set(next)
		text.Set("")
		cursor.Set(0)
	}
	pick := func(key string, add bool) {
		baseVal := currentBase()
		here := stripTrailingSlash(baseVal)
		switch key {
		case "\x00back":
			onBack()
		case "\x00up":
			goDir(parentOf(baseVal))
		case "\x00use-typed":
			if l := listing.Peek(); l.Dir != nil {
				onUse(*l.Dir, add)
			}
		case "\x00use":
			onUse(here, add)
		default:
			sep := "/"
			if strings.HasSuffix(baseVal, "\\") {
				sep = "\\"
			}
			onUse(baseVal+key+sep, add)
		}
	}
	openRow := func(key string, add bool) {
		switch key {
		case "\x00up":
			goDir(parentOf(currentBase()))
		case "\x00use", "\x00use-typed", "\x00back":
			pick(key, add)
		default:
			if add {
				pick(key, add)
				return
			}
			baseVal := currentBase()
			sep := "/"
			if strings.HasSuffix(baseVal, "\\") {
				sep = "\\"
			}
			goDir(baseVal + key + sep)
		}
	}

	ui.Column().Style(s.Width(s.Fill), s.Gap(2)).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Padding(2, 8, 2, 8), s.Gap(8), s.Align(s.Center)).Children(func() {
			backBtn := ui.Row().Key("newsession-folder-back").
				Label(func() string { return i18n.T("newsession.folderBack") }).
				KeepFocus()
			composer.BoxButton(backBtn, onBack)
			backBtn.Style(s.Padding(2, 4), s.Radius(6), s.Cursor(s.CursorPointer),
				s.Hover(s.Background(s.Palette.SurfaceHover))).Children(func() {
				ui.Text(func() string { return i18n.T("newsession.openFolderHeading") }).Style(
					s.FontSize(kit.Type(app).Meta), s.FontWeight(s.Medium),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
			})
			ui.Text(func() string { return currentBase() }).Style(
				s.Font("monospace"), s.FontSize(kit.Type(app).Meta), s.Grow(1), s.SingleLine(true), s.TextAlign(s.End),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		})
		ui.Row().Style(s.Width(s.Fill), s.Padding(0, 8, 2, 8)).Children(func() {
			input = textField(app, text, "newsession-folder-filter",
				func() string { return i18n.T("newsession.folderFilter") },
				func() string { return i18n.T("newsession.folderFilter") })
			input.OnTextKey(func(k ui.TextKey) bool {
				if input != nil && input.Composing() {
					return false
				}
				rows := rowsFor()
				at := clampInt(cursor.Peek(), len(rows))
				mods := ui.Current().Modifiers()
				add := mods&(ui.Shift|ui.Cmd|ui.Ctrl) != 0
				switch k.Key {
				case ui.KeyEscape:
					onBack()
					return true
				case ui.KeyDown:
					if len(rows) > 0 {
						cursor.Set((at + 1) % len(rows))
					}
					return true
				case ui.KeyUp:
					if len(rows) > 0 {
						cursor.Set((at - 1 + len(rows)) % len(rows))
					}
					return true
				case ui.KeyEnter:
					if len(rows) > 0 && at < len(rows) {
						openRow(rows[at].Key, add)
					}
					return true
				case ui.KeyLeft, ui.KeyBackspace:
					if text.Peek() == "" {
						goDir(parentOf(currentBase()))
						return true
					}
				case ui.KeyRight, ui.KeyTab:
					if text.Peek() != "" || len(rows) == 0 || at >= len(rows) {
						return false
					}
					row := rows[at]
					if strings.HasPrefix(row.Key, "\x00") {
						return false
					}
					if k.Key == ui.KeyTab {
						return true
					}
					openRow(row.Key, false)
					return true
				}
				return false
			})
		})
		ui.Dynamic(func() {
			rows := rowsFor()
			l := listing.Get()
			fail := failed.Get()
			baseVal := dir.Get()
			if l.Base != "" {
				baseVal = l.Base
			}
			actions := -1
			for i, r := range rows {
				if r.Key == "\x00use" || r.Key == "\x00use-typed" || r.Key == "\x00back" {
					actions = i
					break
				}
			}
			empty := len(l.Names) == 0 && !isPastedFolder(text.Get()) && !fail
			at := clampInt(cursor.Get(), len(rows))
			ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(300)).Children(func() {
				ui.Column().Style(s.Width(s.Fill), s.Gap(1)).Children(func() {
					for i, r := range rows {
						idx := i
						row := r
						if i == actions && empty {
							ui.Text(i18n.T("newsession.folderEmpty")).Style(
								s.Padding(6, 10), s.FontSize(kit.Type(app).Meta),
								s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
							)
							menuRule(app)
						}
						target, hasTarget := rowPath(row.Key, baseVal)
						checked := hasTarget && slices.Contains(picked(), target)
						menuRow(app, "newsession-folder:"+row.Key, func() bool { return checked },
							row.Text, row.Dim, nil, func() {
								mods := ui.Current().Modifiers()
								openRow(row.Key, mods&(ui.Shift|ui.Cmd|ui.Ctrl) != 0)
							}).
							OnPointer(func(ev ui.PointerEvent) {
								if ev.Kind == ui.PointerMove {
									cursor.Set(idx)
								}
							}).
							Style(s.Dynamic(func() s.Attr {
								if at == idx {
									return s.Background(s.Palette.SurfaceHover)
								}
								return s.Attr{}
							}))
					}
				})
			})
		})
		ui.Text(func() string { return i18n.T("newsession.folderHint") }).Style(
			s.FontSize(kit.Type(app).Meta), s.Padding(6, 10, 4, 10),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
	})
	ui.AfterFrame(func() {
		if input != nil && input.Valid() {
			input.Focus()
		}
	})
}

type folderRow struct {
	Key  string
	Text string
	Dim  string
}

func sprintfUse(name string) string {
	return strings.Replace(i18n.T("newsession.folderUse"), "%s", name, 1)
}

func clampInt(v, n int) int {
	if n <= 0 {
		return 0
	}
	if v < 0 || v >= n {
		return 0
	}
	return v
}
