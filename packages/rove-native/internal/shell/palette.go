package shell

import (
	"cmp"
	"slices"
	"strconv"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/feature/convsearch"
	"rove-native/internal/i18n"
	"rove-native/internal/keys"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type paletteKind string

const (
	paletteTask    paletteKind = "task"
	paletteCommand paletteKind = "command"
	palettePage    paletteKind = "page"
	paletteSection paletteKind = "section"
	paletteHit     paletteKind = "hit"
	paletteNote    paletteKind = "note"
)

type paletteItem struct {
	key      string
	kind     paletteKind
	title    string
	subtitle string
	meta     string
	shortcut string
	status   *bridge.RowStatus
	archived bool
	cmd      feature.Command
	taskID   string
	pageID   string
	first    bool
	hit      convsearch.Hit
	query    string
	failed   bool
}

func (it paletteItem) selectable() bool {
	return it.kind != paletteSection && it.kind != paletteNote
}

type paletteRow struct {
	cmd          feature.Command
	title        string
	shortcut     string
	rank         int
	prefix       bool
	order        int
	searchChords []string
}

func commandShortcut(app *state.App, cmd feature.Command) string {
	store := keys.For(app)
	if store == nil || len(cmd.Bindings) == 0 {
		if !cmd.Shortcut.IsZero() {
			return shortcutLabel(cmd.Shortcut)
		}
		return ""
	}
	for _, id := range cmd.Bindings {
		row, ok := store.Row(id)
		if !ok {
			continue
		}
		if len(row.Keys) > 0 {
			return keys.FormatChord(row.Keys[0])
		}
		if len(row.PrefixKeys) > 0 && len(store.Snapshot().Prefix.FirstStrokes) > 0 {
			return keys.FormatPrefixChord(store.Snapshot().Prefix.FirstStrokes[0], row.PrefixKeys[0])
		}
	}
	return ""
}

func commandScope(reg *feature.Registry, cmd feature.Command) string {
	_ = reg
	switch cmd.ID {
	case "shell.help", "shell.focus-next", "shell.focus-previous", "shell.attention-next",
		"shell.settings", "shell.inbox", "shell.routines", "shell.update",
		"shell.kanban", "shell.issues", "newsession.open", "newsession.newGlobal", "panel.files":
		return "global"
	}
	for _, id := range cmd.Bindings {
		for _, binding := range keys.DefaultBindings {
			if binding.ID == id {
				return string(binding.Scope)
			}
		}
	}
	return ""
}

var paletteHidden = map[string]bool{
	"shell.command-palette": true,
	"shell.toggle-sidebar":  true,
	"shell.update":          true,
	"session.next":          true,
	"workspace.newEngine":   true,
	"workspace.newShell":    true,
	"workspace.find":        true,
	"workspace.chat":        true,
	"panel.changes":         true,
	"panel.browser":         true,
}

var paletteOrder = []string{
	"shell.help",
	"shell.focus-next",
	"newsession.open",
	"workspace.tabRename",
	"workspace.tabNext",
	"workspace.tabPrev",
	"workspace.tabGoto",
	"shell.attention-next",
	"workspace.splitRight",
	"workspace.splitDown",
	"workspace.paneNext",
	"workspace.paneClose",
	"workspace.reset",
	"newsession.newGlobal",
	"shell.settings",
	"shell.inbox",
	"shell.focus-previous",
	"panel.files",
	"workspace.tabClose",
	"shell.kanban",
	"shell.routines",
	"shell.issues",
	"shell.update",
}

func paletteIndex(id string) int {
	for i, oid := range paletteOrder {
		if oid == id {
			return i
		}
	}
	return len(paletteOrder) + 100
}

func paletteRows(app *state.App, reg *feature.Registry) []paletteRow {
	cmds := reg.Commands()
	surface := app.PaletteSurface.Peek()
	if surface == "" {
		surface = string(keys.CurrentSurface(app, reg))
	}
	out := make([]paletteRow, 0, len(cmds))
	store := keys.For(app)
	for i, cmd := range cmds {
		if paletteHidden[cmd.ID] {
			continue
		}
		if cmd.ID == "session.previous" && len(cmd.Bindings) > 0 {
			continue
		}
		if cmd.Live != nil && !cmd.Live(app) {
			continue
		}
		shortcut := commandShortcut(app, cmd)
		if shortcut == "" && len(cmd.Bindings) > 0 {
			continue
		}
		scope := commandScope(reg, cmd)
		if scope != "" && scope != "global" && scope != surface && !(surface == "terminal" && scope == "workspace") {
			continue
		}
		title := cmd.ID
		if cmd.Title != nil {
			title = cmd.Title()
		}
		rank := 2
		if scope != "" && scope == surface {
			rank = 0
		} else if scope != "" && scope != "global" {
			rank = 1
		}
		prefix := false
		var chords []string
		if store != nil {
			for j, id := range cmd.Bindings {
				if row, ok := store.Row(id); ok {
					if j == 0 && len(row.Keys) == 0 && len(row.PrefixKeys) > 0 {
						prefix = true
					}
					for _, chord := range row.Keys {
						chords = append(chords, chord, keys.FormatChord(chord))
					}
					for _, chord := range row.PrefixKeys {
						chords = append(chords, chord)
					}
				}
			}
		}
		order := paletteIndex(cmd.ID)*1000 + i
		out = append(out, paletteRow{cmd: cmd, title: title, shortcut: shortcut, rank: rank, prefix: prefix, order: order, searchChords: chords})
	}
	slices.SortStableFunc(out, func(a, b paletteRow) int {
		if c := cmp.Compare(a.rank, b.rank); c != 0 {
			return c
		}
		if a.prefix != b.prefix {
			if a.prefix {
				return 1
			}
			return -1
		}
		return cmp.Compare(a.order, b.order)
	})
	return out
}

func wordBoundary(text string, at int) bool {
	if at <= 0 {
		return true
	}
	switch text[at-1] {
	case ' ', '/', '-', '_', ':', '.':
		return true
	}
	return false
}

func scoreText(text, term string) (int, bool) {
	if term == "" {
		return 0, true
	}
	t := strings.ToLower(text)
	if t == term {
		return 1000, true
	}
	if strings.HasPrefix(t, term) {
		return 800 - min(len(t)-len(term), 100), true
	}
	if at := strings.Index(t, term); at >= 0 {
		if wordBoundary(t, at) {
			return 650 - min(at, 100), true
		}
		return 450 - min(at, 100), true
	}
	query := []rune(term)
	j := 0
	for _, r := range t {
		if r == query[j] {
			j++
			if j == len(query) {
				return 100, true
			}
		}
	}
	return 0, false
}

func commandScore(row paletteRow, query string) int {
	terms := strings.Fields(strings.ToLower(query))
	if len(terms) == 0 {
		return 0
	}
	total := 0
	for _, term := range terms {
		best := -1
		try := func(text string) {
			if text == "" {
				return
			}
			if sc, ok := scoreText(text, term); ok {
				if sc > best {
					best = sc
				}
			}
		}
		try(row.title)
		try(row.cmd.Keywords)
		try(row.shortcut)
		for _, chord := range row.searchChords {
			try(chord)
		}
		if best < 0 {
			return -1
		}
		total += best
	}
	return total
}

func matchCommandRows(app *state.App, reg *feature.Registry, query string) (rows []paletteRow, best int) {
	items := paletteRows(app, reg)
	if strings.TrimSpace(query) == "" {
		return items, 0
	}
	type scored struct {
		row   paletteRow
		score int
		at    int
	}
	hits := make([]scored, 0, len(items))
	for i, it := range items {
		sc := commandScore(it, query)
		if sc < 0 {
			continue
		}
		hits = append(hits, scored{row: it, score: sc, at: i})
	}
	slices.SortStableFunc(hits, func(a, b scored) int {
		if c := cmp.Compare(b.score, a.score); c != 0 {
			return c
		}
		return a.at - b.at
	})
	for _, h := range hits {
		rows = append(rows, h.row)
	}
	if len(hits) > 0 {
		best = hits[0].score
	}
	return rows, best
}

func paletteTaskEntries(tasks []bridge.TaskRow, selectedID string, query string) (items []paletteItem, best int) {
	q := strings.ToLower(strings.TrimSpace(query))
	if q == "" {
		for _, t := range tasks {
			if t.ID == selectedID && !t.Routine && !t.Deleting && !t.Archived {
				items = append(items, taskPaletteItem(t))
				break
			}
		}
		for _, t := range tasks {
			if t.Routine || t.Deleting || t.Archived || t.ID == selectedID {
				continue
			}
			items = append(items, taskPaletteItem(t))
			if len(items) == 5 {
				break
			}
		}
		if len(items) > 0 {
			best = 1
		}
		return items, best
	}
	type scored struct {
		item  paletteItem
		score int
		at    int
	}
	hits := make([]scored, 0, len(tasks))
	for i, t := range tasks {
		if t.Routine || t.Deleting {
			continue
		}
		titleScore := paletteScore(q, t.Name())
		metaScore := paletteScore(q, t.Branch)
		if r := paletteScore(q, t.Repo); r > metaScore {
			metaScore = r
		}
		base := metaScore
		if titleScore > 0 {
			if titleScore+50 > base {
				base = titleScore + 50
			}
		}
		if base == 0 {
			continue
		}
		if t.Archived {
			base -= 200
		}
		hits = append(hits, scored{item: taskPaletteItem(t), score: base, at: i})
	}
	slices.SortStableFunc(hits, func(a, b scored) int {
		if c := cmp.Compare(b.score, a.score); c != 0 {
			return c
		}
		return a.at - b.at
	})
	if len(hits) > 8 {
		hits = hits[:8]
	}
	for _, h := range hits {
		items = append(items, h.item)
	}
	if len(hits) > 0 {
		best = hits[0].score
	}
	return items, best
}

func projectNameOf(repo string) string {
	repo = strings.TrimRight(repo, "/")
	if i := strings.LastIndex(repo, "/"); i >= 0 && i+1 < len(repo) {
		return repo[i+1:]
	}
	return repo
}

func taskPaletteItem(t bridge.TaskRow) paletteItem {
	meta := projectNameOf(t.Repo)
	if meta == "" {
		meta = t.Branch
	}
	return paletteItem{key: "task:" + t.ID, kind: paletteTask, title: t.Name(), meta: meta, status: t.RowStatus, archived: t.Archived, taskID: t.ID}
}

func paletteScore(query, text string) int {
	sc, ok := scoreText(text, strings.ToLower(query))
	if !ok {
		return 0
	}
	return sc
}

func palettePageItems(app *state.App, reg *feature.Registry, query string) (items []paletteItem, best int) {
	q := strings.TrimSpace(strings.ToLower(query))
	def := reg.DefaultPage()
	for _, p := range reg.Pages() {
		if p.ID == def || p.ID == "settings" || !p.VisibleFor(app) {
			continue
		}
		if (p.ID == "kanban" || p.ID == "issues") && !app.Mods.Get()[p.ID] {
			continue
		}
		title := p.ID
		if p.Title != nil && p.Title() != "" {
			title = p.Title()
		}
		if q != "" {
			sc := paletteScore(q, title)
			if sc == 0 {
				continue
			}
			if sc > best {
				best = sc
			}
		}
		items = append(items, paletteItem{key: "page:" + p.ID, kind: palettePage, title: title, pageID: p.ID})
	}
	return items, best
}

func paletteEntries(app *state.App, reg *feature.Registry, query string) []paletteItem {
	taskItems, bestTask := paletteTaskEntries(app.Tasks.Get(), app.Selected.Get(), query)
	rows, bestCmd := matchCommandRows(app, reg, query)
	pageItems, bestPage := palettePageItems(app, reg, query)
	bestAction := bestCmd
	if bestPage > bestAction {
		bestAction = bestPage
	}
	actions := make([]paletteItem, 0, len(rows)+len(pageItems))
	for _, r := range rows {
		actions = append(actions, paletteItem{
			key: "cmd:" + r.cmd.ID, kind: paletteCommand, title: r.title, shortcut: r.shortcut, cmd: r.cmd,
		})
	}
	actions = append(actions, pageItems...)
	q := strings.TrimSpace(query)
	tasksFirst := len(taskItems) > 0 && (q == "" || bestTask >= bestAction)
	out := make([]paletteItem, 0, len(taskItems)+len(actions)+2)
	addTasks := func() {
		if len(taskItems) == 0 {
			return
		}
		out = append(out, paletteItem{key: "section:task", kind: paletteSection, title: i18n.T("shell.paletteSessions"), first: len(out) == 0})
		out = append(out, taskItems...)
	}
	addActions := func() {
		if len(actions) == 0 {
			return
		}
		out = append(out, paletteItem{key: "section:command", kind: paletteSection, title: i18n.T("shell.paletteCommands"), first: len(out) == 0})
		out = append(out, actions...)
	}
	if tasksFirst {
		addTasks()
		addActions()
	} else {
		addActions()
		addTasks()
	}
	return append(out, paletteSaid(app, len(out) == 0)...)
}

func paletteSaid(app *state.App, first bool) []paletteItem {
	st := convsearch.For(app, "palette").State.Get()
	if st.Kind == convsearch.Idle {
		return nil
	}
	out := []paletteItem{{key: "section:said", kind: paletteSection, title: i18n.T("convsearch.inConversations"), first: first}}
	for _, h := range st.Hits() {
		out = append(out, paletteItem{key: h.Key(), kind: paletteHit, title: h.Title, hit: h, query: st.Query})
	}
	for i, note := range convsearch.Notes(st) {
		out = append(out, paletteItem{key: "note:" + strconv.Itoa(i) + note, kind: paletteNote, title: note, failed: st.Kind == convsearch.Failed})
	}
	return out
}

func firstSelectable(items []paletteItem) string {
	for _, it := range items {
		if it.selectable() {
			return it.key
		}
	}
	return ""
}

func shortcutLabel(sc ui.KeyShortcut) string {
	if sc.IsZero() {
		return ""
	}
	if text := ui.ShortcutText(sc.Mods, sc.Key); text != "" {
		return text
	}
	glyph := keyGlyph(sc.Key)
	if glyph == "" {
		return ""
	}
	prefix := strings.TrimSuffix(ui.ShortcutText(sc.Mods, ui.KeyK), "K")
	return prefix + glyph
}

func keyGlyph(key ui.Key) string {
	switch key {
	case ui.KeyBracketLeft:
		return "["
	case ui.KeyBracketRight:
		return "]"
	case ui.KeyBackslash:
		return "\\"
	case ui.KeyBackquote:
		return "`"
	case ui.KeySemicolon:
		return ";"
	case ui.KeyQuote:
		return "'"
	}
	return ""
}

func paletteStatusDots(app *state.App, status *bridge.RowStatus) {
	look := "idle"
	if status != nil {
		switch status.Kind {
		case "busy", "running":
			look = "working"
		case "needs-input":
			look = "waiting"
		case "attention":
			if status.Reason == "rate_limited" && status.AutoResumes {
				look = "paused"
			} else {
				look = "error"
			}
		case "unseen":
			look = "done"
		}
	}
	ui.Box().Style(s.Width(11), s.Height(11), s.NoShrink(true)).Draw(func(p *ui.Painter, r ui.Rect) {
		pal := app.Palette.Peek()
		color := pal.Muted
		switch look {
		case "working":
			color = pal.Info
		case "waiting":
			color = pal.Warning
		case "paused":
			color = pal.Muted
		case "error":
			color = pal.Error
		case "done":
			color = pal.Success
		}
		shapes := map[string][]int{
			"paused": {0, 3, 6, 2, 5, 8},
			"error":  {0, 4, 8, 2, 6},
			"done":   {3, 7, 5, 2},
			"idle":   {1, 2, 5, 8, 7, 6, 3, 0},
		}
		bright := float32(1)
		if look == "idle" {
			bright = 0.6
		}
		level := func(dot int) float32 {
			if look == "working" || look == "waiting" {
				return 1
			}
			for _, d := range shapes[look] {
				if d == dot {
					return bright
				}
			}
			return 0.12
		}
		for dot := 0; dot < 9; dot++ {
			lv := level(dot)
			if look == "done" && lv < 0.4 {
				lv = 0.4
			}
			col, row := float32(dot%3), float32(dot/3)
			p.Fill(ui.Rect{X: r.X + col*4, Y: r.Y + row*4, W: 3, H: 3}, color.Alpha(lv), 1.5)
		}
	})
}

func commandPalette(app *state.App, reg *feature.Registry) {
	query := ui.NewSignal("")
	chosen := ui.NewSignal("")
	said := convsearch.For(app, "palette")
	held := ""
	var listView *ui.ListElement[paletteItem, string]
	matches := func() []paletteItem { return paletteEntries(app, reg, query.Get()) }
	selectable := func(items []paletteItem) []paletteItem {
		out := make([]paletteItem, 0, len(items))
		for _, it := range items {
			if it.selectable() {
				out = append(out, it)
			}
		}
		return out
	}
	ui.Watch(app.PaletteOpen.Get, func(open, _ bool) {
		if open {
			query.Set("")
			chosen.Set(firstSelectable(paletteEntries(app, reg, "")))
		} else {
			query.Set("")
			held = ""
			said.Reset()
		}
	})
	ui.Watch(query.Get, func(q, _ string) {
		if !app.PaletteOpen.Peek() {
			return
		}
		held = ""
		said.Run(q, "")
		list := paletteEntries(app, reg, q)
		chosen.Set(firstSelectable(list))
		if listView != nil {
			listView.ScrollTo(0, 0)
		}
	})
	ui.WatchFunc(func() struct{} {
		app.Tasks.Get()
		said.State.Get()
		return struct{}{}
	}, func(struct{}, struct{}) {
		if !app.PaletteOpen.Peek() {
			return
		}
		list := selectable(paletteEntries(app, reg, query.Peek()))
		valid := false
		for _, it := range list {
			if it.key == chosen.Peek() {
				valid = true
				break
			}
		}
		if !valid {
			if first := firstSelectable(list); first != "" {
				chosen.Set(first)
			}
		}
		if held != "" && held == query.Peek() && !said.Pending(held) {
			held = ""
			if hits := said.State.Peek().Hits(); len(hits) > 0 {
				app.PaletteOpen.Set(false)
				convsearch.Open(app, reg, hits[0])
			}
		}
	}, nil)
	pickItem := func(it paletteItem) {
		switch it.kind {
		case paletteSection, paletteNote:
			return
		case paletteHit:
			app.PaletteOpen.Set(false)
			convsearch.Open(app, reg, it.hit)
		case paletteTask:
			app.PaletteOpen.Set(false)
			app.Select(it.taskID)
		case palettePage:
			app.PaletteOpen.Set(false)
			app.Page.Set(it.pageID)
		case paletteCommand:
			app.PaletteOpen.Set(false)
			if cmd, ok := reg.Command(it.cmd.ID); ok {
				cmd.Run(app)
			}
		}
	}
	submit := func(key string) {
		q := query.Peek()
		if said.Pending(q) && (key == "" || strings.HasPrefix(key, "hit:") && said.State.Peek().Query != strings.TrimSpace(q)) {
			held = q
			return
		}
		if key == "" {
			return
		}
		for _, it := range paletteEntries(app, reg, q) {
			if it.key == key {
				pickItem(it)
				return
			}
		}
	}
	step := func(delta int) {
		items := selectable(paletteEntries(app, reg, query.Peek()))
		if len(items) == 0 {
			return
		}
		cur := chosen.Peek()
		idx := -1
		for i, it := range items {
			if it.key == cur {
				idx = i
				break
			}
		}
		if idx < 0 {
			idx = 0
			if delta < 0 {
				idx = len(items) - 1
			}
		} else {
			idx = (idx + delta) % len(items)
			if idx < 0 {
				idx += len(items)
			}
		}
		chosen.Set(items[idx].key)
		if listView != nil {
			listView.ScrollTo(idx, 0)
		}
	}
	sz := typeScale(app)
	size := ui.Current().Size()
	ui.DialogBase(app.PaletteOpen, func(backdrop, panel ui.Element) {
		backdrop.Style(
			s.Align(s.Center), s.Justify(s.Start), s.Padding(24),
			s.PaddingTop(func() float32 { return size.Peek().Height * 0.12 }),
			s.Background(s.RGBA(0, 0, 0, 0.4)),
		)
		panel.Label(func() string { return i18n.T("shell.cmdPalette") }).Style(
			s.Width(620), s.MaxWidth(s.Percent(100)), s.MaxHeight(s.Percent(76)),
			s.Padding(24), s.Gap(16), s.Radius(12),
			s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			s.Shadow(s.BoxShadow{Y: 12, Blur: 40, Color: s.RGBA(0, 0, 0, 0.25)}),
		)
		ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(8)).Children(func() {
			ui.Text(func() string { return i18n.T("shell.paletteSearch") }).Style(
				s.FontSize(sz.Display), s.FontWeight(s.Semibold), s.LineHeight(theme.BodyLineHeight), s.Grow(1), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			kit.IconButton(app, kit.IconButtonProps{Key: "palette-close", Icon: "close", Label: func() string { return i18n.T("shell.close") },
				OnClick: func() { app.PaletteOpen.Set(false) }})
		})
		ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
			var input *ui.TextInputElement
			inputBox := ui.Box().Style(s.Width(s.Fill)).Children(func() {
				input = ui.TextInput(query)
				input.Placeholder(func() string { return i18n.T("shell.paletteInput") }).
					OnSubmit(func() { submit(chosen.Peek()) }).
					Style(
						s.Width(s.Fill), s.Height(32), s.Padding(0, 8), s.Radius(0),
						s.Background(s.Transparent),
						s.BorderWidth(0, 0, 1, 0),
						s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
						s.Focused(s.BorderColor(s.Palette.Border)),
						s.FontSize(sz.Body), s.LineHeight(theme.BodyLineHeight),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
						s.PlaceholderColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				input.Label(func() string { return i18n.T("shell.paletteLabel") }).Key("palette-input")
				input.Role(ui.RoleComboBox).Focus()
				input.AutoComplete(ui.AutoCompleteList).HasPopup(ui.PopupListBox).Expanded(true)
			})
			inputBox.OnKey(func(k ui.KeyEvent) bool {
				if input != nil && input.Composing() {
					return false
				}
				if k.Mods != 0 {
					return false
				}
				switch k.Key {
				case ui.KeyDown:
					step(1)
				case ui.KeyUp:
					step(-1)
				case ui.KeyPageDown:
					step(8)
				case ui.KeyPageUp:
					step(-8)
				default:
					return false
				}
				return true
			})
			listView = ui.List(matches, func(it paletteItem) string { return it.key }, func(it paletteItem, row ui.ListRow) {
				if it.kind == paletteSection {
					row.Element().Label(it.title)
					top := float32(8)
					if it.first {
						top = 0
					}
					ui.Box().Style(s.Width(s.Fill), s.PaddingTop(top+4), s.PaddingBottom(2), s.PaddingLeft(8)).Children(func() {
						ui.Text(it.title).Style(
							s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						)
					})
					return
				}
				if it.kind == paletteNote {
					row.Element().Label(it.title)
					ui.Box().Style(s.Width(s.Fill), s.Padding(4, 8)).Children(func() {
						convsearch.Note(app, it.title, it.failed)
					})
					return
				}
				hovered := ui.NewSignal(false)
				row.Element().OnClick(func() { pickItem(it) }).Label(it.title)
				ui.Effect(func() {
					if row.Selected() {
						input.ActiveDescendant(row.Element())
					}
				})
				fill := s.Background(func() s.Color {
					if !row.Selected() && !hovered.Get() {
						return s.Transparent
					}
					pal := app.Palette.Get()
					return pal.Sidebar.Mix(pal.Ink, 0.07)
				})
				if it.kind == paletteHit {
					ui.Box().Style(s.Width(s.Fill), s.Radius(8), s.Padding(8), fill).OnHover(hovered.Set).Children(func() {
						convsearch.Row(app, it.hit, it.query, false)
					})
					return
				}
				ui.Row().Style(
					s.Width(s.Fill), s.Height(33), s.Radius(8), s.Padding(0, 8), s.Gap(12), s.Align(s.Center), fill,
				).OnHover(hovered.Set).Children(func() {
					ui.Text(it.title).Style(
						s.FontSize(sz.Body), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true), s.Shrink(1), s.MinWidth(0),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					)
					if it.subtitle != "" {
						ui.Text(it.subtitle).Style(
							s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true), s.Shrink(1), s.MinWidth(0),
							s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
						)
					}
					ui.Box().Style(s.Grow(1))
					if it.meta != "" {
						ui.Text(it.meta).Style(
							s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true), s.NoShrink(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						)
					}
					if it.kind == paletteTask && !it.archived {
						paletteStatusDots(app, it.status)
					}
					if it.shortcut != "" {
						ui.Text(it.shortcut).Style(
							s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.NoShrink(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						)
					}
				})
			}).Select(chosen).RowLabel(func(it paletteItem) string { return it.title }).
				EstimatedRowHeight(33).
				RowStyle(s.Of(s.Padding(0), s.Background(s.Transparent))).
				Label(func() string { return i18n.T("shell.paletteLabel") }).
				Style(s.MaxHeight(func() float32 { return sz.Body() * 34.2 }), s.MinHeight(0), s.Width(s.Fill), s.Padding(4, 0, 4, 0))
			listView.Scrollbars(false)
			listView.Children(func() {
				ui.Text(func() string { return i18n.T("shell.paletteEmpty") }).Role(ui.RoleStatus).Style(
					s.FontSize(sz.Body), s.LineHeight(theme.BodyLineHeight), s.Padding(4, 0),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			})
			input.Controls(listView.Element)
			listView.KeepFocus()
			ui.Effect(func() {
				if chosen.Get() == "" {
					input.ActiveDescendant(ui.Element{})
				}
			})
			ui.Text(func() string { return i18n.T("shell.paletteHint") }).Style(
				s.FontSize(sz.Body), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		})
	})
}
