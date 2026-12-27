package composer

import (
	"context"
	"encoding/json"
	"slices"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

type wireModeError struct {
	Mode    string  `json:"mode"`
	Message string  `json:"message"`
	At      float64 `json:"at"`
}

type wireLive struct {
	Engine      string         `json:"engine"`
	Working     bool           `json:"working"`
	Mode        *string        `json:"mode"`
	Modes       []string       `json:"modes"`
	LockedModes []string       `json:"lockedModes"`
	ModeError   *wireModeError `json:"modeError"`
}

type liveInfo struct {
	Loaded     bool
	Present    bool
	Mode       string
	Modes      []string
	Locked     []string
	ErrMode    string
	ErrMessage string
	ErrAt      float64
	Working    bool
}

func liveInfoEqual(a, b liveInfo) bool {
	return a.Loaded == b.Loaded && a.Present == b.Present && a.Mode == b.Mode &&
		a.ErrMode == b.ErrMode && a.ErrMessage == b.ErrMessage && a.ErrAt == b.ErrAt &&
		a.Working == b.Working && slices.Equal(a.Modes, b.Modes) && slices.Equal(a.Locked, b.Locked)
}

func liveInfoOf(live *wireLive) liveInfo {
	info := liveInfo{Loaded: true, Present: live != nil}
	if live == nil {
		return info
	}
	if live.Mode != nil {
		info.Mode = *live.Mode
	}
	info.Modes = slices.Clone(live.Modes)
	info.Locked = slices.Clone(live.LockedModes)
	if live.ModeError != nil {
		info.ErrMode = live.ModeError.Mode
		info.ErrMessage = live.ModeError.Message
		info.ErrAt = live.ModeError.At
	}
	info.Working = live.Working
	return info
}

func modeName(mode string) string {
	switch mode {
	case "default":
		return "ask"
	case "acceptEdits":
		return "acceptEdits"
	case "plan":
		return "plan"
	case "auto":
		return "auto"
	case "bypassPermissions":
		return "bypass"
	}
	return mode
}

func modeLabel(name string) string {
	return i18n.T("composer.mode." + name)
}

func modeNote(name string) string {
	return i18n.T("composer.modeNote." + name)
}

func modeIconSVG(name string) *ui.SVG {
	switch name {
	case "ask":
		return handStopSVG
	case "acceptEdits":
		return pencilCheckSVG
	case "plan":
		return listCheckSVG
	case "auto":
		return boltSVG
	case "bypass":
		return shieldOffSVG
	}
	return handStopSVG
}

func (sc *composerState) applyLive(taskID, tab string, live *wireLive, at float64) {
	if taskID == "" || tab != sc.tab() || taskID != sc.taskID {
		return
	}
	info := liveInfoOf(live)
	if want := sc.modeWant.Peek(); want != "" {
		if info.Mode == want {
			sc.modeWantSeq++
			sc.modeWant.Set("")
		} else if info.ErrMode != "" && info.ErrAt != sc.modeWantSince {
			if real := modeName(info.Mode); real != "" {
				sc.modeWantSeq++
				sc.modeWant.Set("")
				msg := strings.ReplaceAll(i18n.T("composer.modeFailed"), "{mode}", modeLabel(real))
				sc.toastError(strings.ReplaceAll(msg, "{reason}", info.ErrMessage))
			}
		}
	}
	sc.liveSig.Set(info)
	sc.reconcileStopping()
}

func (sc *composerState) subscribeLive(taskID string) {
	sc.liveSubSeq++
	seq := sc.liveSubSeq
	prev, prevTab := sc.liveTask, sc.liveTab
	tab := sc.tab()
	sc.liveTask, sc.liveTab = taskID, tab
	if prev != "" && (prev != taskID || prevTab != tab) {
		old := prev
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			var out json.RawMessage
			_ = sc.do(ctx, "live.unsubscribe", map[string]any{"taskId": old, "tabId": prevTab}, &out)
		}()
	}
	if taskID == "" || !sc.app.IsOpen() {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply struct {
			Live *wireLive `json:"live"`
			At   float64   `json:"at"`
		}
		if err := sc.do(ctx, "live.subscribe", map[string]any{"taskId": taskID, "tabId": tab}, &reply); err != nil {
			return
		}
		sc.dispatch(func() {
			if seq != sc.liveSubSeq || sc.taskID != taskID {
				return
			}
			sc.applyLive(taskID, tab, reply.Live, reply.At)
		})
	}()
}

