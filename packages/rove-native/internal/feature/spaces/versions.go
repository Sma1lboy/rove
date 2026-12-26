package spaces

import (
	"fmt"
	"strconv"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/editorui"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

type goBack struct {
	version int
	newest  bool
	rev     bool
	back    *ui.Signal[int] // index into ways
	busy    bool
	err     string
}

func (g *goBack) ways() []string {
	var ways []string
	if !g.newest {
		ways = append(ways, "page")
	}
	if g.rev {
		ways = append(ways, "both")
	}
	return ways
}

func (g *goBack) way() string {
	ways := g.ways()
	i := g.back.Get()
	if i < 0 || i >= len(ways) {
		return "page"
	}
	return ways[i]
}

type versionsState struct {
	m      *Model
	space  string
	list   []SpaceVersion
	read   bool
	failed string
	cue    string
	seq    int
	picked *goBack

	asking bool
	busy   bool
	noCopy bool
	err    string

	rev *ui.Signal[int]
}

func (st *versionsState) bump() { st.rev.Update(func(v int) int { return v + 1 }) }

func (m *Model) openVersions(space string) {
	st := &versionsState{m: m, space: space, rev: ui.NewSignal(0)}
	m.versions = st
	st.follow()
	m.versionsOpen.Set(true)
}

// follow reads the list again when the space's versions or sharing moved.
func (st *versionsState) follow() {
	info, ok := st.m.spaceInfo(st.space)
	cue := fmt.Sprintf("%t %d %d %t", ok, info.Version, info.Good, info.Shared)
	if cue == st.cue {
		return
	}
	st.cue = cue
	st.load()
	st.bump()
}

func (st *versionsState) load() {
	st.seq++
	seq, app, space := st.seq, st.m.app, st.space
	st.failed = ""
	st.bump()
	go func() {
		var reply struct {
			Versions []SpaceVersion `json:"versions"`
		}
		err := callSpace(app, "space.versions", map[string]any{"space": space}, &reply)
		app.Post(func() {
			if seq != st.seq {
				return
			}
			if err != nil {
				st.failed = errText(err)
			} else {
				st.list, st.read = reply.Versions, true
			}
			st.bump()
		})
	}()
}

func versionsError(err error) string {
	switch errCode(err) {
	case "SPACE_LINK_OPEN":
		return trPeek("spaces.versions.linkOpen")
	case "SPACE_NO_VERSION":
		return trPeek("spaces.versions.lost")
	}
	return errText(err)
}

func (st *versionsState) restore(g *goBack, toast func(string)) {
	if g.busy {
		return
	}
	way := "page"
	if ways := g.ways(); g.back.Peek() >= 0 && g.back.Peek() < len(ways) {
		way = ways[g.back.Peek()]
	}
	g.busy, g.err = true, ""
	st.bump()
	app := st.m.app
	args := map[string]any{"space": st.space, "version": g.version, "data": way == "both" && g.rev}
	go func() {
		err := callSpace(app, "space.restore", args, nil)
		app.Post(func() {
			g.busy = false
			if err != nil {
				g.err = versionsError(err)
			} else {
				key := "spaces.versions.went"
				if g.newest {
					key = "spaces.versions.wentData"
				}
				toast(fill(trPeek(key), "n", strconv.Itoa(g.version)))
				if st.picked == g {
					st.picked = nil
				}
				st.load()
			}
			st.bump()
		})
	}()
}

func (st *versionsState) clear(toast func(string)) {
	if st.busy {
		return
	}
	to := "before"
	if st.noCopy {
		to = "empty"
	}
	st.busy, st.err = true, ""
	st.bump()
	app, space := st.m.app, st.space
	go func() {
		err := callSpace(app, "space.clearShared", map[string]any{"space": space, "to": to}, nil)
		app.Post(func() {
			st.busy, st.asking = false, false
			switch {
			case err == nil:
				toast(trPeek("spaces.versions.cleared"))
			case errCode(err) == "SPACE_NO_COPY":
				st.noCopy = true
			default:
				st.err = versionsError(err)
			}
			st.bump()
		})
	}()
}

func versionsDialog(app *state.App, m *Model, ctx *ui.Context) {
	sz := editorui.TypeScale(app)
	ui.Dialog(m.versionsOpen, func(panel ui.Element) {
		st := m.versions
		if st == nil {
			return
		}
		panel.Style(s.Width(520), s.MaxWidth(s.Percent(92)), s.MaxHeight(s.Percent(86)), s.Padding(16), s.Gap(10))
		ui.Text(func() string { return tr("spaces.versions.name") }).Style(
			s.FontSize(sz.Title), s.FontWeight(s.Bold),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
		ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(440)).Children(func() {
			ui.Column().Style(s.Width(s.Fill), s.Gap(4)).Children(func() {
				ui.Dynamic(func() {
					st.rev.Get()
					m.rev.Get()
					info, ok := m.spaceInfo(st.space)
					if !ok {
						editorui.PlaceholderLine(app, func() string { return tr("spaces.gone") })
						return
					}
					versionList(app, ctx, st, info)
					if info.Shared {
						sharedData(app, ctx, st)
					}
				})
			})
		})
	})
}

func versionList(app *state.App, ctx *ui.Context, st *versionsState, info SpaceInfo) {
	sz := editorui.TypeScale(app)
	ink := s.TextColor(func() s.Color { return app.Palette.Get().Ink })
	subtle := s.TextColor(func() s.Color { return app.Palette.Get().Subtle })
	switch {
	case st.failed != "":
		editorui.ErrorRow(app, func() string { return fill(tr("spaces.loadFailed"), "error", st.failed) },
			st.load, "space-versions-retry", 0, 0, 0, 0)
		return
	case !st.read:
		editorui.PendingRows(app, 4, 4, 0, 4, 0)
		return
	case len(st.list) == 0:
		editorui.PlaceholderLine(app, func() string { return tr("spaces.versions.none") })
		return
	}
	for _, v := range st.list {
		n := strconv.Itoa(v.Version)
		newest := v.Version == info.Version
		open := st.picked != nil && st.picked.version == v.Version
		if open && st.picked.newest != newest && !st.picked.busy {
			st.picked = &goBack{version: v.Version, newest: newest, rev: v.Rev != nil, back: ui.NewSignal(0)}
		}
		ui.Row().Style(s.Width(s.Fill), s.MinHeight(48), s.Gap(12), s.Align(s.Center)).Children(func() {
			ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
				ui.Row().Style(s.Gap(8), s.Align(s.Center), s.Wrap(true)).Children(func() {
					ui.Text(func() string { return fill(tr("spaces.versions.one"), "n", n) }).Style(s.FontSize(sz.Body), ink)
					if v.Version == info.Good {
						ui.Text(func() string { return tr("spaces.versions.current") }).Style(
							s.FontSize(sz.Meta), s.TextColor(func() s.Color { return app.Palette.Get().Accent }))
					}
					if !v.Good {
						ui.Text(func() string { return tr("spaces.versions.notGoodYet") }).Style(s.FontSize(sz.Meta), subtle)
					}
				})
				ui.Text(func() string {
					line := i18n.Ago(v.At)
					if v.Rev == nil {
						line += " · " + tr("spaces.versions.pageOnly")
					}
					return line
				}).Tooltip(func() string { return time.UnixMilli(v.At).Format("2006-01-02 15:04:05") }).
					Style(s.FontSize(sz.Meta), subtle)
			})
			if !newest || v.Rev != nil {
				label := "spaces.versions.back"
				if newest {
					label = "spaces.versions.data"
				}
				ui.Button(func() string { return tr(label) }).Key("space-version-back-" + n).OnClick(func() {
					if open {
						st.picked = nil
					} else {
						st.picked = &goBack{version: v.Version, newest: newest, rev: v.Rev != nil, back: ui.NewSignal(0)}
					}
					st.bump()
				}).Style(editorui.LinkButtonStyle(app, sz)...)
			}
		})
		if open {
			goBackView(app, ctx, st, st.picked)
		}
	}
}

