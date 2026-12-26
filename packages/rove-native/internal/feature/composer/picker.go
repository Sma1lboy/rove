package composer

import (
	"context"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

type trigger struct {
	Kind  string
	Query string
	From  int
}

type commandEntry struct {
	Name        string `json:"name"`
	Source      string `json:"source"`
	Description string `json:"description"`
}

type pickerItem struct {
	Key    string
	Index  int
	Group  string
	Name   string
	Note   string
	Insert string
}

func pickerTrigger(text string, caret int) (trigger, bool) {
	runes := []rune(text)
	if caret < 0 || caret > len(runes) {
		caret = len(runes)
	}
	before := runes[:caret]
	if len(before) > 0 && before[0] == '/' {
		ok := true
		for _, r := range before[1:] {
			if unicode.IsSpace(r) {
				ok = false
				break
			}
		}
		if ok {
			return trigger{Kind: "slash", Query: string(before[1:]), From: 0}, true
		}
	}
	i := len(before) - 1
	for i >= 0 && !unicode.IsSpace(before[i]) && before[i] != '@' {
		i--
	}
	if i >= 0 && before[i] == '@' && (i == 0 || unicode.IsSpace(before[i-1])) {
		return trigger{Kind: "at", Query: string(before[i+1:]), From: i}, true
	}
	return trigger{}, false
}

func fuzzyMatch(query, haystack string) bool {
	h := strings.ToLower(haystack)
	for _, word := range strings.Fields(strings.ToLower(query)) {
		w := []rune(word)
		qi := 0
		for _, r := range h {
			if qi < len(w) && r == w[qi] {
				qi++
			}
		}
		if qi != len(w) {
			return false
		}
	}
	return true
}

func fileRank(query, path string) int {
	q := strings.ToLower(query)
	whole := strings.ToLower(path)
	base := whole
	if i := strings.LastIndex(whole, "/"); i >= 0 {
		base = whole[i+1:]
	}
	if strings.HasPrefix(base, q) {
		return 0
	}
	if strings.Contains(base, q) {
		return 1
	}
	if strings.Contains(whole, q) {
		return 2
	}
	if fuzzyMatch(query, path) {
		return 3
	}
	return -1
}

func commandRank(q string, c commandEntry) int {
	name := strings.ToLower(c.Name)
	if strings.HasPrefix(name, q) {
		return 0
	}
	if strings.Contains(name, q) {
		return 1
	}
	words := strings.FieldsFunc(strings.ToLower(c.Description), func(r rune) bool {
		return !unicode.IsLetter(r) && !unicode.IsDigit(r)
	})
	for _, word := range words {
		if strings.HasPrefix(word, q) {
			return 2
		}
	}
	return -1
}

const pickerLimit = 8

func rankFiles(query string, files []string) []pickerItem {
	type scored struct {
		path  string
		score int
	}
	matches := make([]scored, 0, len(files))
	for _, path := range files {
		score := 0
		if query != "" {
			score = fileRank(query, path)
		}
		if score < 0 {
			continue
		}
		matches = append(matches, scored{path: path, score: score})
	}
	sort.SliceStable(matches, func(i, j int) bool {
		a, b := matches[i], matches[j]
		if a.score != b.score {
			return a.score < b.score
		}
		if len(a.path) != len(b.path) {
			return len(a.path) < len(b.path)
		}
		return a.path < b.path
	})
	if len(matches) > pickerLimit {
		matches = matches[:pickerLimit]
	}
	items := make([]pickerItem, 0, len(matches))
	for i, m := range matches {
		cut := strings.LastIndex(m.path, "/")
		item := pickerItem{
			Key:    "file:" + m.path,
			Index:  i,
			Group:  "file",
			Name:   m.path[cut+1:],
			Insert: "@" + m.path + " ",
		}
		if cut > 0 {
			item.Note = m.path[:cut]
		}
		items = append(items, item)
	}
	return items
}

func builtinCommandNote(name string) string {
	switch name {
	case "clear":
		return i18n.T("composer.command.clear")
	case "compact":
		return i18n.T("composer.command.compact")
	case "init":
		return i18n.T("composer.command.init")
	case "review":
		return i18n.T("composer.command.review")
	}
	return ""
}

func rankCommands(query string, commands []commandEntry) []pickerItem {
	q := strings.ToLower(query)
	type scored struct {
		command commandEntry
		score   int
	}
	matches := make([]scored, 0, len(commands))
	for _, c := range commands {
		score := commandRank(q, c)
		if score < 0 {
			continue
		}
		matches = append(matches, scored{command: c, score: score})
	}
	sort.SliceStable(matches, func(i, j int) bool {
		return matches[i].score < matches[j].score
	})
	if len(matches) > pickerLimit {
		matches = matches[:pickerLimit]
	}
	items := make([]pickerItem, 0, len(matches))
	for i, m := range matches {
		note := m.command.Description
		if m.command.Source == "builtin" {
			if builtin := builtinCommandNote(m.command.Name); builtin != "" {
				note = builtin
			}
		}
		items = append(items, pickerItem{
			Key:    "command:" + m.command.Name,
			Index:  i,
			Group:  "command",
			Name:   "/" + m.command.Name,
			Note:   note,
			Insert: "/" + m.command.Name + " ",
		})
	}
	return items
}

func pickerHook(app *state.App, h feature.ComposerHandle, k feature.ComposerKey) bool {
	sc := stateOf(app)
	sc.handle = h
	if k.Key == 0 {
		sc.closeOtherMenus()
		if h.Caret != nil {
			sc.caret.Set(h.Caret())
		}
		sc.refresh()
		return false
	}
	if h.Composing != nil && h.Composing() {
		return false
	}
	if !sc.open.Peek() {
		return false
	}
	items := sc.items.Peek()
	switch k.Key {
	case ui.KeyEscape:
		sc.dismissed = sc.token
		sc.open.Set(false)
		return true
	case ui.KeyDown, ui.KeyUp:
		if len(items) == 0 {
			return false
		}
		step := 1
		if k.Key == ui.KeyUp {
			step = -1
		}
		at := sc.cursor.Peek()
		at = (at + step + len(items)) % len(items)
		sc.cursor.Set(at)
		return true
	case ui.KeyEnter, ui.KeyTab:
		if k.Mods != 0 {
			return false
		}
		if len(items) == 0 {
			if sc.loading.Peek() {
				return true
			}
			return false
		}
		at := sc.cursor.Peek()
		if at < 0 || at >= len(items) {
			at = 0
		}
		sc.accept(items[at])
		return true
	}
	return false
}

func (sc *composerState) accept(item pickerItem) {
	h := sc.handle
	text := h.Draft()
	runes := []rune(text)
	from := sc.trigger.From
	caret := sc.caret.Peek()
	if caret < 0 || caret > len(runes) {
		caret = len(runes)
	}
	if from < 0 {
		from = 0
	}
	if from > caret {
		from = caret
	}
	insert := item.Insert
	rest := string(runes[caret:])
	if strings.HasSuffix(insert, " ") && strings.HasPrefix(rest, " ") {
		insert = strings.TrimSuffix(insert, " ")
	}
	h.Select(from, caret)
	h.Insert(insert)
	pos := from + len([]rune(insert))
	sc.caret.Set(pos)
	sc.dismissed = ""
	sc.refresh()
}

func (sc *composerState) ensureData() {
	taskID := sc.taskID
	if taskID == "" {
		return
	}
	if sc.trigger.Kind == "slash" {
		protocol := taskProtocol(sc.app, taskID)
		key := commandKey(taskID, protocol)
		if _, ok := sc.commands[key]; ok || sc.commandsBusy[key] || sc.commandsTaken[key] {
			return
		}
		sc.commandsBusy[key] = true
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
			defer cancel()
			var reply struct {
				Commands []commandEntry `json:"commands"`
			}
			err := sc.do(ctx, "commands.list", map[string]any{"taskId": taskID, "protocol": protocol}, &reply)
			sc.dispatch(func() {
				delete(sc.commandsBusy, key)
				if err != nil {
					sc.commandsTaken[key] = true
				} else {
					sc.commands[key] = reply.Commands
				}
				if sc.taskID == taskID {
					sc.refresh()
				}
			})
		}()
		return
	}
	if _, ok := sc.files[taskID]; ok || sc.filesBusy[taskID] || sc.filesFailed[taskID] {
		return
	}
	sc.filesBusy[taskID] = true
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply struct {
			Files []string `json:"files"`
		}
		err := sc.do(ctx, "files.list", map[string]any{"taskId": taskID}, &reply)
		sc.dispatch(func() {
			delete(sc.filesBusy, taskID)
			if err != nil {
				sc.filesFailed[taskID] = true
			} else {
				sc.files[taskID] = reply.Files
			}
			if sc.taskID == taskID {
				sc.refresh()
			}
		})
	}()
}

