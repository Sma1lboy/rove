package keys

import (
	"encoding/json"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/kit"
	"rove-native/internal/state"
)

type Surface string

const (
	SurfaceNone      Surface = ""
	SurfaceSidebar   Surface = "sidebar"
	SurfaceWorkspace Surface = "workspace"
	SurfaceFiles     Surface = "files"
	SurfaceTerminal  Surface = "terminal"
)

type Row struct {
	Binding
	Keys       []string
	PrefixKeys []string
}

type PrefixConfig struct {
	FirstStrokes []string
	TimeoutMs    int
}

type ModChord struct {
	Chord  string
	Kind   string
	Target string
}

type HudEntry struct {
	ID     int
	Stroke string
	Action string
}

const (
	hudTTL     = 4 * time.Second
	hudEntries = 3
	guideDelay = 180 * time.Millisecond
	holdDelay  = 400 * time.Millisecond
)

type Snapshot struct {
	Rev      int
	Rows     []Row
	ByID     map[string]Row
	Prefix   PrefixConfig
	Mods     []ModChord
	Warnings []string
}

type wireRow struct {
	ID         string    `json:"id"`
	Keys       []string  `json:"keys"`
	PrefixKeys *[]string `json:"prefixKeys"`
	Hint       *struct {
		Keys string `json:"keys"`
	} `json:"hint"`
}

type wirePrefix struct {
	Key          json.RawMessage `json:"key"`
	FirstStrokes []string        `json:"firstStrokes"`
	TimeoutMs    float64         `json:"timeoutMs"`
}

type wireData struct {
	Rows     []wireRow  `json:"rows"`
	Prefix   wirePrefix `json:"prefix"`
	Mods     []ModChord `json:"mods"`
	Warnings []string   `json:"warnings"`
}

type Store struct {
	touched   bool
	app       *state.App
	snap      *ui.Signal[*Snapshot]
	armed     *ui.Signal[bool]
	guide     *ui.Signal[bool]
	held      *ui.Signal[bool]
	surface   *ui.Signal[Surface]
	composing *ui.Signal[bool]
	entries   *ui.Signal[[]HudEntry]

	ctx     *ui.Context
	mu      sync.Mutex
	gen     int
	timeout func()
	guideT  func()
	holdT   func()
	rev     int
	entry   int
	loading bool
	pending bool
}

var (
	storesMu sync.Mutex
	stores   = map[*state.App]*Store{}
)

func Init(app *state.App) *Store {
	storesMu.Lock()
	if existing := stores[app]; existing != nil {
		storesMu.Unlock()
		return existing
	}
	defaultSnap := resolveSnapshot(wireData{}, 1)
	store := &Store{
		app:       app,
		snap:      ui.NewSignal[*Snapshot](defaultSnap),
		armed:     ui.NewSignal(false),
		guide:     ui.NewSignal(false),
		held:      ui.NewSignal(false),
		surface:   ui.NewSignal(SurfaceWorkspace),
		composing: ui.NewSignal(false),
		entries:   ui.NewSignalFunc([]HudEntry(nil), slices.Equal),
		rev:       1,
	}
	stores[app] = store
	storesMu.Unlock()
	app.Client.OnOpen(func() { store.Reload() })
	return store
}

func For(app *state.App) *Store {
	storesMu.Lock()
	defer storesMu.Unlock()
	return stores[app]
}

func Drop(app *state.App) {
	storesMu.Lock()
	if store := stores[app]; store != nil {
		store.Disarm()
		store.ReleaseHold()
		delete(stores, app)
	}
	storesMu.Unlock()
	trackMu.Lock()
	delete(tracked, app)
	trackMu.Unlock()
	clearFocus(app)
}

func Reload(app *state.App) {
	store := For(app)
	if store == nil {
		return
	}
	store.Reload()
}

func (s *Store) Reload() {
	s.mu.Lock()
	if s.loading {
		s.pending = true
		s.mu.Unlock()
		return
	}
	s.loading = true
	s.mu.Unlock()
	go s.loadLoop()
}

func (s *Store) loadLoop() {
	for {
		var data wireData
		err := kit.Call(s.app, 15*time.Second, "keybindings.get", nil, &data)
		if err == nil {
			s.mu.Lock()
			s.rev++
			rev := s.rev
			s.mu.Unlock()
			snap := resolveSnapshot(data, rev)
			s.app.Post(func() { s.snap.Set(snap) })
		}
		s.mu.Lock()
		if !s.pending {
			s.loading = false
			s.mu.Unlock()
			return
		}
		s.pending = false
		s.mu.Unlock()
	}
}

