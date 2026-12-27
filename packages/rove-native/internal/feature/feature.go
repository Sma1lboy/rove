package feature

import (
	"encoding/json"
	"strings"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/state"
)

type View func(app *state.App, r *Registry)

type SidebarSlot struct {
	ID   string
	View View
}

type Page struct {
	ID       string
	Title    func() string
	Icon     string
	View     View
	Visible  func(app *state.App) bool
	Floating func(app *state.App) bool
}

func (p Page) VisibleFor(app *state.App) bool {
	return p.Visible == nil || p.Visible(app)
}

type Panel struct {
	// Bare panels draw their own expand and close buttons, so the shell adds no
	// title row.
	Bare  bool
	ID    string
	Title func() string
	Icon  string
	View  View
	// Wide, when it reads true, gives the panel half the room beside the
	// sidebar: it is showing a second column. It is a tracked read.
	Wide func(app *state.App) bool
	// Meter, when set, turns the panel's header button into a percent ring
	// while it has a reading. It is called as the button is made (to watch
	// what the reading depends on) and returns a tracked read.
	Meter func(app *state.App, r *Registry) func() (percent float64, label string, ok bool)
}

type ToolData struct {
	CallID   string
	Name     string
	Summary  string
	Input    json.RawMessage
	Output   string
	Failed   bool
	Declined bool
	Running  bool
	At       string
	Waiting  bool // running, but held on the user's answer
	Plain    bool // a recent step of the running turn, worded plainly
	Codex    bool // codex rows carry their edits and output
}

type ToolRenderer struct {
	Name string
	View func(app *state.App, t ToolData)
}

type Preview struct {
	ID    string
	Match func(path string) bool
	View  func(app *state.App, taskID, path string)
}

type FilesSection struct {
	ID   string
	View func(app *state.App, taskID string)
}

type Attachment struct {
	ID   string
	Name string
	Path string
	Kind string
}

// EngineSet is one engine choice; an empty model or effort is the engine's own default.
type EngineSet struct {
	Engine, Model, Effort string
}

// EnginePicker is the composer's engine, model and effort choice for a prompt
// outside the chat composer. Reads are tracked. UI thread.
type EnginePicker interface {
	// Reset starts a new form: want is what the source used, avoid a protocol
	// that must not be picked, machine where the engine would run.
	Reset(want EngineSet, avoid, machine string)
	// Refresh reloads the engines and keeps what was picked.
	Refresh()
	// Avoid changes the protocol that must not be picked, keeping a pick.
	Avoid(protocol string)
	Set() EngineSet
	Name() string
	Ready() bool
	Problem() string
	Cycle()
	Open()
	Chip(disabled func() bool)
	// Focus gives the chip the keyboard.
	Focus()
	// Keep remembers the model and effort used, for the next form.
	Keep()
}

type ComposerHandle struct {
	TaskID               func() string
	TabID                func() string
	Draft                func() string
	DraftFor             func(taskID string) string
	SetDraft             func(string)
	SetDraftFor          func(taskID, text string)
	DraftForTab          func(taskID, tabID string) string
	SetDraftForTab       func(taskID, tabID, text string)
	SendCaptured         func(taskID, tabID, text string, queued bool) bool
	SkipAsk              func() bool
	Insert               func(string)
	InsertFor            func(taskID, text string)
	InsertForTab         func(taskID, tabID, text string)
	Caret                func() int
	Select               func(start, end int)
	Focus                func()
	Composing            func() bool
	Send                 func(queued bool)
	Sending              func() bool
	AddAttachment        func(Attachment)
	AddAttachmentFor     func(taskID string, a Attachment)
	AddAttachmentForTab  func(taskID, tabID string, a Attachment)
	Attachments          func() []Attachment
	RemoveAttachment     func(id string)
	RemoveAttachmentsFor func(taskID string, ids []string)
	ClearAttachments     func()
}

type ComposerKey struct {
	Key   ui.Key
	Mods  ui.Modifiers
	Typed string
}

type ComposerControl struct {
	ID   string
	View func(app *state.App, h ComposerHandle)
	// Attach, unless nil, hears the composer card's events.
	Attach func(app *state.App, h ComposerHandle, card ui.Element)
	End    bool
}

type ComposerArea struct {
	ID   string
	View func(app *state.App, h ComposerHandle)
}

