package bots

import (
	"slices"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

const (
	botsideSearchRounds = 5
	botsideSearchEnough = 20
)

type botsideSearchState struct {
	q         *ui.Signal[string]
	rev       *ui.Signal[int]
	asked     string
	hits      []GroupHit
	reachedAt float64
	next      int
	unread    int
	phase     string
	picked    string
	run       int
}

func botsideSearchFor(m *Model, id string) *botsideSearchState {
	st := botside(m)
	f := st.searches[id]
	if f == nil {
		f = &botsideSearchState{q: ui.NewSignal(""), rev: ui.NewSignal(0), phase: "idle"}
		st.searches[id] = f
	}
	return f
}

func (f *botsideSearchState) bump() { f.rev.Update(func(v int) int { return v + 1 }) }

func botsideWorth(q string) bool {
	q = strings.TrimSpace(q)
	return len(q) >= 2 || strings.ContainsFunc(q, func(r rune) bool { return r > 0x7f })
}

func botsideType(app *state.App, m *Model, id string) {
	f := botsideSearchFor(m, id)
	q := f.q.Peek()
	if q == f.asked {
		return
	}
	f.asked = q
	f.run++
	f.hits, f.next, f.unread, f.reachedAt, f.picked = nil, 0, 0, 0, ""
	f.phase = "idle"
	if botsideWorth(q) {
		f.phase = "busy"
		mine := f.run
		time.AfterFunc(250*time.Millisecond, func() {
			app.Post(func() {
				if f.run == mine {
					botsideScan(app, m, id, false)
				}
			})
		})
	}
	f.bump()
}

func botsideScan(app *state.App, m *Model, id string, more bool) {
	f := botsideSearchFor(m, id)
	f.run++
	mine := f.run
	q := strings.TrimSpace(f.q.Peek())
	if !more {
		f.hits, f.next, f.unread, f.reachedAt = nil, 0, 0, 0
	}
	f.phase = "busy"
	f.bump()
	had := len(f.hits)
	var round func(n int)
	round = func(n int) {
		args := map[string]any{"id": id, "q": q}
		if f.next > 0 {
			args["before"] = f.next
		}
		kit.Go(app, botsideTimeout, "bots.groupSearch", args, func(got GroupFound, err error) {
			if f.run != mine {
				return
			}
			if err != nil {
				f.phase = "failed"
				if kit.ErrorCode(err) == "NOT_FOUND" {
					f.phase = "gone"
					m.refreshGroups()
				}
				f.bump()
				return
			}
			f.hits = append(slices.Clip(f.hits), got.Hits...)
			f.reachedAt, f.next = got.ReachedAt, got.Next
			f.unread += got.Unread
			if n+1 < botsideSearchRounds && got.Next > 0 && len(f.hits)-had < botsideSearchEnough {
				f.bump()
				round(n + 1)
				return
			}
			f.phase = "done"
			f.bump()
		})
	}
	round(0)
}

func botsideReveal(app *state.App, m *Model, id, ref, thread string) {
	if thread != "" {
		openGroupThread(m, thread, ref)
		return
	}
	if st := botside(m); st.jump != nil && st.jumpID == id && m.GroupID.Peek() == id {
		st.jump(ref)
		return
	}
	m.chatPeekOpen(id, ref, func(found chatFound, thread string) {
		switch found {
		case chatMissing:
			botsideToast(m, "", btPeek("botside.quoteMissing"))
		case chatFailedPeek:
			botsideToast(m, "error", btPeek("botside.jumpFailed"))
		case chatInThread:
			openGroupThread(m, thread, ref)
		default:
			c := chatOf(m)
			c.flash = ref
			c.bump()
		}
	})
}

func botsideMarked(text, query string) []struct {
	text string
	hit  bool
} {
	type part = struct {
		text string
		hit  bool
	}
	low := strings.ToLower(text)
	if len(low) != len(text) {
		return []part{{text, false}}
	}
	terms := strings.Fields(strings.ToLower(query))
	terms = terms[:min(len(terms), 6)]
	slices.SortFunc(terms, func(a, b string) int { return len(b) - len(a) })
	var out []part
	from := 0
	for at := 0; at < len(text); {
		i := slices.IndexFunc(terms, func(t string) bool { return strings.HasPrefix(low[at:], t) })
		if i < 0 {
			at++
			continue
		}
		if at > from {
			out = append(out, part{text[from:at], false})
		}
		end := at + len(terms[i])
		out = append(out, part{text[at:end], true})
		at, from = end, end
	}
	if from < len(text) {
		out = append(out, part{text[from:], false})
	}
	return out
}

func botsideSearchPane(app *state.App, m *Model, id string) {
	sz := kit.Type(app)
	f := botsideSearchFor(m, id)
	group, _ := botsideFindGroup(m, id)
	note := func(text string) {
		botsideText(app, kit.Fixed(text), sz.Meta, botsideMuted, s.Wrap(true), s.Padding(4, 8))
	}
	ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Gap(8), s.Padding(12, 16, 0, 16)).Children(func() {
		ui.TextInput(f.q).Search().Placeholder(btf("botside.searchField")).
			OnSubmit(func() {
				if botsideWorth(f.q.Peek()) {
					f.asked = f.q.Peek()
					botsideScan(app, m, id, false)
				}
			}).
			Key("botside-search").Label(btf("botside.searchField")).AutoFocus().
			OnChange(func() { botsideType(app, m, id) }).
			Style(inputStyle(app), s.Width(s.Fill), s.FontSize(sz.Body))
		ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
			ui.Column().Style(s.Width(s.Fill)).Children(func() {
				ui.Dynamic(func() {
					_ = f.rev.Get()
					switch {
					case f.phase == "idle":
						note(bt("botside.searchScope", "name", group.Name))
					case f.phase == "gone":
						note(bt("botside.groupGone"))
					case f.phase == "done" && len(f.hits) == 0 && f.next == 0 && f.unread == 0:
						note(bt("botside.searchNone", "q", strings.TrimSpace(f.asked), "name", group.Name))
					}
					for _, hit := range f.hits {
						botsideHit(app, m, id, f, hit)
					}
					if f.phase == "busy" && len(f.hits) == 0 {
						ui.Row().Style(s.Width(s.Fill), s.Justify(s.Center), s.Padding(16)).Children(func() { ui.Spinner() })
					}
				})
			})
		})
		ui.Column().Style(s.Width(s.Fill), s.NoShrink(true), s.Padding(0, 0, 12, 0), s.Gap(4)).Children(func() {
			ui.Dynamic(func() {
				_ = f.rev.Get()
				if f.phase == "idle" || f.phase == "gone" {
					return
				}
				if len(f.hits) > 0 || f.next > 0 || f.phase == "failed" {
					switch {
					case f.next > 0 || f.phase == "failed":
						if f.reachedAt > 0 {
							note(bt("botside.searchPart", "count", itoa(len(f.hits)), "date", botsideDay(f.reachedAt)))
						}
					case f.phase == "done" && f.unread == 0:
						key := "botside.searchAll"
						if len(f.hits) == 1 {
							key = "botside.searchAllOne"
						}
						note(bt(key, "count", itoa(len(f.hits))))
					}
				}
				warn := func(text string) {
					botsideText(app, kit.Fixed(text), sz.Meta, botsideError, s.Wrap(true), s.Padding(0, 8))
				}
				if f.unread > 0 {
					key := "botside.searchUnread"
					if f.unread == 1 {
						key = "botside.searchUnreadOne"
					}
					warn(bt(key, "count", itoa(f.unread)))
				}
				if f.phase == "failed" {
					warn(bt("botside.searchFailed"))
				}
				if len(f.hits) > 0 && (f.phase == "failed" || f.unread > 0) {
					note(bt("botside.searchKept"))
				}
				if f.phase == "failed" || f.phase == "done" && f.next > 0 {
					label := "botside.searchMore"
					if f.phase == "failed" {
						label = "botside.searchRetry"
					}
					ui.Row().Style(s.Padding(4, 8)).Children(func() {
						kit.Button(app, kit.ButtonProps{Key: "botside-search-more", Label: btf(label), OnClick: func() { botsideScan(app, m, id, true) }})
					})
				}
			})
		})
	})
}

