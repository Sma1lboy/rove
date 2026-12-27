package update

import (
	"context"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/egoist/mygo"
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/markdown"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

const whatsNewPageID = "whats-new"

type whatsNewState struct {
	Active bool
	From   string
	To     string
	Note   *note
	Loaded bool
	Failed bool
}

type whatsNewModel struct {
	request  func(context.Context, string, any, any) error
	post     func(func())
	state    *ui.Signal[whatsNewState]
	prevPage string
}

var whatsNewModels = map[*state.App]*whatsNewModel{}

func whatsNewFor(app *state.App) *whatsNewModel {
	if m, ok := whatsNewModels[app]; ok {
		return m
	}
	m := &whatsNewModel{
		request: app.Client.Request,
		post:    app.Post,
		state:   ui.NewSignal(whatsNewState{}),
	}
	whatsNewModels[app] = m
	return m
}

func RegisterWhatsNew(r *feature.Registry) {
	r.AddPage(feature.Page{
		ID:    whatsNewPageID,
		Title: func() string { return i18n.Peek("whatsnew.title") },
		Icon:  "star",
		View:  viewWhatsNew,
	})
	r.AddCommand(feature.Command{
		ID:       "whatsnew.open",
		Title:    func() string { return i18n.Peek("whatsnew.title") },
		Keywords: "whats new release notes 更新内容 新版本",
		Run:      func(app *state.App) { openWhatsNew(app) },
	})
}

func viewWhatsNew(app *state.App, _ *feature.Registry) {
	m := whatsNewFor(app)
	if c := ui.Current(); c != nil {
		app.Attach(c)
	}
	if !m.state.Peek().Active {
		openWhatsNew(app)
	}
	ui.Shortcut(0, ui.KeyQ, func() { dismissWhatsNew(app) })
	ui.Shortcut(0, ui.KeyEscape, func() { dismissWhatsNew(app) })
	ui.Shortcut(0, ui.KeyEnter, func() { dismissWhatsNew(app) })
	sz := theme.Type(func() float64 { return app.Prefs.Get().UIFontSize })
	ui.Dynamic(func() {
		_ = app.Palette.Get()
		st := m.state.Get()
		ui.Column().Style(
			s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Height(s.Fill),
			s.Background(func() s.Color { return app.Palette.Get().Paper }),
		).Children(func() {
			ui.Row().Style(
				s.Width(s.Fill), s.Padding(18, 28, 8, 28), s.Gap(10), s.Align(s.Center),
			).Children(func() {
				ui.Text(func() string { return i18n.T("whatsnew.title") }).Style(
					s.FontSize(sz.Display), s.FontWeight(s.Semibold),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				ui.Box().Style(s.Grow(1))
				ui.Text(func() string { return i18n.T("whatsnew.keys") }).Style(
					s.FontSize(sz.Meta), s.TextColor(muted(app)),
				)
			})
			ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
				ui.Column().Style(
					s.Width(s.Fill), s.MaxWidth(820), s.Padding(4, 28, 24, 28), s.Gap(12),
				).Children(func() {
					if st.From != "" && st.To != "" {
						ui.Text(fillPeek("whatsnew.upgraded", "from", st.From, "to", st.To)).Style(
							s.FontSize(sz.Body), s.Wrap(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						)
					}
					ui.Dynamic(func() {
						cur := m.state.Get()
						if !cur.Loaded {
							ui.Text(func() string { return i18n.T("whatsnew.loading") }).Style(
								s.FontSize(sz.Meta), s.TextColor(muted(app)),
							)
							return
						}
						if cur.Failed || cur.Note == nil {
							ui.Text(func() string { return i18n.T("whatsnew.unavailable") }).Style(
								s.FontSize(sz.Meta), s.Wrap(true), s.TextColor(muted(app)),
							)
							return
						}
						ui.Text("v"+cur.Note.Version).Style(
							s.Font(theme.MonoFont), s.FontSize(sz.Title), s.FontWeight(s.Semibold),
							s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
						)
						markdown.View(func() string { return cur.Note.Body }, notesMD(app, sz.Body()))
					})
				})
			})
			ui.Row().Style(
				s.Width(s.Fill), s.Padding(10, 28, 12, 28), s.Gap(10), s.Align(s.Center),
				s.BorderWidth(1, 0, 0, 0), s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
			).Children(func() {
				ui.Box().Style(s.Grow(1))
				kit.Button(app, kit.ButtonProps{Key: "whatsnew-release", Label: func() string { return i18n.T("whatsnew.openRelease") }, OnClick: func() {
					url := ""
					cur := m.state.Get()
					if cur.Note != nil && cur.Note.URL != "" {
						url = cur.Note.URL
					} else if cur.To != "" {
						url = releaseBase + cur.To
					}
					if url != "" {
						_ = mygo.Shell.OpenExternal(url)
					}
				}})
				kit.Button(app, kit.ButtonProps{Key: "whatsnew-continue", Label: func() string { return i18n.T("whatsnew.continue") }, Tone: kit.Primary, OnClick: func() {
					dismissWhatsNew(app)
				}})
			})
		})
	})
}

func notesVersion(version string) string {
	if i := strings.Index(version, "-"); i >= 0 && !strings.HasPrefix(version[i:], "-next.") {
		return version[:i]
	}
	return version
}

func semver(version string) [3]int {
	var out [3]int
	parts := strings.FieldsFunc(version, func(r rune) bool { return r == '.' || r == '-' })
	for i := 0; i < len(parts) && i < 3; i++ {
		n, _ := strconv.Atoi(parts[i])
		out[i] = n
	}
	return out
}

func newerVersion(a, b string) bool {
	x, y := semver(a), semver(b)
	for i := 0; i < 3; i++ {
		if x[i] != y[i] {
			return x[i] > y[i]
		}
	}
	return false
}

func whatsNewSeenFile() (string, error) {
	if dir := os.Getenv("ROVE_NATIVE_STATE_DIR"); dir != "" {
		return filepath.Join(dir, "whats-new-seen"), nil
	}
	dir, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(dir, "rove-native", "whats-new-seen"), nil
}

func readWhatsNewSeen() string {
	path, err := whatsNewSeenFile()
	if err != nil {
		return ""
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(data))
}

func writeWhatsNewSeen(version string) {
	path, err := whatsNewSeenFile()
	if err != nil {
		return
	}
	if os.MkdirAll(filepath.Dir(path), 0o755) != nil {
		return
	}
	_ = os.WriteFile(path, []byte(version), 0o644)
}

func loadWhatsNew(app *state.App, version, from string) {
	m := whatsNewFor(app)
	m.state.Set(whatsNewState{Active: true, From: from, To: version})
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply struct {
			Notes *note `json:"notes"`
		}
		err := m.request(ctx, "release.notes", map[string]any{
			"version": notesVersion(version), "locale": i18n.LocalePeek(),
		}, &reply)
		m.post(func() {
			cur := m.state.Peek()
			if !cur.Active || cur.To != version {
				return
			}
			cur.Loaded = true
			if err != nil {
				cur.Failed = true
			} else {
				cur.Note = reply.Notes
			}
			m.state.Set(cur)
		})
	}()
}