type ComposerPopup struct {
	ID   string
	View func(app *state.App, h ComposerHandle, anchor ui.Element)
}

type ComposerDrop struct {
	ID     string
	Handle func(app *state.App, h ComposerHandle, paths []string)
}

type ComposerKeyHook struct {
	ID     string
	Handle func(app *state.App, h ComposerHandle, k ComposerKey) bool
}

type SessionBanner struct {
	ID   string
	View func(app *state.App)
}

type Command struct {
	ID       string
	Title    func() string
	Keywords string
	Shortcut ui.KeyShortcut
	Bindings []string
	Live     func(app *state.App) bool
	Run      func(app *state.App)
	RunChord func(app *state.App, chord string)
}

type Registry struct {
	tabs          Tabs
	widgetsDialog WidgetsDialog
	TabDraft      func(app *state.App, taskID, tabID string) string
	SetTabDraft   func(app *state.App, taskID, tabID, text string)

	notesBar       NotesBar
	initialPage    string
	sidebar        []SidebarSlot
	pages          []Page
	panels         []Panel
	tools          []ToolRenderer
	previews       []Preview
	filesSecs      []FilesSection
	composerInsert func(taskID, text string, inline bool) bool
	openFile       func(app *state.App, taskID, rel string)
	openURL        func(app *state.App, taskID, url string) bool
	controls       []ComposerControl
	areas          []ComposerArea
	popups         []ComposerPopup
	drops          []ComposerDrop
	keyHooks       []ComposerKeyHook
	commands       []Command
	overlays       []View
	banners        []SessionBanner
	navRows        []func(*state.App) []NavRow
}

func (r *Registry) reserve(kind, id string, seen *map[string]bool) {
	if id == "" {
		panic("feature: empty " + kind + " id")
	}
	if *seen == nil {
		*seen = map[string]bool{}
	}
	if (*seen)[id] {
		panic("feature: duplicate " + kind + " id " + id)
	}
	(*seen)[id] = true
}

func (r *Registry) AddSidebar(id string, view View) {
	seen := map[string]bool{}
	for _, slot := range r.sidebar {
		seen[slot.ID] = true
	}
	r.reserve("sidebar", id, &seen)
	r.sidebar = append(r.sidebar, SidebarSlot{ID: id, View: view})
}

func (r *Registry) Sidebar() []SidebarSlot {
	return r.sidebar
}

// NavRow is a row a feature lists in the top nav, after the fixed entries and
// before Mods.
type NavRow struct {
	Key    string
	Label  string
	Mark   func() ui.Element
	Active func() bool
	Click  func()
}

// AddNavRows registers rows that change with feature state; rows is called
// inside a binding.
func (r *Registry) AddNavRows(rows func(*state.App) []NavRow) { r.navRows = append(r.navRows, rows) }

func (r *Registry) NavRows(app *state.App) []NavRow {
	var out []NavRow
	for _, rows := range r.navRows {
		out = append(out, rows(app)...)
	}
	return out
}

// Tabs is the workspace's tab selection, for features that act on the tab
// being looked at.
type Tabs struct {
	Current func(app *state.App, taskID string) string
	Select  func(app *state.App, taskID, tabID string)
}

func (r *Registry) SetTabs(t Tabs) { r.tabs = t }

func (r *Registry) CurrentTab(app *state.App, taskID string) string {
	if r.tabs.Current == nil {
		return ""
	}
	return r.tabs.Current(app, taskID)
}

func (r *Registry) SelectTab(app *state.App, taskID, tabID string) {
	if r.tabs.Select != nil {
		r.tabs.Select(app, taskID, tabID)
	}
}

// NotesBar draws the review notes of a file under its preview.
type NotesBar func(app *state.App, taskID, path string)

func (r *Registry) SetNotesBar(n NotesBar) { r.notesBar = n }

func (r *Registry) NotesBar(app *state.App, taskID, path string) {
	if r.notesBar != nil {
		r.notesBar(app, taskID, path)
	}
}

// WidgetsDialog draws the iPhone widget dialog of one mod while open is set.
type WidgetsDialog func(app *state.App, open *ui.Signal[bool], modID *ui.Signal[string])

func (r *Registry) SetWidgetsDialog(d WidgetsDialog) { r.widgetsDialog = d }