func goBackView(app *state.App, ctx *ui.Context, st *versionsState, g *goBack) {
	sz := editorui.TypeScale(app)
	muted := s.TextColor(func() s.Color { return app.Palette.Get().Muted })
	ui.Column().Style(
		s.Width(s.Fill), s.Padding(12, 16), s.Gap(8), s.Radius(12),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	).Children(func() {
		if len(g.ways()) > 1 {
			ui.Segmented(g.back, trPeek("spaces.versions.page"), trPeek("spaces.versions.both")).
				Disabled(g.busy).Label(func() string { return tr("spaces.versions.what") })
		}
		ui.Text(func() string {
			switch {
			case g.way() == "both":
				return tr("spaces.versions.bothNote")
			case len(g.ways()) > 1:
				return tr("spaces.versions.pageNote")
			}
			return tr("spaces.versions.goneNote")
		}).Style(s.FontSize(sz.Meta), s.Wrap(true), muted)
		if g.err != "" {
			ui.Text(g.err).Style(s.FontSize(sz.Meta), s.Wrap(true),
				s.TextColor(func() s.Color { return editorui.ErrorInk(app) }))
		}
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Justify(s.End), s.Wrap(true)).Children(func() {
			ui.Button(func() string { return tr("spaces.cancel") }).Key("space-version-cancel").Disabled(g.busy).
				OnClick(func() {
					st.picked = nil
					st.bump()
				}).Style(editorui.ButtonStyle(app, 26)...)
			key := "spaces.versions.backTo"
			if g.newest {
				key = "spaces.versions.dataTo"
			}
			ui.Button(func() string { return fill(tr(key), "n", strconv.Itoa(g.version)) }).
				Key("space-version-go").Disabled(g.busy).
				OnClick(func() { st.restore(g, ctx.Toast) }).Style(editorui.PrimaryButtonStyle(app, 26)...)
		})
	})
}