func (s *Store) Attach(c *ui.Context) {
	s.mu.Lock()
	s.ctx = c
	s.mu.Unlock()
}

func (s *Store) Snapshot() *Snapshot                { return s.snap.Peek() }
func (s *Store) SnapSignal() *ui.Signal[*Snapshot]  { return s.snap }
func (s *Store) Armed() bool                        { return s.armed.Peek() }
func (s *Store) ArmedSignal() *ui.Signal[bool]      { return s.armed }
func (s *Store) Guide() bool                        { return s.guide.Peek() }
func (s *Store) GuideSignal() *ui.Signal[bool]      { return s.guide }
func (s *Store) Held() bool                         { return s.held.Peek() }
func (s *Store) HeldSignal() *ui.Signal[bool]       { return s.held }
func (s *Store) Surface() Surface                   { return s.surface.Peek() }
func (s *Store) SurfaceSignal() *ui.Signal[Surface] { return s.surface }
func (s *Store) Composing() bool                    { return s.composing.Peek() }

func (s *Store) Entries() *ui.Signal[[]HudEntry] { return s.entries }

func (s *Store) pushEntry(stroke, action string) {
	s.entry++
	id := s.entry
	next := append(slices.Clone(s.entries.Peek()), HudEntry{ID: id, Stroke: stroke, Action: action})
	s.entries.Set(next[max(len(next)-hudEntries, 0):])
	s.after(hudTTL, func() {
		s.entries.Set(slices.DeleteFunc(slices.Clone(s.entries.Peek()), func(e HudEntry) bool { return e.ID == id }))
	})
}

func (s *Store) SetComposing(on bool) {
	if s.composing.Peek() != on {
		s.composing.Set(on)
	}
}

func (s *Store) SetSurface(surface Surface) {
	s.touched = true
	if s.surface.Peek() != surface {
		s.surface.Set(surface)
	}
}

func (s *Store) Row(id string) (Row, bool) {
	snap := s.Snapshot()
	if snap == nil {
		return Row{}, false
	}
	row, ok := snap.ByID[id]
	return row, ok
}

func (s *Store) ShortcutText(id string) string {
	row, ok := s.Row(id)
	if !ok {
		return ""
	}
	snap := s.Snapshot()
	if len(row.Keys) > 0 {
		return FormatChord(row.Keys[0])
	}
	if len(row.PrefixKeys) > 0 && len(snap.Prefix.FirstStrokes) > 0 {
		return FormatPrefixChord(snap.Prefix.FirstStrokes[0], row.PrefixKeys[0])
	}
	return ""
}

func (s *Store) after(d time.Duration, fn func()) func() {
	if s.ctx != nil {
		return s.ctx.After(d, fn)
	}
	timer := time.AfterFunc(d, func() { s.app.Post(fn) })
	return func() { timer.Stop() }
}

func (s *Store) Arm() {
	if len(s.Snapshot().Prefix.FirstStrokes) == 0 {
		return
	}
	s.mu.Lock()
	s.gen++
	gen := s.gen
	if s.timeout != nil {
		s.timeout()
	}
	if s.guideT != nil {
		s.guideT()
	}
	timeout := time.Duration(s.Snapshot().Prefix.TimeoutMs) * time.Millisecond
	s.timeout = s.after(timeout, func() {
		s.mu.Lock()
		still := s.gen == gen
		s.mu.Unlock()
		if still {
			s.Disarm()
		}
	})
	s.guideT = s.after(guideDelay, func() {
		s.mu.Lock()
		still := s.gen == gen
		s.mu.Unlock()
		if still && s.armed.Peek() {
			s.guide.Set(true)
		}
	})
	s.mu.Unlock()
	s.armed.Set(true)
}

func (s *Store) Disarm() {
	s.mu.Lock()
	s.gen++
	if s.timeout != nil {
		s.timeout()
		s.timeout = nil
	}
	if s.guideT != nil {
		s.guideT()
		s.guideT = nil
	}
	s.mu.Unlock()
	s.armed.Set(false)
	s.guide.Set(false)
}