func (sc *composerState) modeOptions() []string {
	info := sc.liveSig.Peek()
	if len(info.Modes) > 0 {
		return info.Modes
	}
	if info.Mode != "" {
		return []string{info.Mode}
	}
	return nil
}

func (sc *composerState) modeDisplay() string {
	info := sc.liveSig.Get()
	if info.Mode == "" {
		return ""
	}
	if want := sc.modeWant.Get(); want != "" {
		return modeName(want)
	}
	return modeName(info.Mode)
}

func (sc *composerState) pickMode(h feature.ComposerHandle, modeID string) {
	info := sc.liveSig.Peek()
	if modeID == "" || info.Mode == "" {
		return
	}
	if modeID != info.Mode && slices.Contains(info.Locked, modeID) {
		return
	}
	current := sc.modeWant.Peek()
	if current == "" {
		current = info.Mode
	}
	if modeID == current {
		return
	}
	taskID := h.TaskID()
	if taskID == "" {
		return
	}
	sc.modeWantSince = info.ErrAt
	sc.modeWantSeq++
	seq := sc.modeWantSeq
	sc.modeWant.Set(modeID)
	tab := sc.tab()
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		var out json.RawMessage
		err := sc.do(ctx, "live.control", map[string]any{"taskId": taskID, "tabId": tab, "op": "mode", "mode": modeID}, &out)
		if err == nil {
			return
		}
		sc.dispatch(func() {
			if seq != sc.modeWantSeq {
				return
			}
			sc.modeWant.Set("")
			sc.toastError(kit.ErrorText(err))
		})
	}()
	wait := sc.modeWait
	if wait <= 0 {
		wait = 6 * time.Second
	}
	time.AfterFunc(wait, func() {
		sc.dispatch(func() {
			if seq != sc.modeWantSeq || sc.modeWant.Peek() != modeID {
				return
			}
			sc.modeWant.Set("")
			if real := sc.liveSig.Peek().Mode; real != "" {
				msg := strings.ReplaceAll(i18n.T("composer.modeNoReply"), "{mode}", modeLabel(modeName(real)))
				sc.toastError(msg)
			}
		})
	})
}

func modeChip(app *state.App, h feature.ComposerHandle) {
	sc := stateOf(app)
	sc.bind(h)
	screenModeChip(app, sc, h)
	ui.Show(func() bool {
		info := sc.liveSig.Get()
		return info.Present && info.Mode != ""
	}, func() {
		active := func() bool { return sc.modeOpen.Get() }
		display := func() string { return sc.modeDisplay() }
		label := func() string {
			return strings.ReplaceAll(i18n.T("composer.modeSwitch"), "{mode}", modeLabel(display()))
		}
		btn := ui.Button("").Key("composer-mode").Label(label).Tooltip(label).
			KeepFocus().
			OnClick(func() {
				if sc.modeOpen.Peek() {
					sc.modeOpen.Set(false)
					return
				}
				info := sc.liveSig.Peek()
				options := sc.modeOptions()
				if len(options) == 0 {
					return
				}
				cur := sc.modeWant.Peek()
				if cur == "" {
					cur = info.Mode
				}
				at := 0
				for i, m := range options {
					if m == cur {
						at = i
						break
					}
				}
				sc.closeMenus()
				sc.modeCursor.Set(at)
				sc.modeOpen.Set(true)
			}).
			Style(iconToolStyle(app), s.Background(func() s.Color {
				if active() {
					return app.Palette.Get().Hover
				}
				return s.Transparent
			})).Children(func() {
			ui.Show(func() bool { return sc.modeOpen.Get() }, func() {
				ui.Icon(modeIconSVG(sc.modeDisplay())).Style(
					s.Width(16), s.Height(16),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
			}, func() {
				for _, name := range []string{"ask", "acceptEdits", "plan", "auto", "bypass"} {
					n := name
					ui.Show(func() bool { return display() == n }, func() {
						ui.Icon(modeIconSVG(n)).Style(
							s.Width(16), s.Height(16),
							s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						)
					}, func() {})
				}
			})
		})
		ui.PopoverBase(btn, sc.modeOpen, func(panel ui.Element) {
			popoverPanel(app, panel)
			ui.Text(func() string { return i18n.T("composer.modeHeading") }).Style(popoverHeadingStyle(app))
			ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(340)).Children(func() {
				ui.Column().Style(s.Width(s.Fill), s.Gap(2)).Children(func() {
					info := sc.liveSig.Peek()
					options := sc.modeOptions()
					cur := sc.modeWant.Peek()
					if cur == "" {
						cur = info.Mode
					}
					for i, id := range options {
						modeID, idx := id, i
						name := modeName(modeID)
						locked := modeID != info.Mode && slices.Contains(info.Locked, modeID)
						modeOptionRow(app, sc, func() bool { return modeID == cur }, func() bool { return sc.modeCursor.Get() == idx }, name, locked, func() {
							sc.modeOpen.Set(false)
							sc.pickMode(h, modeID)
						}, func() { sc.modeCursor.Set(idx) })
					}
				})
			})
		}, ui.Placement{Side: ui.SideTop, Align: s.Start, Offset: 6})
	}, func() {})
}

