package spaces

import (
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/editorui"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

const copiedFor = 1500 * time.Millisecond

var shareRoles = []string{"view", "operate"}

type shareRow struct {
	url    string
	busy   bool
	copied bool
}

type shareState struct {
	m       *Model
	space   string
	live    *liveSpace
	unwatch func()
	links   []SpaceLink
	read    bool
	unread  string
	err     string
	rows    map[string]*shareRow
	rev     *ui.Signal[int]
}

func (st *shareState) bump() { st.rev.Update(func(v int) int { return v + 1 }) }

func (st *shareState) release() {
	if st.live == nil {
		return
	}
	st.unwatch()
	st.m.release(st.live)
	st.live = nil
}

func (m *Model) openShare(space string) {
	if m.share != nil {
		m.share.release()
	}
	st := &shareState{m: m, space: space, rows: map[string]*shareRow{}, rev: ui.NewSignal(0)}
	for _, role := range shareRoles {
		st.rows[role] = &shareRow{}
	}
	st.live = m.hold(space)
	st.unwatch = st.live.watch(st.bump)
	m.share = st
	st.load()
	m.shareOpen.Set(true)
}

func (st *shareState) load() {
	st.unread = ""
	st.bump()
	app, space := st.m.app, st.space
	go func() {
		var reply struct {
			Links []SpaceLink `json:"links"`
		}
		err := callSpace(app, "space.links.list", map[string]any{"space": space}, &reply)
		app.Post(func() {
			if err != nil {
				st.unread = errText(err)
			} else {
				st.links, st.read = reply.Links, true
			}
			st.bump()
		})
	}()
}

func (st *shareState) link(role string) *SpaceLink {
	for i := range st.links {
		if st.links[i].Role == role {
			return &st.links[i]
		}
	}
	return nil
}

func (st *shareState) put(role string, link *SpaceLink) {
	var next []SpaceLink
	for _, one := range st.links {
		if one.Role != role {
			next = append(next, one)
		}
	}
	if link != nil {
		next = append(next, *link)
	}
	st.links = next
}

// change runs one link request for role; done applies its reply.
func (st *shareState) change(role, op string, out any, done func()) {
	row := st.rows[role]
	if row.busy {
		return
	}
	row.busy, st.err = true, ""
	st.bump()
	app, space := st.m.app, st.space
	go func() {
		err := callSpace(app, op, map[string]any{"space": space, "role": role}, out)
		app.Post(func() {
			row.busy = false
			if err != nil {
				st.err = fill(trPeek("spaces.share.failed"), "error", errText(err))
			} else {
				done()
			}
			st.bump()
		})
	}()
}

func (st *shareState) make(role string) {
	var reply struct {
		Link SpaceLink `json:"link"`
		URL  string    `json:"url"`
	}
	st.change(role, "space.share", &reply, func() {
		st.rows[role].url = reply.URL
		st.put(role, &reply.Link)
	})
}

func (st *shareState) stop(role string, toast func(string)) {
	st.change(role, "space.unshare", nil, func() {
		st.put(role, nil)
		toast(trPeek("guest.stopped"))
	})
}

func dayClock(ms int64) string {
	at := time.UnixMilli(ms)
	if i18n.LocalePeek() == "en" {
		return at.Format("Jan 2, 15:04")
	}
	return at.Format("1月2日 15:04")
}

func shareDialog(app *state.App, m *Model, ctx *ui.Context) {
	sz := editorui.TypeScale(app)
	muted := s.TextColor(func() s.Color { return app.Palette.Get().Muted })
	ink := s.TextColor(func() s.Color { return app.Palette.Get().Ink })
	ui.Dialog(m.shareOpen, func(panel ui.Element) {
		st := m.share
		if st == nil {
			return
		}
		ui.OnCleanup(st.release)
		panel.Style(s.Width(560), s.MaxWidth(s.Percent(92)), s.MaxHeight(s.Percent(86)), s.Padding(16), s.Gap(10))
		ui.Text(func() string { return tr("spaces.share.title") }).Style(s.FontSize(sz.Title), s.FontWeight(s.Bold), ink)
		ui.Text(func() string { return tr("spaces.share.lead") }).Style(s.FontSize(sz.Body), s.Wrap(true), muted)
		ui.Text(func() string {
			st.rev.Get()
			if st.live == nil || len(st.live.sessions) == 0 {
				return tr("spaces.share.anySession")
			}
			titles := make([]string, 0, len(st.live.sessions))
			for _, one := range st.live.sessions {
				titles = append(titles, headID(one).Title)
			}
			return fill(tr("spaces.share.sessions"), "titles", strings.Join(titles, tr("spaces.share.comma")))
		}).Style(s.FontSize(sz.Meta), s.Wrap(true), muted)
		ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(420)).Children(func() {
			ui.Column().Style(s.Width(s.Fill), s.Gap(10)).Children(func() {
				ui.Dynamic(func() {
					st.rev.Get()
					switch {
					case !st.read && st.unread != "":
						editorui.ErrorRow(app, func() string { return fill(tr("spaces.loadFailed"), "error", st.unread) },
							st.load, "space-share-retry", 0, 0, 0, 0)
					case !st.read:
						editorui.PendingRows(app, 4, 4, 0, 4, 0)
					default:
						for _, role := range shareRoles {
							shareRowView(app, ctx, st, role)
						}
					}
				})
			})
		})
		ui.Show(func() bool { st.rev.Get(); return st.err != "" }, func() {
			ui.Text(func() string { st.rev.Get(); return st.err }).Style(
				s.FontSize(sz.Meta), s.Wrap(true),
				s.TextColor(func() s.Color { return editorui.ErrorInk(app) }))
		})
	})
}