func botsideHit(app *state.App, m *Model, id string, f *botsideSearchState, hit GroupHit) {
	sz := kit.Type(app)
	who := i18n.T("bots.you")
	if hit.Member != nil {
		who = hit.Member.Name
	}
	meta := ""
	if hit.Count > 1 {
		meta = "×" + itoa(hit.Count) + " · "
	}
	if hit.At > 0 {
		meta += botsideDay(hit.At) + " " + botsideStamp(hit.At)
	}
	picked := f.picked == hit.Ref
	hovered := ui.NewSignal(false)
	open := func() {
		f.picked = hit.Ref
		f.bump()
		botsideReveal(app, m, id, hit.Ref, hit.Thread)
	}
	ui.Column().Style(
		s.Width(s.Fill), s.Padding(8), s.Gap(2), s.Radius(8), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			if picked || hovered.Get() {
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
	).Key("botside-hit:" + hit.Ref).Role(ui.RoleButton).Label(who + ": " + hit.Text).Focusable().OnHover(hovered.Set).
		OnClick(open).OnKey(func(ev ui.KeyEvent) bool {
		if ev.Mods != 0 || ev.Key != ui.KeyEnter && ev.Key != ui.KeySpace {
			return false
		}
		open()
		return true
	}).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
			botsideText(app, kit.Fixed(who), sz.Body, botsideInk, s.FontWeight(s.Medium), s.SingleLine(true), s.MinWidth(0))
			if hit.Thread != "" {
				botsideText(app, btf("botside.searchThread"), sz.Meta, botsideMuted, s.NoShrink(true))
			}
			ui.Box().Style(s.Grow(1))
			botsideText(app, kit.Fixed(meta), sz.Meta, botsideMuted, s.NoShrink(true))
		})
		ui.RichText(func() {
			for _, p := range botsideMarked(hit.Text, f.asked) {
				run := ui.Text(p.text)
				if p.hit {
					run.Style(
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
						s.Background(func() s.Color { return app.Palette.Get().Accent.Alpha(0.25) }),
					)
				}
			}
		}).Style(s.Width(s.Fill), s.FontSize(sz.Meta), s.LineHeight(1.4), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
	})
}