func (r *Registry) WidgetsDialog(app *state.App, open *ui.Signal[bool], modID *ui.Signal[string]) {
	if r.widgetsDialog != nil {
		r.widgetsDialog(app, open, modID)
	}
}

func (r *Registry) AddPage(p Page) {
	seen := map[string]bool{}
	for _, page := range r.pages {
		seen[page.ID] = true
	}
	r.reserve("page", p.ID, &seen)
	if p.View == nil {
		panic("feature: page " + p.ID + " has no view")
	}
	r.pages = append(r.pages, p)
}

func (r *Registry) Pages() []Page {
	return r.pages
}

func (r *Registry) DefaultPage() string {
	if len(r.pages) == 0 {
		return ""
	}
	return r.pages[0].ID
}

func (r *Registry) SetInitialPage(id string) {
	for _, page := range r.pages {
		if page.ID == id {
			r.initialPage = id
			return
		}
	}
	panic("feature: unknown initial page " + id)
}

func (r *Registry) InitialPage() string {
	return r.initialPage
}

func (r *Registry) Page(id string) (Page, bool) {
	for _, page := range r.pages {
		if page.ID == id {
			return page, true
		}
	}
	return Page{}, false
}

func (r *Registry) AddPanel(p Panel) {
	seen := map[string]bool{}
	for _, panel := range r.panels {
		seen[panel.ID] = true
	}
	r.reserve("panel", p.ID, &seen)
	if p.View == nil {
		panic("feature: panel " + p.ID + " has no view")
	}
	r.panels = append(r.panels, p)
}

func (r *Registry) Panels() []Panel {
	return r.panels
}

func (r *Registry) Panel(id string) (Panel, bool) {
	for _, panel := range r.panels {
		if panel.ID == id {
			return panel, true
		}
	}
	return Panel{}, false
}

func (r *Registry) AddTool(t ToolRenderer) {
	seen := map[string]bool{}
	for _, tool := range r.tools {
		seen[tool.Name] = true
	}
	r.reserve("tool", t.Name, &seen)
	if t.View == nil {
		panic("feature: tool " + t.Name + " has no view")
	}
	r.tools = append(r.tools, t)
}

func (r *Registry) Tools() []ToolRenderer {
	return r.tools
}

func (r *Registry) Tool(name string) (ToolRenderer, bool) {
	for _, tool := range r.tools {
		if tool.Name == name {
			return tool, true
		}
	}
	for _, tool := range r.tools {
		if strings.HasSuffix(tool.Name, "__") && strings.HasPrefix(name, tool.Name) {
			return tool, true
		}
	}
	for _, tool := range r.tools {
		if tool.Name == "*" {
			return tool, true
		}
	}
	return ToolRenderer{}, false
}

func (r *Registry) AddPreview(p Preview) {
	seen := map[string]bool{}
	for _, existing := range r.previews {
		seen[existing.ID] = true
	}
	r.reserve("preview", p.ID, &seen)
	if p.Match == nil || p.View == nil {
		panic("feature: preview " + p.ID + " has no match or view")
	}
	r.previews = append(r.previews, p)
}

func (r *Registry) Previews() []Preview {
	return r.previews
}

func (r *Registry) PreviewFor(path string) (Preview, bool) {
	for _, p := range r.previews {
		if p.Match != nil && p.Match(path) {
			return p, true
		}
	}
	return Preview{}, false
}

func (r *Registry) AddFilesSection(s FilesSection) {
	seen := map[string]bool{}
	for _, existing := range r.filesSecs {
		seen[existing.ID] = true
	}
	r.reserve("files section", s.ID, &seen)
	if s.View == nil {
		panic("feature: files section " + s.ID + " has no view")
	}
	r.filesSecs = append(r.filesSecs, s)
}

func (r *Registry) FilesSections() []FilesSection {
	return r.filesSecs
}

func (r *Registry) SetComposerInserter(fn func(taskID, text string, inline bool) bool) {
	r.composerInsert = fn
}

func (r *Registry) InsertComposerFor(taskID, text string, inline bool) bool {
	if r.composerInsert == nil {
		return false
	}
	return r.composerInsert(taskID, text, inline)
}

// SetFileOpener lets the file viewer's owner take OpenFile.
func (r *Registry) SetFileOpener(fn func(app *state.App, taskID, rel string)) { r.openFile = fn }

