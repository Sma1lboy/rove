package bots

import (
	"slices"
	"strconv"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/markdown"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

const botsideThreadPage = 30

type botsideThreadState struct {
	rev     *ui.Signal[int]
	quote   GroupQuote
	latest  []GroupTurn
	earlier []GroupTurn
	full    bool
	gap     bool
	loaded  bool
	loading bool
	err     string
	sought  string
}

type botsideThreadReply struct {
	Quote GroupQuote  `json:"quote"`
	Turns []GroupTurn `json:"turns"`
}

func botsideThreadFor(m *Model, id, root string) *botsideThreadState {
	st := botside(m)
	key := id + "#" + root
	f := st.threads[key]
	if f == nil {
		f = &botsideThreadState{rev: ui.NewSignal(0)}
		st.threads[key] = f
	}
	return f
}

func (f *botsideThreadState) bump() { f.rev.Update(func(v int) int { return v + 1 }) }

func (f *botsideThreadState) turns() []GroupTurn {
	if f.gap {
		return f.earlier
	}
	out := slices.DeleteFunc(slices.Clone(f.earlier), func(t GroupTurn) bool {
		return slices.ContainsFunc(f.latest, func(l GroupTurn) bool { return l.Seq == t.Seq })
	})
	return append(out, f.latest...)
}

func (f *botsideThreadState) more() bool { return len(f.latest) >= botsideThreadPage && !f.full }

func botsideThreadLoad(app *state.App, m *Model, id, root string) {
	f := botsideThreadFor(m, id, root)
	kit.Go(app, botsideTimeout, "bots.groupThreadRead", map[string]any{"id": id, "root": root}, func(got botsideThreadReply, err error) {
		if err != nil {
			f.err = kit.ErrorText(err)
		} else {
			f.err = ""
			f.quote, f.latest, f.loaded = got.Quote, got.Turns, true
		}
		f.bump()
	})
}

func botsideThreadPageRead(app *state.App, m *Model, id, root string, arg string, seq int, done func([]GroupTurn, error)) {
	kit.Go(app, botsideTimeout, "bots.groupThreadRead", map[string]any{"id": id, "root": root, arg: seq}, func(got botsideThreadReply, err error) {
		done(got.Turns, err)
	})
}

func botsideThreadOlder(app *state.App, m *Model, id, root string) {
	f := botsideThreadFor(m, id, root)
	turns := f.turns()
	if !f.more() || f.loading || len(turns) == 0 {
		return
	}
	f.loading = true
	botsideThreadPageRead(app, m, id, root, "before", turns[0].Seq, func(got []GroupTurn, err error) {
		f.loading = false
		if err != nil {
			botsideToast(m, "error", btPeek("botside.jumpFailed"))
			return
		}
		f.earlier = append(got, f.earlier...)
		f.full = len(got) < botsideThreadPage
		f.bump()
	})
}

func botsideThreadLater(app *state.App, m *Model, id, root string) {
	f := botsideThreadFor(m, id, root)
	turns := f.turns()
	if f.loading || len(turns) == 0 {
		return
	}
	f.loading = true
	botsideThreadPageRead(app, m, id, root, "after", turns[len(turns)-1].Seq, func(got []GroupTurn, err error) {
		f.loading = false
		if err != nil {
			botsideToast(m, "error", btPeek("botside.jumpFailed"))
			return
		}
		joined := len(got) < botsideThreadPage || slices.ContainsFunc(got, func(t GroupTurn) bool {
			return slices.ContainsFunc(f.latest, func(l GroupTurn) bool { return l.Seq == t.Seq })
		})
		f.earlier = append(f.earlier, got...)
		f.gap = !joined
		f.bump()
	})
}

func botsideHasRef(turns []GroupTurn, ref string) bool {
	head, tail, _ := strings.Cut(ref, ".")
	seq, _ := strconv.Atoi(head)
	n, _ := strconv.Atoi(tail)
	for _, t := range turns {
		if t.Seq != seq {
			continue
		}
		if n == 0 {
			return true
		}
		for i, r := range t.Replies {
			if r.ID == n || r.ID == 0 && i+1 == n {
				return true
			}
		}
	}
	return false
}

func botsideThreadSeek(app *state.App, m *Model, id, root string, ref string) {
	f := botsideThreadFor(m, id, root)
	if ref == "" || !f.loaded || f.loading || botsideHasRef(f.turns(), ref) || f.sought == ref {
		return
	}
	f.sought = ref
	head, _, _ := strings.Cut(ref, ".")
	seq, _ := strconv.Atoi(head)
	fail := func() {
		app.Post(func() {
			botside(m).target.Set("")
			botsideToast(m, "error", btPeek("botside.quoteMissing"))
		})
	}
	turns := f.turns()
	if len(turns) == 0 || seq >= turns[0].Seq || !f.more() {
		fail()
		return
	}
	f.loading = true
	botsideThreadPageRead(app, m, id, root, "before", seq+botsideThreadPage/2, func(got []GroupTurn, err error) {
		f.loading = false
		if err != nil || !botsideHasRef(got, ref) {
			fail()
			return
		}
		f.earlier, f.gap, f.full = got, true, len(got) < botsideThreadPage
		f.bump()
	})
}

func botsideThreadPane(app *state.App, m *Model, id, root string) {
	sz := kit.Type(app)
	f := botsideThreadFor(m, id, root)
	f.sought = ""
	botsideThreadLoad(app, m, id, root)
	ui.Watch(func() string {
		th := m.Thread.Get()
		if th.Turn == nil || th.Turn.Thread != root {
			return botsideCue(m)
		}
		text := 0
		for _, r := range th.Turn.Replies {
			text += len(r.Partial) + len(r.Text)
		}
		return botsideCue(m) + ":" + itoa(text)
	}, func(_, prev string) {
		if prev != "" {
			botsideThreadLoad(app, m, id, root)
		}
	})
	md := func() *markdown.Options {
		p := app.Palettes.Get()
		th := theme.MarkdownTheme(p.Light, p.Dark)
		th.FontSize = sz.Body()
		return &markdown.Options{Theme: th, PreserveLineBreaks: true}
	}
	ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
		ui.Column().Style(s.Width(s.Fill)).Children(func() {
			ui.Dynamic(func() {
				_ = f.rev.Get()
				if !f.loaded {
					return
				}
				who := i18n.T("bots.you")
				if f.quote.Member != nil {
					who = f.quote.Member.Name
				}
				reveal := func() { botsideReveal(app, m, id, root, "") }
				ui.Column().Style(
					s.Width(s.Fill), s.Padding(8, 8, 0, 16), s.Cursor(s.CursorPointer),
				).Key("botside-thread-quote").Role(ui.RoleButton).Label(who + ": " + f.quote.Excerpt).Focusable().
					OnClick(reveal).OnKey(func(ev ui.KeyEvent) bool {
					if ev.Mods != 0 || ev.Key != ui.KeyEnter && ev.Key != ui.KeySpace {
						return false
					}
					reveal()
					return true
				}).Children(func() {
					ui.Column().Style(s.Width(s.Fill), s.Padding(0, 0, 0, 8), s.BorderWidth(0, 0, 0, 2),
						s.BorderColor(func() s.Color { return app.Palette.Get().Line })).Children(func() {
						botsideText(app, kit.Fixed(who), sz.Meta, botsideInk, s.FontWeight(s.Semibold))
						botsideText(app, kit.Fixed(f.quote.Excerpt), sz.Body, botsideMuted, s.Wrap(true))
					})
				})
			})
		})
		ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Margin(8, 0, 0, 0),
			s.BorderWidth(1, 0, 0, 0), s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint })).Children(func() {
			ui.Column().Style(s.Width(s.Fill), s.Padding(8, 16), s.Gap(12)).Children(func() {
				ui.Dynamic(func() {
					_ = f.rev.Get()
					target := botside(m).target.Get()
					_ = app.Palettes.Get()
					if !f.loaded {
						if f.err != "" {
							kit.Empty(app, kit.EmptyProps{Error: f.err, Retry: func() { botsideThreadLoad(app, m, id, root) }, Key: "botside-thread-retry"})
							return
						}
						ui.Row().Style(s.Width(s.Fill), s.Justify(s.Center), s.Padding(16)).Children(func() { ui.Spinner() })
						return
					}
					botsideThreadSeek(app, m, id, root, target)
					if f.more() {
						kit.Link(app, "botside-thread-older", btf("botside.older"), func() { botsideThreadOlder(app, m, id, root) })
					}
					opts := md()
					for _, turn := range f.turns() {
						botsideThreadTurn(app, m, turn, opts, target)
					}
					if f.gap {
						kit.Link(app, "botside-thread-later", btf("botside.peekNewer"), func() { botsideThreadLater(app, m, id, root) })
					}
				})
			})
		}).FollowEnd()
		botsideThreadComposer(app, m, id, root)
	})
}

