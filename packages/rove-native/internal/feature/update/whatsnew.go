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

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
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
}

type whatsNewModel struct {
	state    *ui.Signal[whatsNewState]
	open     *ui.Signal[bool]
	prevPage string
	loadedOn string
}

var whatsNewModels = map[*state.App]*whatsNewModel{}

func whatsNewFor(app *state.App) *whatsNewModel {
	if m, ok := whatsNewModels[app]; ok {
		return m
	}
	m := &whatsNewModel{
		state: ui.NewSignal(whatsNewState{}),
		open:  ui.NewSignal(false),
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
	c := ui.Current()
	app.Attach(c)
	if !m.state.Peek().Active {
		openWhatsNew(app)
	}
	m.open.Set(true)
	sz := theme.Type(func() float64 { return app.Prefs.Get().UIFontSize })
	size := c.Size()
	ui.Box().Style(
		s.Width(s.Fill), s.Height(s.Fill),
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
	)
	ui.Watch(m.open.Get, func(open, _ bool) {
		if !open {
			dismissWhatsNew(app)
		}
	})
	ui.DialogBase(m.open, func(backdrop, panel ui.Element) {
		backdrop.Style(
			s.Justify(s.Start), s.Align(s.Center),
			s.PaddingTop(func() float32 { return size.Get().Height * 0.12 }),
			s.PaddingLeft(16), s.PaddingRight(16),
			s.Background(s.RGBA(10, 10, 9, 0.62)),
		)
		panel.Label(i18n.Peek("whatsnew.title"))
		panel.Style(
			s.Width(620), s.MaxWidth(s.Percent(100)), s.MinHeight(0),
			s.MaxHeight(func() float32 { return size.Get().Height * 0.76 }),
			s.Padding(24), s.Gap(16), s.Radius(12),
			s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
			s.BorderWidth(0.5), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			s.Dynamic(func() s.Attr {
				alpha := float32(0.18)
				if app.Palette.Get().Dark {
					alpha = 0.6
				}
				return s.Shadow(s.BoxShadow{Y: 20, Blur: 56, Color: s.RGBA(0, 0, 0, alpha)})
			}),
		)
		ui.Shortcut(0, ui.KeyQ, func() { dismissWhatsNew(app) })
		whatsNewContent(app, m, sz, size)
	})
}

func whatsNewContent(app *state.App, m *whatsNewModel, sz theme.TypeScale, size ui.Reader[ui.Size]) {
	ink := func() s.Color { return app.Palette.Get().Ink }
	ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Align(s.Center), s.NoShrink(true)).Children(func() {
		ui.Text(func() string { return i18n.T("whatsnew.title") }).Role(ui.RoleHeading).Level(1).Style(
			s.Grow(1), s.FontSize(sz.Display), s.FontWeight(s.Semibold), s.TextColor(ink),
		)
		closeButton := ui.ButtonBase().Key("whatsnew-close").Label(func() string { return i18n.T("whatsnew.close") }).
			OnClick(func() { dismissWhatsNew(app) })
		closeButton.Style(
			s.Width(24), s.Height(24), s.Radius(999), s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer),
			s.Hover(s.Background(s.Palette.SurfaceHover)),
		).Children(func() {
			icons.Icon("close").Style(s.Width(14), s.Height(14), s.TextColor(muted(app)))
		})
	})
	ui.Dynamic(func() {
		st := m.state.Get()
		if st.From != "" && st.To != "" {
			ui.Text(fill("whatsnew.upgraded", "from", st.From, "to", st.To)).Style(
				s.FontSize(sz.Body), s.LineHeight(theme.BodyLineHeight), s.TextColor(muted(app)), s.NoShrink(true),
			)
		}
		ui.ScrollView().Style(
			s.Width(s.Fill), s.MinHeight(0),
			s.MaxHeight(func() float32 { return size.Get().Height * 0.55 }),
		).Children(func() {
			switch {
			case !st.Loaded:
				ui.Text(func() string { return i18n.T("whatsnew.loading") }).Style(s.FontSize(sz.Body), s.TextColor(muted(app)))
			case st.Note == nil:
				ui.Text(func() string { return i18n.T("whatsnew.unavailable") }).Style(
					s.FontSize(sz.Body), s.LineHeight(theme.BodyLineHeight), s.TextColor(muted(app)),
				)
			default:
				releaseNotesView(app, sz, st.Note.Body)
			}
		})
	})
	ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.Wrap(true), s.NoShrink(true)).Children(func() {
		ui.Text(func() string { return i18n.T("whatsnew.keys") }).Style(
			s.Grow(1), s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.TextColor(muted(app)),
		)
		whatsNewButton(app, sz, "whatsnew-release", "whatsnew.openRelease", false, func() {
			st := m.state.Peek()
			url := releaseBase + st.To
			if st.Note != nil && st.Note.URL != "" {
				url = st.Note.URL
			}
			_ = mygo.Shell.OpenExternal(url)
		})
		whatsNewButton(app, sz, "whatsnew-continue", "whatsnew.continue", true, func() {
			dismissWhatsNew(app)
		}).Focus()
	})
}