// OpenFile shows a task's file in the app; false when nothing can.
func (r *Registry) OpenFile(app *state.App, taskID, rel string) bool {
	if r.openFile == nil {
		return false
	}
	r.openFile(app, taskID, rel)
	return true
}

// SetURLOpener lets the browser panel take OpenURL.
func (r *Registry) SetURLOpener(fn func(app *state.App, taskID, url string) bool) { r.openURL = fn }

// OpenURL shows a page in a task's browser panel; false when it cannot.
func (r *Registry) OpenURL(app *state.App, taskID, url string) bool {
	return r.openURL != nil && r.openURL(app, taskID, url)
}

func (r *Registry) AddComposerControl(c ComposerControl) {
	seen := map[string]bool{}
	for _, control := range r.controls {
		seen[control.ID] = true
	}
	r.reserve("composer control", c.ID, &seen)
	if c.View == nil {
		panic("feature: composer control " + c.ID + " has no view")
	}
	r.controls = append(r.controls, c)
}

func (r *Registry) ComposerControls() []ComposerControl {
	return r.controls
}

func (r *Registry) AddComposerArea(a ComposerArea) {
	seen := map[string]bool{}
	for _, area := range r.areas {
		seen[area.ID] = true
	}
	r.reserve("composer area", a.ID, &seen)
	if a.View == nil {
		panic("feature: composer area " + a.ID + " has no view")
	}
	r.areas = append(r.areas, a)
}

func (r *Registry) ComposerAreas() []ComposerArea {
	return r.areas
}

func (r *Registry) AddComposerPopup(p ComposerPopup) {
	seen := map[string]bool{}
	for _, popup := range r.popups {
		seen[popup.ID] = true
	}
	r.reserve("composer popup", p.ID, &seen)
	if p.View == nil {
		panic("feature: composer popup " + p.ID + " has no view")
	}
	r.popups = append(r.popups, p)
}

func (r *Registry) ComposerPopups() []ComposerPopup {
	return r.popups
}

func (r *Registry) AddComposerDrop(d ComposerDrop) {
	seen := map[string]bool{}
	for _, drop := range r.drops {
		seen[drop.ID] = true
	}
	r.reserve("composer drop", d.ID, &seen)
	if d.Handle == nil {
		panic("feature: composer drop " + d.ID + " has no handler")
	}
	r.drops = append(r.drops, d)
}

func (r *Registry) ComposerDrops() []ComposerDrop {
	return r.drops
}

func (r *Registry) AddComposerKeyHook(h ComposerKeyHook) {
	seen := map[string]bool{}
	for _, hook := range r.keyHooks {
		seen[hook.ID] = true
	}
	r.reserve("composer key hook", h.ID, &seen)
	if h.Handle == nil {
		panic("feature: composer key hook " + h.ID + " has no handler")
	}
	r.keyHooks = append(r.keyHooks, h)
}

func (r *Registry) ComposerKeyHooks() []ComposerKeyHook {
	return r.keyHooks
}

func (r *Registry) AddCommand(c Command) {
	seen := map[string]bool{}
	for _, command := range r.commands {
		seen[command.ID] = true
	}
	r.reserve("command", c.ID, &seen)
	if c.Run == nil && c.RunChord == nil {
		panic("feature: command " + c.ID + " has no run function")
	}
	r.commands = append(r.commands, c)
}

func (r *Registry) Commands() []Command {
	return r.commands
}

func (r *Registry) Command(id string) (Command, bool) {
	for _, command := range r.commands {
		if command.ID == id {
			return command, true
		}
	}
	return Command{}, false
}

func (r *Registry) AddSessionBanner(b SessionBanner) {
	seen := map[string]bool{}
	for _, banner := range r.banners {
		seen[banner.ID] = true
	}
	r.reserve("session banner", b.ID, &seen)
	if b.View == nil {
		panic("feature: session banner " + b.ID + " has no view")
	}
	r.banners = append(r.banners, b)
}

func (r *Registry) SessionBanners() []SessionBanner {
	return r.banners
}

// AddOverlay registers a view drawn once above the whole window, whether or not
// the sidebar is open: dialogs that no page owns.
func (r *Registry) AddOverlay(v View) {
	r.overlays = append(r.overlays, v)
}

func (r *Registry) Overlays() []View {
	return r.overlays
}