func commandKey(taskID, protocol string) string {
	return taskID + "\x00" + protocol
}

func (sc *composerState) buildItems(tr trigger) ([]pickerItem, string, bool) {
	taskID := sc.taskID
	if taskID == "" {
		return nil, "", false
	}
	if tr.Kind == "slash" {
		key := commandKey(taskID, taskProtocol(sc.app, taskID))
		commands, ok := sc.commands[key]
		if !ok {
			if sc.commandsTaken[key] {
				return nil, i18n.T("composer.pickFailed"), false
			}
			return nil, "", true
		}
		return rankCommands(tr.Query, commands), "", false
	}
	files, ok := sc.files[taskID]
	if !ok {
		if sc.filesFailed[taskID] {
			return nil, i18n.T("composer.pickFailed"), false
		}
		return nil, "", true
	}
	return rankFiles(tr.Query, files), "", false
}

func (sc *composerState) refresh() {
	if sc.handle.Draft == nil {
		return
	}
	text := sc.handle.Draft()
	tr, ok := pickerTrigger(text, sc.caret.Peek())
	if !ok {
		sc.trigger = trigger{}
		sc.token = ""
		sc.dismissed = ""
		sc.open.Set(false)
		sc.items.Set(nil)
		sc.loading.Set(false)
		sc.pickErr.Set("")
		sc.kind.Set("")
		return
	}
	tok := tr.Kind + ":" + strconv.Itoa(tr.From)
	if tok != sc.token {
		sc.token = tok
		sc.dismissed = ""
		sc.cursor.Set(0)
	}
	sc.trigger = tr
	sc.kind.Set(tr.Kind)
	sc.closeOtherMenus()
	if sc.dismissed == tok {
		sc.open.Set(false)
		return
	}
	sc.ensureData()
	items, errText, loading := sc.buildItems(tr)
	sc.items.Set(items)
	sc.pickErr.Set(errText)
	sc.loading.Set(loading)
	if cur := sc.cursor.Peek(); cur >= len(items) {
		sc.cursor.Set(0)
	}
	sc.open.Set(true)
}