func whatsNewButton(app *state.App, sz theme.TypeScale, key, label string, primary bool, onClick func()) ui.Element {
	btn := ui.Button(func() string { return i18n.T(label) }).Key(key).OnClick(onClick)
	btn.Style(
		s.MinHeight(32), s.Padding(0, 16), s.Radius(8), s.Cursor(s.CursorPointer),
		s.FontSize(sz.Meta), s.FontWeight(s.Medium),
	)
	if primary {
		btn.Style(
			s.BorderWidth(0), s.Background(s.Palette.Accent), s.TextColor(s.Palette.AccentText),
			s.Hover(s.Background(s.Palette.AccentHover)),
		)
	} else {
		btn.Style(
			s.BorderWidth(0.5), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			s.Background(func() s.Color { return app.Palette.Get().Inset }),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			s.Hover(s.Background(s.Palette.SurfaceHover), s.BorderColor(s.Palette.Border)),
		)
	}
	return btn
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

func fetchReleaseNote(app *state.App, version string, done func(*note)) {
	locale := i18n.LocalePeek()
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply struct {
			Notes *note `json:"notes"`
		}
		if app.Client.Request(ctx, "release.notes", map[string]any{
			"version": notesVersion(version), "locale": locale,
		}, &reply) != nil {
			reply.Notes = nil
		}
		app.Post(func() { done(reply.Notes) })
	}()
}

func showWhatsNew(app *state.App, st whatsNewState) {
	m := whatsNewFor(app)
	if page := app.Page.Peek(); page != whatsNewPageID {
		m.prevPage = page
	}
	st.Active = true
	m.state.Set(st)
	m.open.Set(true)
	app.Page.Set(whatsNewPageID)
}

func openWhatsNew(app *state.App) {
	m := whatsNewFor(app)
	version := ""
	if hello := app.Conn.Peek().Hello; hello != nil {
		version = strings.TrimSpace(hello.RoveVersion)
	}
	if version == "" {
		version = modelFor(app).Reply.Peek().Current
	}
	from := readWhatsNewSeen()
	if version != "" && from == "" {
		writeWhatsNewSeen(version)
	}
	if from == version {
		from = ""
	}
	showWhatsNew(app, whatsNewState{From: from, To: version})
	fetchReleaseNote(app, version, func(n *note) {
		cur := m.state.Peek()
		if !cur.Active || cur.To != version {
			return
		}
		cur.Note, cur.Loaded = n, true
		m.state.Set(cur)
	})
}

func dismissWhatsNew(app *state.App) {
	m := whatsNewFor(app)
	if !m.state.Peek().Active {
		return
	}
	m.state.Set(whatsNewState{})
	m.open.Set(false)
	if app.Page.Peek() == whatsNewPageID {
		app.Page.Set(m.prevPage)
	}
	m.prevPage = ""
}

func WatchWhatsNew(app *state.App) {
	app.Client.OnOpen(func() {
		app.Post(func() {
			hello := app.Conn.Peek().Hello
			if hello == nil {
				return
			}
			version := strings.TrimSpace(hello.RoveVersion)
			m := whatsNewFor(app)
			if m.loadedOn == "" {
				m.loadedOn = version
			}
			if version == "" || version != m.loadedOn {
				return
			}
			seen := readWhatsNewSeen()
			writeWhatsNewSeen(version)
			if seen == "" || !newerVersion(version, seen) {
				return
			}
			fetchReleaseNote(app, version, func(n *note) {
				showWhatsNew(app, whatsNewState{From: seen, To: version, Note: n, Loaded: true})
			})
		})
	})
}
