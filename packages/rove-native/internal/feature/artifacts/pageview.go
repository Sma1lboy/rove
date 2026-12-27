package artifacts

import (
	"encoding/base64"
	"encoding/json"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/egoist/mygo"
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/editorui"
	"rove-native/internal/kit"
	"rove-native/internal/pagebundle"
	"rove-native/internal/pagebundle/sandbox"
	"rove-native/internal/state"
)

const (
	pagePollEvery = 2 * time.Second
	maxBlocked    = 20
	namesShown    = 3
)

type pageState struct {
	app    *state.App
	ctx    *ui.Context
	taskID string
	path   string

	rev     *ui.Signal[int]
	blocked *ui.Signal[[]string]

	loading    bool
	errTxt     string
	stale      bool
	bundle     *pagebundle.Bundle
	live       bool
	version    string
	size       int64
	scriptsOff bool

	page     *sandbox.Page
	noWindow bool
	lastDoc  string
	alive    bool
	timer    func()
	busy     bool
	seq      int

	readAt   time.Time
	taskSeen string
}

// stirred reports that the files beside the page may have changed: the task's
// changes moved, or its agent is working and the last read has aged, as
// rove-web rebundles.
func (st *pageState) stirred() bool {
	var seen string
	working := false
	for _, t := range st.app.Tasks.Peek() {
		if t.ID != st.taskID {
			continue
		}
		working = t.RowStatus != nil && (t.RowStatus.Kind == "busy" || t.RowStatus.Kind == "running")
		changes, _ := json.Marshal(t.Changes)
		seen = string(changes) + strconv.FormatBool(working)
		break
	}
	moved := st.taskSeen != "" && seen != st.taskSeen
	st.taskSeen = seen
	if moved {
		return true
	}
	if !working || st.bundle == nil {
		return false
	}
	every := max(pagePollEvery,
		time.Duration(st.bundle.Bytes/50)*time.Millisecond,
		time.Duration(st.bundle.Reads)*200*time.Millisecond)
	return time.Since(st.readAt) >= every
}

func pageBody(app *state.App, ctx *ui.Context, taskID, path string) {
	st := &pageState{
		app:     app,
		ctx:     ctx,
		taskID:  taskID,
		path:    path,
		rev:     ui.NewSignal(0),
		blocked: ui.NewSignalFunc([]string(nil), slices.Equal),
		loading: true,
		alive:   true,
	}
	st.mount()
	ui.OnCleanup(st.stop)
	ui.WatchFunc(app.RightPanel.Get, func(_, _ string) { st.wake() }, nil)
	ui.WatchFunc(app.Selected.Get, func(_, _ string) { st.wake() }, nil)
	ui.WatchFunc(func() bool { return app.Palette.Get().Dark }, func(_, _ bool) {
		if st.alive {
			st.bump()
		}
	}, nil)
	st.ctx.Post(func() {
		if st.alive {
			st.fetch(false)
			st.schedule()
		}
	})
	st.render()
}

func (st *pageState) key() string { return st.taskID + "\x00" + st.path }

func (st *pageState) mount() {
	win := mygo.CurrentWindow()
	if win == nil {
		st.noWindow = true
		return
	}
	page, err := sandbox.New(win, func(fn func()) { postToUI(st.app, fn) }, st.hear)
	if err != nil {
		st.noWindow = true
		return
	}
	st.page = page
}

func (st *pageState) hear(said sandbox.Said) {
	if !st.alive || said.Rove != "page" {
		return
	}
	if said.Refused || said.Missing {
		if !st.scriptsOff {
			st.scriptsOff, st.lastDoc = true, ""
			st.bump()
		}
		return
	}
	if said.Place != nil {
		places.set(st.key(), placeOf{scroll: said.Scroll, place: said.Place})
	}
	if said.Blocked != "" {
		st.addBlocked(said.Blocked)
	}
}

func (st *pageState) addBlocked(raw string) {
	low := strings.ToLower(raw)
	if !strings.HasPrefix(low, "http://") && !strings.HasPrefix(low, "https://") &&
		!strings.HasPrefix(low, "ws://") && !strings.HasPrefix(low, "wss://") {
		return
	}
	if len(raw) > 200 {
		raw = strings.ToValidUTF8(raw[:200], "")
	}
	cur := st.blocked.Peek()
	if len(cur) >= maxBlocked || slices.Contains(cur, raw) {
		return
	}
	st.blocked.Set(append(slices.Clone(cur), raw))
}

func (st *pageState) stop() {
	st.alive = false
	st.cancelTimer()
	st.seq++
	if st.page != nil {
		st.page.Close()
		st.page = nil
	}
}

func (st *pageState) bump() { st.rev.Update(func(v int) int { return v + 1 }) }

func (st *pageState) visible() bool {
	return st.app.RightPanel.Peek() == "files" && st.app.Selected.Peek() == st.taskID
}

func (st *pageState) cancelTimer() {
	if st.timer != nil {
		st.timer()
		st.timer = nil
	}
}

func (st *pageState) schedule() {
	if !st.alive || st.ctx == nil || st.timer != nil || !st.visible() {
		return
	}
	st.timer = st.ctx.After(pagePollEvery, st.tick)
}

func (st *pageState) wake() {
	if !st.alive {
		return
	}
	if !st.visible() {
		st.cancelTimer()
		return
	}
	st.schedule()
}

func (st *pageState) tick() {
	st.timer = nil
	if !st.alive || !st.visible() {
		return
	}
	st.fetch(false)
	st.schedule()
}

