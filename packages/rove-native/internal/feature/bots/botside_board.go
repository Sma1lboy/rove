package bots

import (
	"regexp"
	"slices"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

const botsideBoardMax = "100"

var botsideBoardKinds = []struct{ kind, label, icon string }{
	{"todo", "botside.boardTodo", "check"},
	{"decision", "botside.boardDecision", "bookmark"},
	{"point", "botside.boardPoint", "circle-dot"},
	{"link", "botside.boardLink", "external-link"},
}

var botsideLink = regexp.MustCompile(`^https://\S+$`)

type botsideBoardForm struct {
	adding *ui.Signal[bool]
	kind   *ui.Signal[string]
	text   *ui.Signal[string]
	url    *ui.Signal[string]
	busy   *ui.Signal[bool]
}

func botsideBoardFor(m *Model, id string) *botsideBoardForm {
	st := botside(m)
	f := st.boards[id]
	if f == nil {
		f = &botsideBoardForm{
			adding: ui.NewSignal(false),
			kind:   ui.NewSignal("point"),
			text:   ui.NewSignal(""),
			url:    ui.NewSignal(""),
			busy:   ui.NewSignal(false),
		}
		st.boards[id] = f
	}
	return f
}

func botsideBoardRun(app *state.App, m *Model, id, op string, args map[string]any) {
	args["id"] = id
	kit.Go(app, botsideTimeout, op, args, func(_ struct{}, err error) {
		if err != nil {
			botsideToast(m, "error", btPeek("botside.boardError"))
		}
		m.loadBoard(id)
	})
}

func botsideBoardAdd(app *state.App, m *Model, id string) {
	f := botsideBoardFor(m, id)
	text, url, kind := strings.TrimSpace(f.text.Peek()), strings.TrimSpace(f.url.Peek()), f.kind.Peek()
	if text == "" || f.busy.Peek() {
		return
	}
	if kind == "link" && !botsideLink.MatchString(url) {
		botsideToast(m, "error", btPeek("botside.boardBadLink"))
		return
	}
	args := map[string]any{"id": id, "kind": kind, "text": text}
	if kind == "link" {
		args["url"] = url
	}
	f.busy.Set(true)
	sent, sentURL := f.text.Peek(), f.url.Peek()
	kit.Go(app, botsideTimeout, "bots.boardAdd", args, func(reply struct {
		Same bool `json:"same"`
	}, err error) {
		f.busy.Set(false)
		switch {
		case err != nil && strings.Contains(err.Error()+kit.ErrorText(err), "Board full"):
			botsideToast(m, "error", btPeek("botside.boardFull", "max", botsideBoardMax))
		case err != nil:
			botsideToast(m, "error", btPeek("botside.boardError"))
		default:
			if reply.Same {
				botsideToast(m, "", btPeek("botside.boardSame"))
			}
			if f.text.Peek() == sent && f.url.Peek() == sentURL {
				f.text.Set("")
				f.url.Set("")
				f.adding.Set(false)
			}
		}
		m.loadBoard(id)
	})
}

func botsideBoard(app *state.App, m *Model, id string) ui.Element {
	sz := kit.Type(app)
	f := botsideBoardFor(m, id)
	return botsideSection(func() {
		botsideHead(app, btf("botside.sideBoard"), func() string {
			if n := len(m.Board.Get().Items); n > 0 {
				return itoa(n)
			}
			return ""
		}, func() {
			kit.IconButton(app, kit.IconButtonProps{Key: "botside-board-new", Label: btf("botside.boardNew"), Size: 22, IconSize: 14,
				IconName: func() string {
					if f.adding.Get() {
						return "close"
					}
					return "add"
				},
				OnClick: func() { f.adding.Set(!f.adding.Peek()) }})
		})
		ui.Show(f.adding.Get, func() { botsideBoardAddForm(app, m, id, f) })
		ui.Column().Style(s.Width(s.Fill)).Children(func() {
			ui.Dynamic(func() {
				board := m.Board.Get()
				_ = m.Payload.Get()
				marked := botside(m).target.Get()
				failed := m.BoardErr.Get()
				if failed != "" {
					ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
						botsideText(app, kit.Fixed(failed), sz.Meta, botsideError, s.Wrap(true), s.Grow(1), s.MinWidth(0))
						kit.Link(app, "botside-board-retry", btf("botside.searchRetry"), func() {
							m.BoardErr.Set("")
							m.loadBoard(id)
						})
					})
				}
				items := slices.Clone(board.Items)
				slices.Reverse(items)
				var open, done []BoardItem
				for _, k := range botsideBoardKinds {
					for _, item := range items {
						if item.Done == nil && item.Kind == k.kind {
							open = append(open, item)
						}
					}
				}
				for _, item := range items {
					if item.Done != nil {
						done = append(done, item)
					}
				}
				if len(items) == 0 && failed == "" {
					ui.Show(func() bool { return !f.adding.Get() }, func() {
						botsideText(app, btf("botside.boardEmpty"), sz.Meta, botsideMuted, s.Wrap(true))
					})
				}
				for _, item := range open {
					botsideBoardItem(app, m, id, item, board.Sent, marked)
				}
				if len(done) == 0 {
					return
				}
				st := botside(m)
				toggle := func() { st.doneOpen.Set(!st.doneOpen.Peek()) }
				ui.Row().Style(s.Gap(4), s.Align(s.Center), s.Padding(4, 0), s.Cursor(s.CursorPointer)).
					Key("botside-board-done").Role(ui.RoleButton).
					Label(bt("botside.boardFinished", "count", itoa(len(done)))).Focusable().OnClick(toggle).
					OnKey(func(ev ui.KeyEvent) bool {
						if ev.Mods != 0 || ev.Key != ui.KeyEnter && ev.Key != ui.KeySpace {
							return false
						}
						toggle()
						return true
					}).Children(func() {
					ui.Dynamic(func() {
						name := "chevron-right"
						if st.doneOpen.Get() {
							name = "chevron-down"
						}
						botsideIcon(app, name, 12, botsideSubtle)
					})
					botsideText(app, kit.Fixed(bt("botside.boardFinished", "count", itoa(len(done)))), sz.Meta, botsideSubtle)
				})
				ui.Show(st.doneOpen.Get, func() {
					ui.Column().Style(s.Width(s.Fill)).Children(func() {
						for _, item := range done {
							botsideBoardItem(app, m, id, item, board.Sent, marked)
						}
					})
				})
			})
		})
	})
}