func (s *Store) HoldDown() {
	if s.held.Peek() || s.app.PaletteOpen.Peek() || s.app.HelpOpen.Peek() {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.holdT != nil {
		return
	}
	s.holdT = s.after(holdDelay, func() {
		if s.app.PaletteOpen.Peek() || s.app.HelpOpen.Peek() {
			return
		}
		s.Disarm()
		s.held.Set(true)
	})
}

func (s *Store) ReleaseHold() {
	s.mu.Lock()
	if s.holdT != nil {
		s.holdT()
		s.holdT = nil
	}
	s.mu.Unlock()
	if s.held.Peek() {
		s.held.Set(false)
	}
}

func (s *Store) CancelHold() { s.ReleaseHold() }

func defaultRows() []Row {
	rows := make([]Row, 0, len(DefaultBindings))
	for _, binding := range DefaultBindings {
		keys := macDesktopKeys(binding.ID, normalizeChords(binding.Keys))
		binding.Hint = macDesktopHint(binding.ID, binding.Hint)
		rows = append(rows, Row{
			Binding:    binding,
			Keys:       append([]string{}, keys...),
			PrefixKeys: normalizeChords(binding.PrefixKeys),
		})
	}
	return rows
}

func DefaultRow(id string) (Row, bool) {
	for _, row := range defaultRows() {
		if row.ID == id {
			return row, true
		}
	}
	return Row{}, false
}

func sharedRow(id string) (Binding, bool) {
	for _, binding := range DefaultBindings {
		if binding.ID == id {
			return binding, true
		}
	}
	return Binding{}, false
}

func normalizeChords(chords []string) []string {
	out := make([]string, 0, len(chords))
	for _, chord := range chords {
		if normalized := NormalizeChord(chord); normalized != "" {
			out = append(out, normalized)
		}
	}
	return out
}

func macDesktopChordsList(chords []string) []string {
	out := make([]string, 0, len(chords))
	for _, chord := range chords {
		if mapped := macDesktopChord(chord); mapped != "" {
			out = append(out, mapped)
		}
	}
	return out
}

func resolveSnapshot(data wireData, rev int) *Snapshot {
	rows := defaultRows()
	index := make(map[string]int, len(rows))
	for i, row := range rows {
		index[row.ID] = i
	}
	for _, over := range data.Rows {
		at, ok := index[over.ID]
		if !ok {
			continue
		}
		row := rows[at]
		base, _ := sharedRow(over.ID)
		if over.Keys != nil {
			normalized := normalizeChords(over.Keys)
			if slices.Equal(normalized, normalizeChords(base.Keys)) {
				row.Keys = macDesktopKeys(over.ID, normalizeChords(base.Keys))
			} else {
				row.Keys = macDesktopChordsList(normalized)
			}
		}
		hint := ""
		if over.Hint != nil {
			hint = over.Hint.Keys
		}
		row.Hint = macDesktopChord(hint)
		if hint == base.Hint {
			row.Hint = macDesktopHint(over.ID, hint)
		} else if strings.Contains(hint, " ") {
			row.Hint = hint
		}
		if over.PrefixKeys != nil {
			row.PrefixKeys = normalizeChords(*over.PrefixKeys)
		}
		rows[at] = row
	}
	prefix := PrefixConfig{TimeoutMs: 5000}
	if data.Prefix.TimeoutMs >= 100 && data.Prefix.TimeoutMs <= 10000 {
		prefix.TimeoutMs = int(data.Prefix.TimeoutMs)
	}
	if len(data.Prefix.FirstStrokes) > 0 {
		for _, stroke := range data.Prefix.FirstStrokes {
			if normalized := NormalizeChord(stroke); normalized != "" {
				prefix.FirstStrokes = append(prefix.FirstStrokes, normalized)
			}
		}
	} else if len(data.Prefix.Key) == 0 {
		prefix.FirstStrokes = []string{"ctrl+a"}
	}
	mods := make([]ModChord, 0, len(data.Mods))
	for _, mod := range data.Mods {
		chord := NormalizeChord(mod.Chord)
		if chord == "" || (mod.Kind != "pane" && mod.Kind != "action") || mod.Target == "" {
			continue
		}
		mods = append(mods, ModChord{Chord: chord, Kind: mod.Kind, Target: mod.Target})
	}
	byID := make(map[string]Row, len(rows))
	for _, row := range rows {
		byID[row.ID] = row
	}
	return &Snapshot{
		Rev:      rev,
		Rows:     rows,
		ByID:     byID,
		Prefix:   prefix,
		Mods:     mods,
		Warnings: append([]string{}, data.Warnings...),
	}
}

// Touched reports that some surface has had focus, as rove-web's palette needs
// before it ranks that surface's commands first.
func (s *Store) Touched() bool { return s.touched }