func (st *pageState) fetch(force bool) {
	if st.busy || !st.alive {
		return
	}
	st.busy = true
	st.seq++
	seq := st.seq
	prevVersion, prevSize := st.version, st.size
	if st.stirred() {
		prevVersion = "" // read it all again, without the probe
	}
	if st.bundle == nil || force {
		st.loading = st.bundle == nil
		st.errTxt = ""
		st.bump()
	}
	taskID, path := st.taskID, st.path
	done := func(apply func()) {
		postToUI(st.app, func() {
			if !st.alive || seq != st.seq {
				return
			}
			st.busy = false
			apply()
		})
	}
	goAsync(func() {
		if !force && prevVersion != "" {
			version, size, err := probeVersion(st.app, taskID, path)
			if err == nil && version == prevVersion && size == prevSize {
				done(func() {
					if st.stale {
						st.stale = false
						st.bump()
					}
				})
				return
			}
		}
		raw, err := readWholeFile(st.app, taskID, path)
		if err != nil {
			done(func() {
				st.loading = false
				if st.bundle != nil && !isFileError(err) {
					st.stale = true
				} else {
					st.errTxt, st.bundle, st.stale = readFailure(err), nil, false
				}
				st.bump()
			})
			return
		}
		data, err := base64.StdEncoding.DecodeString(raw.Base64)
		if err != nil {
			done(func() {
				st.loading = false
				st.errTxt = fill(trPeek("artifact.failed"), "error", err.Error())
				st.bump()
			})
			return
		}
		source := string(data)
		live := true
		if strings.HasSuffix(strings.ToLower(path), ".svg") {
			live = pagebundle.SvgIsLive(source)
			source = pagebundle.SvgPage(source)
		}
		reader := func(rel string) ([]byte, bool, int64, bool) {
			var reply struct {
				Size    int64  `json:"size"`
				Base64  string `json:"base64"`
				Outside bool   `json:"outside"`
			}
			if err := kit.Call(st.app, requestTimeout, "file.read", map[string]any{"taskId": taskID, "path": rel}, &reply); err != nil {
				return nil, false, 0, false
			}
			body, err := base64.StdEncoding.DecodeString(reply.Base64)
			if err != nil {
				return nil, reply.Outside, reply.Size, false
			}
			if reply.Size == 0 {
				reply.Size = int64(len(body))
			}
			return body, reply.Outside, reply.Size, true
		}
		bundle := pagebundle.BundlePage(source, path, reader)
		done(func() {
			st.loading = false
			st.bundle, st.live, st.readAt = bundle, live, time.Now()
			st.version, st.size = raw.Version, raw.Size
			st.errTxt, st.stale = "", false
			st.bump()
		})
	})
}

func (st *pageState) load() {
	if st.page == nil || st.bundle == nil {
		return
	}
	dark := st.app.Palette.Peek().Dark
	mode := "light"
	if dark {
		mode = "dark"
	}
	still := st.scriptsOff || !st.live
	policy := ""
	if still {
		policy = pagebundle.HTMLPolicy
	}
	doc := pagebundle.HTMLDocument(st.bundle.HTML, mode, policy)
	if doc == st.lastDoc {
		return
	}
	st.lastDoc = doc
	st.blocked.Set(nil)
	if still {
		st.page.Still(doc)
		return
	}
	kept := places.get(st.key())
	st.page.Show(sandbox.Doc{HTML: doc, Dark: dark, Scroll: kept.scroll, Place: kept.place})
}

func (st *pageState) retry() {
	st.busy = false
	st.fetch(true)
}

func (st *pageState) notLoaded() []string {
	var names []string
	var lists []string
	if st.bundle != nil {
		lists = st.bundle.NotLoaded
	}
	for _, ref := range append(slices.Clone(lists), st.blocked.Get()...) {
		ref = strings.TrimPrefix(ref, "./")
		if ref != "" && !slices.Contains(names, ref) {
			names = append(names, ref)
		}
	}
	return names
}

func (st *pageState) render() {
	app := st.app
	ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
		ui.Show(func() bool { st.rev.Get(); return st.stale }, func() {
			editorui.NoteLine(app, func() string { return tr("artifact.stale") })
		}, func() {})
		ui.Show(func() bool { st.rev.Get(); return st.scriptsOff }, func() {
			editorui.NoteLine(app, func() string { return tr("artifact.scriptsOff") })
		}, func() {})
		ui.Show(func() bool { st.rev.Get(); return len(st.notLoaded()) > 0 }, func() {
			editorui.NoteLine(app, func() string {
				st.rev.Get()
				list := st.notLoaded()
				files := strings.Join(list[:min(len(list), namesShown)], ", ")
				if rest := len(list) - namesShown; rest > 0 {
					files += " +" + itoa(rest)
				}
				return fill(tr("artifact.notLoaded"), "files", files)
			})
		}, func() {})
		ui.Show(func() bool { st.rev.Get(); return st.noWindow }, func() {
			editorui.PlaceholderLine(app, func() string { return tr("artifact.windowOnly") })
		}, func() {})
		ui.Show(func() bool { st.rev.Get(); return st.loading && st.bundle == nil }, func() {
			editorui.PendingRows(app, 6, 8, 12, 8, 12)
		}, func() {})
		ui.Show(func() bool { st.rev.Get(); return st.errTxt != "" }, func() {
			editorui.ErrorRow(app, func() string { st.rev.Get(); return st.errTxt }, func() { st.retry() }, "artifact-page-retry", 8, 12, 8, 12)
		}, func() {})
		ui.Show(func() bool { st.rev.Get(); return st.page != nil && st.bundle != nil }, func() {
			ui.WebView(st.page.View()).Style(s.Grow(1), s.Width(s.Fill), s.MinHeight(0))
		}, func() {})
		ui.Effect(func() {
			st.rev.Get()
			st.load()
		})
	})
}