func botsideBoardAddForm(app *state.App, m *Model, id string, f *botsideBoardForm) {
	sz := kit.Type(app)
	ui.Column().Style(s.Width(s.Fill), s.Gap(8), s.Padding(0, 0, 8, 0)).Children(func() {
		ui.Row().Children(func() {
			ui.Dynamic(func() {
				picks := make([]kit.Pick, len(botsideBoardKinds))
				for i, k := range botsideBoardKinds {
					picks[i] = kit.Pick{Value: k.kind, Label: btf(k.label)}
				}
				kit.Segmented(app, "botside-board-kind", f.kind.Get(), picks, f.kind.Set)
			})
		})
		ui.TextInput(f.text).MaxLength(280).Placeholder(btf("botside.boardText")).
			OnSubmit(func() { botsideBoardAdd(app, m, id) }).
			Key("botside-board-text").Label(btf("botside.boardText")).AutoFocus().
			Style(inputStyle(app), s.Width(s.Fill), s.FontSize(sz.Body))
		ui.Show(func() bool { return f.kind.Get() == "link" }, func() {
			ui.TextInput(f.url).MaxLength(500).Placeholder(func() string { return i18n.T("bots.boardUrl") }).
				OnSubmit(func() { botsideBoardAdd(app, m, id) }).
				Key("botside-board-url").Label(btf("botside.boardLink")).
				Style(inputStyle(app), s.Width(s.Fill), s.FontSize(sz.Body))
		})
		ui.Row().Style(s.Gap(8)).Children(func() {
			kit.Button(app, kit.ButtonProps{Key: "botside-board-add", Label: btf("bots.boardAdd"), Tone: kit.Primary,
				Disabled: func() bool { return f.busy.Get() || strings.TrimSpace(f.text.Get()) == "" },
				OnClick:  func() { botsideBoardAdd(app, m, id) }})
			kit.Button(app, kit.ButtonProps{Key: "botside-board-cancel", Label: btf("botside.boardCancel"),
				OnClick: func() { f.adding.Set(false) }})
		})
	})
}

