package bots

import (
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/avatar"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

const (
	botsideLimit   = 6
	botsideTimeout = 20 * time.Second
)

type botsideState struct {
	group    botsideGroupForm
	invite   botsideInvite
	dissolve botsideDissolve
	owner    botsideOwner

	boards   map[string]*botsideBoardForm
	searches map[string]*botsideSearchState
	threads  map[string]*botsideThreadState

	threadRoot *ui.Signal[string]
	target     *ui.Signal[string]

	groupsPoll int
	rulesOpen  *ui.Signal[bool]
	doneOpen   *ui.Signal[bool]
	pendingBot *botsidePending
	handOff    func(app *state.App, m *Model, groupID, itemID, text string)
	jumpID     string
	jump       func(ref string)
}

var (
	botsideMu     sync.Mutex
	botsideStates = map[*Model]*botsideState{}
)

func botside(m *Model) *botsideState {
	botsideMu.Lock()
	defer botsideMu.Unlock()
	st := botsideStates[m]
	if st == nil {
		st = &botsideState{
			boards:     map[string]*botsideBoardForm{},
			searches:   map[string]*botsideSearchState{},
			threads:    map[string]*botsideThreadState{},
			threadRoot: ui.NewSignal(""),
			target:     ui.NewSignal(""),
			rulesOpen:  ui.NewSignal(false),
			doneOpen:   ui.NewSignal(false),
		}
		st.group.init()
		st.invite.init()
		st.dissolve.init()
		st.owner.init()
		botsideStates[m] = st
	}
	return st
}

func botsideBind(m *Model) {
	if c := ui.Current(); c != nil {
		m.ctx = c
	}
}

func bt(key string, kv ...string) string {
	return botsideFill(i18n.T(key), kv)
}

func btPeek(key string, kv ...string) string {
	return botsideFill(i18n.Peek(key), kv)
}

func botsideFill(text string, kv []string) string {
	for i := 0; i+1 < len(kv); i += 2 {
		text = strings.ReplaceAll(text, "{"+kv[i]+"}", kv[i+1])
	}
	return text
}

func btf(key string) func() string { return func() string { return i18n.T(key) } }

func botsideToast(m *Model, kind, msg string) {
	kit.Toast(m.ctx, kind, msg)
}

func botsideTask(m *Model, taskID string) (Task, bool) {
	p := m.Payload.Peek()
	for _, list := range [][]Task{p.Tasks, p.Archived} {
		for _, t := range list {
			if t.ID == taskID {
				return t, true
			}
		}
	}
	return Task{}, false
}

func botsideGroupable(m *Model) []Task {
	var out []Task
	for _, t := range m.Payload.Peek().Tasks {
		if canGroup(t) {
			out = append(out, t)
		}
	}
	return out
}

func botsideFace(app *state.App, m *Model, taskID, repo string, size float32, pose avatar.Pose) {
	task, ok := botsideTask(m, taskID)
	if !ok {
		task = Task{ID: taskID, Repo: repo}
	}
	ui.Box().Style(s.Width(size), s.Height(size), s.NoShrink(true)).Children(func() {
		if src, ok := m.avatarImage(task.ID, poseKey(pose)); ok {
			ui.Image(func() ui.ImageSource { return src }).Fit(ui.Cover).Style(s.Width(size), s.Height(size), s.Radius(size/2))
			return
		}
		avatar.View(avatar.Props{
			Repo:  task.Repo,
			Look:  m.Look(task.ID),
			Pose:  pose,
			Size:  size,
			Ring:  app.Palette.Peek().Paper,
			Still: pose == avatar.Idle || pose == avatar.Asleep,
		})
	})
}

func botsideResting(m *Model, taskID string) avatar.Pose {
	if t, ok := botsideTask(m, taskID); ok && botPose(t, 0) == avatar.Asleep {
		return avatar.Asleep
	}
	return avatar.Idle
}

func botsideText(app *state.App, text func() string, size func() float32, color func(theme.Palette) s.Color, attrs ...s.Attr) ui.Element {
	all := append([]s.Attr{
		s.FontSize(size), s.LineHeight(theme.BodyLineHeight),
		s.TextColor(func() s.Color { return color(app.Palette.Get()) }),
	}, attrs...)
	return ui.Text(text).Style(all...)
}

func botsideInk(p theme.Palette) s.Color     { return p.Ink }
func botsideMuted(p theme.Palette) s.Color   { return p.Muted }
func botsideSubtle(p theme.Palette) s.Color  { return p.Subtle }
func botsideAccent(p theme.Palette) s.Color  { return p.Accent }
func botsideError(p theme.Palette) s.Color   { return p.Error }
func botsideWarning(p theme.Palette) s.Color { return p.Warning }
func botsideSuccess(p theme.Palette) s.Color { return p.Success }

func botsideTone(members []GroupMember, taskID string) func(theme.Palette) s.Color {
	at := slices.IndexFunc(members, func(m GroupMember) bool { return m.TaskID == taskID })
	return func(p theme.Palette) s.Color {
		if at < 0 {
			return p.Ink
		}
		return []s.Color{p.SyntaxFunction, p.SyntaxType, p.SyntaxString, p.SyntaxNumber, p.Info, p.SyntaxOperator}[at%6]
	}
}

func botsideTick(app *state.App, on bool) {
	ui.Box().Style(
		s.Width(16), s.Height(16), s.Radius(4), s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center), s.BorderWidth(1),
		s.BorderColor(func() s.Color {
			if on {
				return app.Palette.Get().Accent
			}
			return app.Palette.Get().LineActive
		}),
		s.Background(func() s.Color {
			if on {
				return app.Palette.Get().Accent
			}
			return app.Palette.Get().Inset
		}),
	).Children(func() {
		if on {
			icons.Icon("check").Style(s.Width(11), s.Height(11), s.TextColor(func() s.Color { return app.Palette.Get().Paper }))
		}
	})
}