func modeOptionRow(app *state.App, sc *composerState, selected, cursor func() bool, name string, locked bool, onPick, onHover func()) {
	el := ui.Column().Key("composer-mode-option:" + name).Label(modeLabel(name)).KeepFocus().
		OnPointer(func(ev ui.PointerEvent) {
			if ev.Kind == ui.PointerMove {
				onHover()
			}
		})
	el = el.Focusable().Role(ui.RoleButton).Disabled(locked).OnClick(func() {
		if !locked {
			onPick()
		}
	}).OnKey(func(ev ui.KeyEvent) bool {
		if locked {
			return false
		}
		if ev.Mods == 0 && (ev.Key == ui.KeyEnter || ev.Key == ui.KeySpace) {
			onPick()
			return true
		}
		return false
	})
	el.Style(
		s.Width(s.Fill), s.Padding(6, 12), s.Gap(2), s.Radius(8),
		s.Background(func() s.Color {
			if selected() {
				return app.Palette.Get().Menu
			}
			if cursor() {
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
		s.Dynamic(func() s.Attr {
			if locked {
				return s.Cursor(s.CursorDefault)
			}
			return s.Cursor(s.CursorPointer)
		}),
		s.Opacity(func() float32 {
			if locked {
				return 0.5
			}
			return 1
		}),
	).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
			ui.Icon(modeIconSVG(name)).Style(
				s.Width(16), s.Height(16), s.Shrink(0),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			ui.Text(modeLabel(name)).Style(
				s.FontSize(kit.Type(app).Body), s.FontWeight(s.Medium), s.Grow(1), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			ui.Show(selected, func() {
				icons.Icon("check").Style(
					s.Width(14), s.Height(14),
					s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
				)
			}, func() {})
		})
		detail := modeNote(name)
		if locked {
			detail = i18n.T("composer.modeLocked")
		}
		ui.Text(detail).Style(
			s.FontSize(kit.Type(app).Meta), s.PaddingLeft(24), s.LineHeight(1.35),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
	})
}

// screenModeChip stands in for an engine that reports no mode: it shows what
// its screen says and a press sends Shift+Tab, as in the terminal.
func screenModeChip(app *state.App, sc *composerState, h feature.ComposerHandle) {
	mode := func() string {
		live := sc.liveSig.Get()
		if live.Present && live.Mode != "" {
			return ""
		}
		_ = h.TaskID()
		return feature.ScreenMode(sc.taskID, sc.tab())
	}
	ui.DynamicOn(mode, func(name string) {
		if name == "" {
			return
		}
		label := func() string { return strings.ReplaceAll(i18n.T("composer.modeSwitch"), "{mode}", modeLabel(name)) }
		c := ui.Current()
		ui.Button("").Key("composer-mode").Label(label).Tooltip(label).KeepFocus().
			OnClick(func() {
				stream := sc.taskID + "::" + sc.tab()
				kit.Go(app, 10*time.Second, "term.input", map[string]any{"stream": stream, "data": "\x1b[Z"}, func(_ struct{}, err error) {
					if err != nil {
						kit.ToastError(c, err)
					}
				})
			}).
			Style(iconToolStyle(app)).Children(func() {
			ui.Icon(modeIconSVG(name)).Style(s.Width(16), s.Height(16))
		})
	})
}
