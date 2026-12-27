package bots

import (
	"slices"
	"strings"
	"unicode"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
)

type chatChoice struct {
	Handle string
	Name   string
	Note   string
	State  string
	Member *GroupMember
	Dim    bool
}

func chatToken(text string, caret int) (query string, at int, ok bool) {
	r := []rune(text)
	caret = min(caret, len(r))
	for i := caret - 1; i >= 0; i-- {
		switch {
		case r[i] == '@' || r[i] == '＠':
			if i > 0 && !unicode.IsSpace(r[i-1]) {
				return "", 0, false
			}
			return string(r[i+1 : caret]), i, true
		case unicode.IsSpace(r[i]):
			return "", 0, false
		}
	}
	return "", 0, false
}

func (v *chatScreen) choices(query string) []chatChoice {
	m := v.m
	th := m.Thread.Get()
	writing := chatTyping(th.Turn, nil)
	q := strings.ToLower(query)
	match := func(values ...string) bool {
		return q == "" || slices.ContainsFunc(values, func(x string) bool { return strings.Contains(strings.ToLower(x), q) })
	}
	var out []chatChoice
	for _, member := range th.Group.Members {
		if !match(member.Handle, member.Name) {
			continue
		}
		member := member
		_, available := chatMemberTask(m, member)
		c := chatChoice{Handle: member.Handle, Name: member.Name, Note: "@" + member.Handle, Member: &member, Dim: !available}
		switch {
		case slices.ContainsFunc(writing, func(x GroupMember) bool { return x.TaskID == member.TaskID }):
			c.State = "bots.memberTyping"
		case !available:
			c.State = "botchat.memberOff"
		}
		out = append(out, c)
	}
	if match("everyone") {
		out = append(out, chatChoice{Handle: "everyone", Name: "everyone", Note: i18n.T("botchat.everyone")})
	}
	return out
}

type chatMenu struct {
	open    bool
	at      int
	choices []chatChoice
}

func (v *chatScreen) menu(ta *ui.TextAreaElement) chatMenu {
	m := v.m
	c := chatOf(m)
	c.track()
	text := m.draft(v.draftKey()).Get()
	if ta == nil || !ta.Valid() || c.menuKey != v.draftKey() {
		return chatMenu{}
	}
	_, caret := ta.TextSelection()
	query, at, ok := chatToken(text, caret)
	if !ok || c.menuOff == v.draftKey()+":"+itoa(at) {
		return chatMenu{}
	}
	list := v.choices(query)
	return chatMenu{open: len(list) > 0, at: at, choices: list}
}

func (v *chatScreen) accept(ta *ui.TextAreaElement, at int, choice chatChoice) {
	if ta == nil || !ta.Valid() {
		return
	}
	_, caret := ta.TextSelection()
	ta.ReplaceText(at, caret, "@"+choice.Handle+" ")
	ta.Focus()
}

func (v *chatScreen) mentionMenu(ta *ui.TextAreaElement, menu chatMenu) {
	app, m := v.app, v.m
	c := chatOf(m)
	for i, choice := range menu.choices {
		hovered := ui.NewSignal(false)
		row := ui.Row().Key(v.key("mention:"+choice.Handle)).Style(
			s.Width(s.Fill), s.Padding(6, 8), s.Gap(8), s.Align(s.Center), s.Radius(8), s.Cursor(s.CursorPointer),
			s.Background(func() s.Color {
				c.track()
				if i == min(c.menuAt, len(menu.choices)-1) || hovered.Get() {
					return app.Palette.Get().Hover
				}
				return s.Transparent
			}),
			s.Opacity(func() float32 {
				if choice.Dim {
					return 0.55
				}
				return 1
			}),
		).Role(ui.RoleButton).Label(kit.Fixed(choice.Name)).OnHover(func(in bool) {
			hovered.Set(in)
			if in && c.menuAt != i {
				c.menuAt = i
				c.bump()
			}
		}).OnClick(func() { v.accept(ta, menu.at, choice) })
		row.Children(func() {
			if choice.Member != nil {
				chatFace(app, m, *choice.Member, 20, false)
			} else {
				ui.Box().Style(s.Width(20), s.Height(20), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
					chatMark(app, chatEveryone, 16, chatMute(app))
				})
			}
			chatText(app, kit.Type(app).Body, chatInk(app), kit.Fixed(choice.Name), s.SingleLine(true), s.NoShrink(true))
			chatText(app, kit.Type(app).Meta, chatSub(app), kit.Fixed(choice.Note), s.SingleLine(true), s.Grow(1), s.MinWidth(0))
			if choice.State != "" {
				ui.Row().Style(s.Gap(4), s.Align(s.Center), s.NoShrink(true)).Children(func() {
					if choice.State == "bots.memberTyping" {
						chatDots(app, chatSub(app))
					}
					chatHint(app, chatT(choice.State))
				})
			}
		})
	}
}