func pickerView(app *state.App, h feature.ComposerHandle, anchor ui.Element) {
	sc := stateOf(app)
	sc.bind(h)
	size := anchor.Size()
	sc.cardH = func() float32 { return size.Get().Height }
	if !sc.toastInstalled {
		sc.toastInstalled = true
		sc.installToastViewport()
	}
	ui.AfterFrame(func() {
		if h.Draft == nil || h.Caret == nil {
			return
		}
		draft := h.Draft()
		caret := h.Caret()
		if draft == sc.lastDraft && caret == sc.caret.Peek() {
			return
		}
		sc.lastDraft = draft
		sc.caret.Set(caret)
		sc.refresh()
	})
	ui.Show(sc.open, func() {
		ui.AttachTo(anchor, ui.Placement{Side: ui.SideTop, Align: s.Start, Offset: 8, MatchWidth: true}, func(panel ui.Element) {
			panel.Style(
				s.Width(s.Fill), s.Padding(4), s.Radius(12),
				s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
				s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
				s.Shadow(s.BoxShadow{Y: 8, Blur: 28, Color: shadowColor(app)}),
				s.Overflow(s.Clip),
			)
			ui.Show(func() bool { return len(sc.items.Get()) == 0 }, func() {
				ui.Text(func() string {
					if sc.pickErr.Get() != "" {
						return sc.pickErr.Get()
					}
					if sc.loading.Get() {
						return i18n.T("composer.pickLoading")
					}
					return i18n.T("composer.pickNone")
				}).Style(
					s.Padding(8, 12), s.FontSize(typeScale(app).Meta),
					s.TextColor(func() s.Color {
						if sc.pickErr.Get() != "" {
							return app.Palette.Get().Warning
						}
						return app.Palette.Get().Subtle
					}),
				)
			}, func() {
				ui.Text(func() string {
					if sc.kind.Get() == "slash" {
						return i18n.T("composer.pickCommand")
					}
					return i18n.T("composer.pickFile")
				}).Style(
					s.Padding(8, 12, 4, 12), s.FontSize(typeScale(app).Meta), s.FontWeight(s.Medium),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
				ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(288)).Children(func() {
					ui.For(sc.items, func(it pickerItem) string { return it.Key }, func(it pickerItem) {
						pickerRow(app, sc, it)
					})
				})
			})
		})
	}, func() {})
}

func pickerRow(app *state.App, sc *composerState, it pickerItem) {
	selected := func() bool { return sc.cursor.Get() == it.Index }
	label := it.Name
	if it.Note != "" {
		label = it.Name + " — " + it.Note
	}
	ui.Row().Key("composer-pick:"+it.Key).Role(ui.RoleButton).Label(label).KeepFocus().
		OnPointer(func(ev ui.PointerEvent) {
			if ev.Kind == ui.PointerMove && sc.cursor.Peek() != it.Index {
				sc.cursor.Set(it.Index)
			}
		}).
		OnClick(func() { sc.accept(it) }).
		Style(
			s.Height(32), s.Width(s.Fill), s.Padding(0, 12), s.Gap(8), s.Align(s.Center),
			s.Radius(8), s.Cursor(s.CursorPointer),
			s.Background(func() s.Color {
				if selected() {
					return app.Palette.Get().Hover
				}
				return s.Transparent
			}),
		).Children(func() {
		ui.Text(it.Name).Style(
			s.FontSize(typeScale(app).Body), s.FontWeight(s.Medium), s.SingleLine(true),
			s.MaxWidth(s.Percent(60)), s.Shrink(0),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		if it.Note != "" {
			ui.Text(it.Note).Style(
				s.FontSize(typeScale(app).Meta), s.Grow(1), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		}
	})
}
