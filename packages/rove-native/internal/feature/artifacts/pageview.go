package artifacts

import (
	"encoding/base64"
	"net/url"
	"os"
	"slices"
	"strings"
	"time"

	"github.com/egoist/mygo"
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/kit"
	"rove-native/internal/pagebundle"
	"rove-native/internal/state"
)

const pagePollEvery = 2 * time.Second

type pageState struct {
	app    *state.App
	ctx    *ui.Context
	taskID string
	path   string

	rev     *ui.Signal[int]
	blocked *ui.Signal[[]string]

	loading bool
	errTxt  string
	stale   bool
	bundle  *pagebundle.Bundle
	source  string
	live    bool
	version string
	size    int64

	v        *mygo.WebView
	noWindow bool
	lastDoc  string
	docPath  string
	alive    bool
	timer    func()
	busy     bool
	seq      int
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
	st.mountWebView()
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

func (st *pageState) mountWebView() {
	win := mygo.CurrentWindow()
	if win == nil {
		st.noWindow = true
		return
	}
	v, err := win.NewWebView(mygo.WebViewOptions{
		Page: mygo.PageOptions{
			Untrusted:      true,
			TrustedOrigins: nil,
			Session:        mygo.NewEphemeralSession(),
			PreloadScript:  "",
			DevTools:       mygo.DevToolsDisabled,
		},
	})
	if err != nil {
		st.noWindow = true
		return
	}
	st.v = v
	p := v.Page()
	p.SetWindowOpenHandler(func(mygo.WindowOpenRequest) *mygo.WindowOptions { return nil })
	p.SetPermissionHandler(func(mygo.PermissionRequest) bool { return false })
	p.OnWillNavigate(func(e *mygo.NavigateEvent) {
		if strings.HasPrefix(strings.ToLower(e.URL), "about:") {
			return
		}
		e.PreventDefault()
		if e.UserInitiated {
			low := strings.ToLower(e.URL)
			if strings.HasPrefix(low, "http://") || strings.HasPrefix(low, "https://") || strings.HasPrefix(low, "ws://") || strings.HasPrefix(low, "wss://") {
				st.addBlocked(e.URL)
			}
		}
	})
}

func (st *pageState) addBlocked(raw string) {
	postToUI(st.app, func() {
		if !st.alive {
			return
		}
		clean := raw
		if u, err := url.Parse(raw); err == nil {
			clean = u.String()
		}
		if len(clean) > 200 {
			clean = clean[:200]
		}
		cur := st.blocked.Peek()
		if len(cur) >= 20 {
			return
		}
		for _, one := range cur {
			if one == clean {
				return
			}
		}
		st.blocked.Set(append(append([]string(nil), cur...), clean))
	})
}

func (st *pageState) stop() {
	st.alive = false
	st.cancelTimer()
	st.seq++
	if st.v != nil {
		st.v.Destroy()
		st.v = nil
	}
	if st.docPath != "" {
		_ = os.Remove(st.docPath)
		st.docPath = ""
	}
}

func (st *pageState) bump() { st.rev.Update(func(v int) int { return v + 1 }) }

func (st *pageState) visible() bool {
	if st.app.RightPanel.Peek() != "files" {
		return false
	}
	return st.app.Selected.Peek() == st.taskID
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
	if st.bundle == nil || force {
		st.loading = st.bundle == nil
		st.errTxt = ""
	}
	st.bump()
	taskID, path := st.taskID, st.path
	goAsync(func() {
		if !force && prevVersion != "" {
			version, size, err := probeVersion(st.app, taskID, path)
			if err == nil && version == prevVersion && size == prevSize {
				postToUI(st.app, func() {
					if !st.alive || seq != st.seq {
						return
					}
					st.busy = false
					st.bump()
				})
				return
			}
		}
		raw, err := readWholeFile(st.app, taskID, path)
		if err != nil {
			postToUI(st.app, func() {
				if !st.alive || seq != st.seq {
					return
				}
				st.busy = false
				st.loading = false
				if st.bundle != nil && !isFileError(err) {
					st.stale = true
				} else {
					st.errTxt = readFailure(err)
					st.bundle = nil
					st.stale = false
				}
				st.bump()
			})
			return
		}
		bytes, err := base64.StdEncoding.DecodeString(raw.Base64)
		if err != nil {
			postToUI(st.app, func() {
				if !st.alive || seq != st.seq {
					return
				}
				st.busy = false
				st.loading = false
				st.errTxt = fill(tr("artifact.failed"), "error", err.Error())
				st.bump()
			})
			return
		}
		source := string(bytes)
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
			if err := doRequest(st.app, "file.read", map[string]any{"taskId": taskID, "path": rel}, &reply); err != nil {
				return nil, false, 0, false
			}
			data, err := base64.StdEncoding.DecodeString(reply.Base64)
			if err != nil {
				return nil, reply.Outside, reply.Size, false
			}
			if reply.Size == 0 {
				reply.Size = int64(len(data))
			}
			return data, reply.Outside, reply.Size, true
		}
		bundle := pagebundle.BundlePage(source, path, reader)
		postToUI(st.app, func() {
			if !st.alive || seq != st.seq {
				return
			}
			st.busy = false
			st.loading = false
			st.bundle = bundle
			st.source = source
			st.live = live
			st.version = raw.Version
			st.size = raw.Size
			st.errTxt = ""
			st.stale = false
			st.bump()
		})
	})
}