func botsideBoardItem(app *state.App, m *Model, id string, item BoardItem, sent []HandoffRow, marked string) {
	sz := kit.Type(app)
	done := item.Done != nil
	by := i18n.T("bots.you")
	if item.By.Kind == "bot" && item.By.Member != nil {
		by = item.By.Member.Name
	}
	kind := botsideBoardKinds[2]
	for _, k := range botsideBoardKinds {
		if k.kind == item.Kind {
			kind = k
		}
	}
	hovered := ui.NewSignal(false)
	focused := ui.NewSignal(0)
	focus := func(on bool) {
		if on {
			focused.Set(focused.Peek() + 1)
		} else {
			focused.Set(max(0, focused.Peek()-1))
		}
	}
	ui.Row().Style(
		s.Width(s.Fill), s.MinWidth(0), s.Gap(8), s.Padding(8), s.Radius(8), s.Align(s.Start),
		s.Background(func() s.Color {
			switch {
			case marked != "" && marked == item.ID:
				return app.Palette.Get().AccentSoft
			case hovered.Get():
				return app.Palette.Get().Hover.Alpha(0.5)
			}
			return s.Transparent
		}),
	).Key("botside-item:" + item.ID).OnHover(hovered.Set).Children(func() {
		if item.Kind == "todo" {
			toggle := func() {
				botsideBoardRun(app, m, id, "bots.boardDone", map[string]any{"item": item.ID, "done": !done})
			}
			ui.Box().Style(s.Padding(2, 0, 0, 0), s.NoShrink(true), s.Cursor(s.CursorPointer)).
				Key("botside-check:" + item.ID).Role(ui.RoleCheckBox).Label(item.Text).Focusable().
				OnClick(toggle).OnKey(func(ev ui.KeyEvent) bool {
				if ev.Mods != 0 || ev.Key != ui.KeyEnter && ev.Key != ui.KeySpace {
					return false
				}
				toggle()
				return true
			}).Children(func() { botsideTick(app, done) })
		} else {
			color := botsideSubtle
			if item.Kind == "decision" {
				color = botsideAccent
			}
			ui.Box().Style(s.Width(16), s.Padding(2, 0, 0, 0), s.NoShrink(true)).
				Label(btf(kind.label)).Tooltip(func() string { return i18n.T(kind.label) }).Children(func() {
				botsideIcon(app, kind.icon, 16, color)
			})
		}
		ui.Column().Style(s.Grow(1), s.MinWidth(0)).Children(func() {
			switch {
			case item.URL != "" && strings.HasPrefix(item.URL, "https://"):
				ui.Link(item.Text, item.URL).Style(s.FontSize(sz.Body), s.Wrap(true))
			default:
				color := botsideInk
				if done {
					color = botsideMuted
				}
				text := botsideText(app, kit.Fixed(item.Text), sz.Body, color, s.Wrap(true))
				if done {
					text.Style(s.Strikethrough(true))
				}
			}
			botsideText(app, kit.Fixed(by+" · "+botsideStamp(item.At)), sz.Meta, botsideSubtle)
			for _, h := range sent {
				if h.Item != item.ID {
					continue
				}
				where := h.To.Name
				if h.To.Kind == "issue" {
					where = repoFolder(h.To.Repo) + " #" + itoa(h.To.Issue)
				} else if t, ok := botsideTask(m, h.To.Task); ok {
					where = t.Name()
				}
				label := bt("botside.handDone", "where", where)
				if _, ok := botsideTask(m, h.To.Task); h.To.Kind == "session" && ok {
					task := h.To.Task
					kit.Link(app, "botside-sent:"+h.ID, kit.Fixed(label), func() { app.Select(task); app.Page.Set("") }).
						Tooltip(func() string { return i18n.T("botside.handOpen") })
				} else {
					botsideText(app, kit.Fixed(label), sz.Meta, botsideAccent, s.Wrap(true))
				}
			}
		})
		ui.Row().Style(s.NoShrink(true), s.Gap(2), s.Opacity(func() float32 {
			if hovered.Get() || focused.Get() > 0 {
				return 1
			}
			return 0
		})).Children(func() {
			action := func(key, icon, label string, run func()) {
				kit.IconButton(app, kit.IconButtonProps{Key: key, Icon: icon, Label: btf(label), OnClick: run, Size: 24, IconSize: 14}).OnFocus(focus)
			}
			if item.From != "" {
				action("botside-source:"+item.ID, "reply", "botside.boardSource", func() { botsideReveal(app, m, id, item.From, "") })
			}
			if hand := botside(m).handOff; hand != nil && !done {
				action("botside-hand:"+item.ID, "send", "botside.hand", func() { hand(app, m, id, item.ID, item.Text) })
			}
			action("botside-remove:"+item.ID, "close", "bots.boardRemove", func() {
				botsideBoardRun(app, m, id, "bots.boardRemove", map[string]any{"item": item.ID})
			})
		})
	})
}