func botsideThreadTurn(app *state.App, m *Model, turn GroupTurn, opts *markdown.Options, target string) {
	sz := kit.Type(app)
	message := func(ref, who string, color func(theme.Palette) s.Color, text string, files []GroupFile) {
		marked := ref == target
		box := ui.Column().Style(s.Width(s.Fill), s.Gap(2), s.Radius(8), s.Padding(2, 4),
			s.Background(func() s.Color {
				if marked {
					return app.Palette.Get().AccentSoft
				}
				return s.Transparent
			})).Key("botside-msg:" + ref)
		box.Children(func() {
			botsideText(app, kit.Fixed(who), sz.Meta, color, s.FontWeight(s.Semibold))
			if text != "" {
				markdown.View(text, opts)
			}
			for _, file := range files {
				botsideText(app, kit.Fixed(file.Name), sz.Meta, botsideSubtle, s.SingleLine(true))
			}
		})
		if marked {
			box.ScrollIntoView(ui.ScrollIntoViewOptions{Align: s.Center})
			time.AfterFunc(1600*time.Millisecond, func() {
				app.Post(func() {
					if botside(m).target.Peek() == ref {
						botside(m).target.Set("")
					}
				})
			})
		}
	}
	seq := itoa(turn.Seq)
	if turn.Text != "" || len(turn.Files) > 0 {
		who, color := i18n.T("bots.you"), botsideInk
		if turn.Author != nil {
			who = turn.Author.Name
		}
		message(seq, who, color, turn.Text, turn.Files)
	}
	for i, r := range turn.Replies {
		n := r.ID
		if n == 0 {
			n = i + 1
		}
		ref := botsideRef(turn.Seq, n)
		color := botsideAccent
		switch {
		case r.State == "done" && r.Text != "":
			message(ref, r.Member.Name, color, r.Text, nil)
		case r.State == "pending" && r.Partial != "":
			message(ref, r.Member.Name, color, r.Partial, nil)
		case r.State == "pending" && (r.Typing || r.Stage == "reply"):
			botsideText(app, kit.Fixed(bt("botside.actTyping", "name", r.Member.Name)), sz.Meta, botsideSubtle)
		case r.State == "failed" && r.Stage != "judge":
			botsideText(app, kit.Fixed(bt("botside.memberNoReply", "name", r.Member.Name)), sz.Meta, botsideError)
		}
	}
}