func (st *pageState) document() string {
	if st.bundle == nil {
		return ""
	}
	mode := "light"
	if st.app.Palette.Peek().Dark {
		mode = "dark"
	}
	policy := pagebundle.LivePolicy
	if !st.live {
		policy = pagebundle.HTMLPolicy
	}
	return pagebundle.HTMLDocument(st.bundle.HTML, mode, policy)
}

func (st *pageState) loadHTML() {
	if st.v == nil || st.bundle == nil {
		return
	}
	doc := st.document()
	if doc == st.lastDoc {
		return
	}
	st.lastDoc = doc
	path := st.docPath
	if path == "" {
		f, err := os.CreateTemp("", "rove-artifact-page-*.html")
		if err != nil {
			return
		}
		path = f.Name()
		_ = f.Close()
		st.docPath = path
	}
	ui.AfterFrame(func() {
		if !st.alive || st.v == nil || st.lastDoc != doc {
			return
		}
		if err := os.WriteFile(path, []byte(doc), 0o600); err != nil {
			return
		}
		_ = st.v.Page().LoadFile(path)
	})
}

func (st *pageState) retry() {
	st.busy = false
	st.fetch(true)
}

func (st *pageState) render() {
	app := st.app
	sz := kit.Type(app)
	ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
		ui.Show(func() bool { st.rev.Get(); return st.stale }, func() {
			noteLine(app, func() string { return tr("artifact.stale") })
		}, func() {})
		ui.Show(func() bool {
			st.rev.Get()
			b := st.blocked.Get()
			return len(b) > 0
		}, func() {
			noteLine(app, func() string {
				st.rev.Get()
				list := st.blocked.Get()
				shown := list
				if len(shown) > 3 {
					shown = shown[:3]
				}
				files := strings.Join(shown, ", ")
				if rest := len(list) - 3; rest > 0 {
					files += " +" + itoa(rest)
				}
				return fill(tr("artifact.notLoaded"), "files", files)
			})
		}, func() {})
		ui.Show(func() bool { st.rev.Get(); return st.bundle != nil && len(st.bundle.NotLoaded) > 0 }, func() {
			noteLine(app, func() string {
				st.rev.Get()
				list := st.bundle.NotLoaded
				shown := list
				if len(shown) > 3 {
					shown = shown[:3]
				}
				files := strings.Join(shown, ", ")
				if rest := len(list) - 3; rest > 0 {
					files += " +" + itoa(rest)
				}
				return fill(tr("artifact.notLoaded"), "files", files)
			})
		}, func() {})
		ui.Show(func() bool {
			st.rev.Get()
			return st.v == nil && st.noWindow
		}, func() {
			placeholderLine(app, func() string { return tr("artifact.windowOnly") })
			ui.Show(func() bool { st.rev.Get(); return st.loading }, func() {
				pendingRows(app, 4, 8, 12, 8, 12)
			}, func() {})
			ui.Show(func() bool { st.rev.Get(); return st.errTxt != "" }, func() {
				errorRow(app, func() string { st.rev.Get(); return st.errTxt }, func() { st.retry() }, "artifact-page-retry", 8, 12, 8, 12)
			}, func() {})
		}, func() {
			ui.Show(func() bool { st.rev.Get(); return st.loading && st.bundle == nil }, func() {
				pendingRows(app, 6, 8, 12, 8, 12)
			}, func() {})
			ui.Show(func() bool { st.rev.Get(); return st.errTxt != "" }, func() {
				errorRow(app, func() string { st.rev.Get(); return st.errTxt }, func() { st.retry() }, "artifact-page-retry", 8, 12, 8, 12)
			}, func() {})
			ui.Show(func() bool { st.rev.Get(); return st.v != nil }, func() {
				ui.WebView(st.v).Style(s.Grow(1), s.Width(s.Fill), s.MinHeight(0))
			}, func() {})
		})
		ui.Effect(func() {
			st.rev.Get()
			if st.v != nil && st.bundle != nil {
				st.loadHTML()
			}
		})
	})
	_ = sz
}