func openWhatsNew(app *state.App) {
	m := whatsNewFor(app)
	version := ""
	if hello := app.Conn.Peek().Hello; hello != nil {
		version = strings.TrimSpace(hello.RoveVersion)
	}
	if version == "" {
		if reply := modelFor(app).Reply.Peek(); reply.Current != "" {
			version = reply.Current
		}
	}
	from := readWhatsNewSeen()
	if version != "" && from == "" {
		writeWhatsNewSeen(version)
	}
	if from == version {
		from = ""
	}
	m.prevPage = app.Page.Peek()
	if m.prevPage == whatsNewPageID {
		m.prevPage = ""
	}
	loadWhatsNew(app, version, from)
	app.Page.Set(whatsNewPageID)
}

func dismissWhatsNew(app *state.App) {
	m := whatsNewFor(app)
	st := m.state.Peek()
	if !st.Active && app.Page.Peek() != whatsNewPageID {
		return
	}
	m.state.Set(whatsNewState{})
	if app.Page.Peek() == whatsNewPageID {
		if m.prevPage != "" && m.prevPage != whatsNewPageID {
			app.Page.Set(m.prevPage)
		} else {
			app.Page.Set("")
		}
	}
	m.prevPage = ""
}

func WatchWhatsNew(app *state.App) {
	app.Client.OnOpen(func() {
		go func() {
			for i := 0; i < 30; i++ {
				hello := app.Conn.Peek().Hello
				if hello != nil && strings.TrimSpace(hello.RoveVersion) != "" {
					version := strings.TrimSpace(hello.RoveVersion)
					app.Post(func() {
						seen := readWhatsNewSeen()
						writeWhatsNewSeen(version)
						if seen == "" || !newerVersion(version, seen) {
							return
						}
						m := whatsNewFor(app)
						m.prevPage = app.Page.Peek()
						if m.prevPage == whatsNewPageID {
							m.prevPage = ""
						}
						loadWhatsNew(app, version, seen)
						app.Page.Set(whatsNewPageID)
					})
					return
				}
				time.Sleep(100 * time.Millisecond)
			}
		}()
	})
}