func sharedData(app *state.App, ctx *ui.Context, st *versionsState) {
	sz := editorui.TypeScale(app)
	muted := s.TextColor(func() s.Color { return app.Palette.Get().Muted })
	note, action, body := "spaces.versions.shared", "spaces.versions.clear", "spaces.versions.clearBody"
	if st.noCopy {
		note, action, body = "spaces.versions.noCopy", "spaces.versions.empty", "spaces.versions.emptyBody"
	}
	ui.Column().Style(
		s.Width(s.Fill), s.Padding(12, 0, 0, 0), s.Gap(8), s.Align(s.Start),
		s.BorderWidth(1, 0, 0, 0), s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
	).Children(func() {
		ui.Text(func() string { return tr(note) }).Style(s.FontSize(sz.Meta), s.Wrap(true), muted)
		ui.Button(func() string { return tr(action) }).Key("space-clear-shared").Disabled(st.busy).OnClick(func() {
			st.err, st.asking = "", !st.asking
			st.bump()
		}).Style(editorui.LinkButtonStyle(app, sz)...).Style(s.TextColor(func() s.Color { return editorui.ErrorInk(app) }))
		if st.err != "" {
			ui.Text(st.err).Style(s.FontSize(sz.Meta), s.Wrap(true),
				s.TextColor(func() s.Color { return editorui.ErrorInk(app) }))
		}
		if !st.asking {
			return
		}
		ui.Column().Style(
			s.Width(s.Fill), s.Padding(12), s.Gap(12), s.Radius(12),
			s.Background(func() s.Color { return app.Palette.Get().Inset }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		).Children(func() {
			ui.Text(func() string { return tr(body) }).Style(s.FontSize(sz.Meta), s.Wrap(true), muted)
			ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Justify(s.End)).Children(func() {
				ui.Button(func() string { return tr("spaces.cancel") }).Key("space-clear-cancel").Disabled(st.busy).
					OnClick(func() {
						st.asking = false
						st.bump()
					}).Style(editorui.ButtonStyle(app, 30)...)
				ui.Button(func() string { return tr(action) }).Key("space-clear-confirm").Disabled(st.busy).
					OnClick(func() { st.clear(ctx.Toast) }).
					Style(editorui.ButtonStyle(app, 30)...).Style(s.TextColor(func() s.Color { return editorui.ErrorInk(app) }))
			})
		})
	})
}