func shareRowView(app *state.App, ctx *ui.Context, st *shareState, role string) {
	sz := editorui.TypeScale(app)
	muted := s.TextColor(func() s.Color { return app.Palette.Get().Muted })
	ink := s.TextColor(func() s.Color { return app.Palette.Get().Ink })
	row, link := st.rows[role], st.link(role)
	fresh := link != nil && row.url != ""
	ui.Column().Style(
		s.Width(s.Fill), s.Padding(12, 0, 0, 0), s.Gap(8),
		s.BorderWidth(1, 0, 0, 0), s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
	).Children(func() {
		ui.Text(func() string { return tr("spaces.share." + role) }).Style(s.FontSize(sz.Body), s.FontWeight(s.Medium), ink)
		ui.Text(func() string {
			switch {
			case link == nil:
				return tr("spaces.share." + role + "Hint")
			case link.OpenedAt == nil:
				return tr("spaces.share.unopened")
			}
			return fill(tr("spaces.share.opened"), "time", dayClock(*link.OpenedAt))
		}).Style(s.FontSize(sz.Meta), s.Wrap(true), muted)
		if fresh {
			ui.Text(row.url).Selectable().Style(
				s.Width(s.Fill), s.FontSize(sz.Meta), s.Height(28), s.Padding(4, 8), s.Radius(8),
				s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
				s.SingleLine(true), ink)
		} else if link != nil {
			ui.Text(func() string { return tr("guest.remakeHint") }).Style(s.FontSize(sz.Meta), muted)
		}
		ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center), s.Justify(s.End)).Children(func() {
			if link != nil {
				ui.Button(func() string { return tr("guest.stop") }).Key("space-share-stop:" + role).
					Disabled(row.busy).
					OnClick(func() { st.stop(role, ctx.Toast) }).
					Style(editorui.LinkButtonStyle(app, sz)...)
			}
			if fresh {
				label := func() string {
					st.rev.Get()
					if row.copied {
						return tr("spaces.copyDone")
					}
					return tr("guest.copy")
				}
				ui.Button(label).Key("space-share-copy:" + role).OnClick(func() {
					ctx.Clipboard().SetText(row.url)
					row.copied = true
					st.bump()
					time.AfterFunc(copiedFor, func() {
						app.Post(func() {
							row.copied = false
							st.bump()
						})
					})
				}).Style(editorui.PrimaryButtonStyle(app, 26)...)
				return
			}
			label := "guest.make"
			if link != nil {
				label = "guest.remake"
			}
			ui.Button(func() string { return tr(label) }).Key("space-share-make:" + role).
				Disabled(row.busy).
				OnClick(func() { st.make(role) }).
				Style(editorui.ButtonStyle(app, 26)...)
		})
	})
}