type botsidePick struct {
	key      string
	name     string
	checked  bool
	disabled bool
	toggle   func()
	icon     func()
	right    func()
}

func botsideCheckRow(app *state.App, p botsidePick) {
	sz := kit.Type(app)
	hovered := ui.NewSignal(false)
	el := ui.Row().Style(
		s.Width(s.Fill), s.NoShrink(true), s.Padding(8), s.Gap(8), s.Radius(8), s.Align(s.Center),
		s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			switch {
			case p.disabled:
				return s.Transparent
			case p.checked:
				return app.Palette.Get().AccentSoft
			case hovered.Get():
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
	).Key(p.key).Role(ui.RoleButton).Label(p.name).Focusable().OnHover(hovered.Set)
	press := func() {
		if !p.disabled {
			p.toggle()
		}
	}
	el.OnClick(press).OnKey(func(ev ui.KeyEvent) bool {
		if ev.Mods != 0 || ev.Key != ui.KeySpace && ev.Key != ui.KeyEnter {
			return false
		}
		press()
		return true
	})
	el.Children(func() {
		botsideTick(app, p.checked)
		box := ui.Row().Style(s.Grow(1), s.MinWidth(0), s.Gap(8), s.Align(s.Center))
		if p.disabled {
			box.Style(s.Opacity(0.6))
		}
		box.Children(func() {
			p.icon()
			botsideText(app, kit.Fixed(p.name), sz.Body, botsideInk, s.FontWeight(s.Medium), s.SingleLine(true), s.MinWidth(0)).TooltipTruncated()
		})
		if p.right != nil {
			p.right()
		}
	})
}

func botsideStamp(ms float64) string {
	if ms <= 0 {
		return ""
	}
	return time.UnixMilli(int64(ms)).Format("15:04")
}

func botsideDay(ms float64) string {
	at := time.UnixMilli(int64(ms))
	now := time.Now()
	day := func(t time.Time) time.Time {
		y, mo, d := t.Date()
		return time.Date(y, mo, d, 0, 0, 0, 0, t.Location())
	}
	switch days := int(day(now).Sub(day(at)).Hours()+12) / 24; {
	case days == 0:
		return i18n.Peek("botside.today")
	case days == 1:
		return i18n.Peek("botside.yesterday")
	}
	if i18n.LocalePeek() == "en" {
		return at.Format("Mon, Jan 2")
	}
	week := []string{"周日", "周一", "周二", "周三", "周四", "周五", "周六"}[at.Weekday()]
	return strconv.Itoa(int(at.Month())) + "月" + strconv.Itoa(at.Day()) + "日" + week
}

func botsideRef(seq, id int) string { return strconv.Itoa(seq) + "." + strconv.Itoa(id) }

func botsideDots(app *state.App) {
	ui.Spinner().Label(btf("botside.groupWriting")).Tooltip(i18n.Peek("botside.groupWriting")).
		Style(s.Width(12), s.Height(12), s.NoShrink(true), s.TextColor(func() s.Color { return app.Palette.Get().Accent }))
}

func botsideIcon(app *state.App, name string, size float32, color func(theme.Palette) s.Color) ui.Element {
	return icons.Icon(name).Style(s.Width(size), s.Height(size), s.NoShrink(true), s.TextColor(func() s.Color { return color(app.Palette.Get()) }))
}