func botsideThreadComposer(app *state.App, m *Model, id, root string) {
	sz := kit.Type(app)
	draft := m.draft(groupDraftKey(id, root))
	key := "group-send:" + id
	blocked := func() bool {
		return m.Busy.Get()[key] || m.Thread.Get().Group.ID != id || strings.TrimSpace(draft.Get()) == ""
	}
	send := func() {
		th := m.Thread.Peek()
		if th.Group.ID != id || strings.TrimSpace(draft.Peek()) == "" {
			return
		}
		m.sendGroup(id, draft.Peek(), th.Group.Updated, "", root, nil)
	}
	ui.Column().Style(s.Width(s.Fill), s.NoShrink(true), s.Padding(4, 8, 8, 8), s.Gap(4)).Children(func() {
		ui.Dynamic(func() {
			if msg := m.GroupErr.Get(); msg != "" {
				botsideText(app, kit.Fixed(msg), sz.Meta, botsideError, s.Wrap(true))
			}
		})
		ui.TextArea(draft).Lines(1, 6).Placeholder(func() string { return i18n.T("bots.threadPrompt") }).
			OnTextKey(func(ev ui.TextKey) bool {
				if ev.Key != ui.KeyEnter || ev.Mods != 0 {
					return false
				}
				send()
				return true
			}).
			Style(areaStyle(app, 34, 140), s.Width(s.Fill), s.FontSize(sz.Body)).
			Key("botside-thread-field").Label(func() string { return i18n.T("bots.threadPrompt") })
		ui.Row().Style(s.Width(s.Fill), s.Justify(s.End)).Children(func() {
			kit.Button(app, kit.ButtonProps{Key: "botside-thread-send", Label: btf("botside.reply"), Tone: kit.Primary, Disabled: blocked, OnClick: send})
		})
	})
}
