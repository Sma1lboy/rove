package settings

import (
	"context"
	"strconv"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
)

type voiceModelInfo struct {
	ID         string  `json:"id"`
	Title      string  `json:"title"`
	DownloadGb float64 `json:"downloadGb"`
	DiskGb     float64 `json:"diskGb"`
}

type voiceInstall struct {
	Phase string  `json:"phase"`
	Line  *string `json:"line"`
}

type voiceCloud struct {
	BaseURL string `json:"baseURL"`
	Model   string `json:"model"`
	HasKey  bool   `json:"hasKey"`
}

type voiceSetup struct {
	LocalSupported *bool            `json:"localSupported"`
	LocalInstalled bool             `json:"localInstalled"`
	LocalModel     string           `json:"localModel"`
	LocalModels    []voiceModelInfo `json:"localModels"`
	Install        voiceInstall     `json:"install"`
	Backend        string           `json:"backend"`
	Cloud          *voiceCloud      `json:"cloud"`
	Blocked        *string          `json:"blocked"`
}

type voiceStatus struct {
	Up        bool        `json:"up"`
	Ready     bool        `json:"ready"`
	Model     *string     `json:"model"`
	Error     *string     `json:"error"`
	Available bool        `json:"available"`
	Setup     *voiceSetup `json:"setup"`
}

func textOf(v *string) string {
	if v == nil {
		return ""
	}
	return *v
}

func (sp voiceSetup) localOk() bool {
	return sp.LocalSupported == nil || *sp.LocalSupported
}

func (sp voiceSetup) installing() bool {
	return sp.Install.Phase == "running"
}

func (sp voiceSetup) hasKey() bool {
	return sp.Cloud != nil && sp.Cloud.HasKey
}

func (sp voiceSetup) endpoint() voiceCloud {
	if sp.Cloud == nil {
		return voiceCloud{}
	}
	return *sp.Cloud
}

func (sp voiceSetup) titleOf(id string) string {
	for _, m := range sp.LocalModels {
		if m.ID == id {
			return m.Title
		}
	}
	return id
}

func (sp voiceSetup) local(picked string) voiceModelInfo {
	want := firstNonEmpty(picked, sp.LocalModel)
	for _, m := range sp.LocalModels {
		if m.ID == want {
			return m
		}
	}
	if len(sp.LocalModels) > 0 {
		return sp.LocalModels[0]
	}
	return voiceModelInfo{DownloadGb: 3.5, DiskGb: 4}
}

func (sp voiceSetup) current(picked string) bool {
	id := sp.local(picked).ID
	return sp.LocalInstalled && (id == "" || id == sp.LocalModel)
}

type voiceState struct {
	load     *loader[voiceStatus]
	filling  *ui.Signal[bool]
	picked   *ui.Signal[string]
	baseURL  *ui.Signal[string]
	model    *ui.Signal[string]
	apiKey   *ui.Signal[string]
	busy     *ui.Signal[bool]
	err      *ui.Signal[string]
	askLocal *ui.Signal[bool]
	askCloud *ui.Signal[bool]

	seen voiceCloud
}

func voiceFor(m *model) *voiceState {
	return m.stateOf("voice", func() any {
		return &voiceState{
			load:     newLoader[voiceStatus](m.app, "voice.status", nil),
			filling:  ui.NewSignal(false),
			picked:   ui.NewSignal(""),
			baseURL:  ui.NewSignal(""),
			model:    ui.NewSignal(""),
			apiKey:   ui.NewSignal(""),
			busy:     ui.NewSignal(false),
			err:      ui.NewSignal(""),
			askLocal: ui.NewSignal(false),
			askCloud: ui.NewSignal(false),
		}
	}).(*voiceState)
}

func (st *voiceState) setup() voiceSetup {
	if sp := st.load.data.Get().Setup; sp != nil {
		return *sp
	}
	return voiceSetup{}
}

func (st *voiceState) shown() string {
	if st.filling.Get() {
		return "cloud"
	}
	return firstNonEmpty(st.setup().Backend, "off")
}

func (st *voiceState) moving() bool {
	cur := st.load.data.Get()
	return st.setup().installing() || (cur.Available && !cur.Ready)
}

func (st *voiceState) act(op string, args map[string]any, timeout time.Duration, ok func()) {
	if st.busy.Peek() {
		return
	}
	if args == nil {
		args = map[string]any{}
	}
	st.busy.Set(true)
	st.err.Set("")
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), timeout)
		defer cancel()
		var out voiceStatus
		err := st.load.app.Client.Request(ctx, op, args, &out)
		st.load.app.Post(func() {
			st.busy.Set(false)
			if err != nil {
				st.err.Set(errorText(err))
			} else {
				st.load.data.Set(out)
				if ok != nil {
					ok()
				}
			}
			st.load.reload()
		})
	}()
}

func (st *voiceState) pick(next string) {
	if next == "cloud" && !st.setup().hasKey() {
		st.filling.Set(true)
		return
	}
	if st.busy.Peek() {
		return
	}
	st.filling.Set(false)
	if next != st.setup().Backend {
		st.act("voice.configure", map[string]any{"backend": next}, time.Minute, nil)
	}
}

func (st *voiceState) follow(next voiceCloud) {
	for _, f := range []struct {
		draft      *ui.Signal[string]
		seen, next string
	}{{st.baseURL, st.seen.BaseURL, next.BaseURL}, {st.model, st.seen.Model, next.Model}} {
		if cur := f.draft.Peek(); cur == "" || cur == f.seen {
			f.draft.Set(f.next)
		}
	}
	st.seen = next
}

func (st *voiceState) canSave() bool {
	return !st.busy.Get() && strings.TrimSpace(st.baseURL.Get()) != "" && strings.TrimSpace(st.model.Get()) != "" &&
		(st.apiKey.Get() != "" || st.setup().hasKey())
}

func (st *voiceState) save() {
	if !st.canSave() {
		return
	}
	key := st.apiKey.Peek()
	args := map[string]any{"backend": "cloud", "baseURL": st.baseURL.Peek(), "model": st.model.Peek()}
	if key != "" {
		args["apiKey"] = key
	}
	st.act("voice.configure", args, time.Minute, func() {
		st.filling.Set(false)
		if st.apiKey.Peek() == key {
			st.apiKey.Set("")
		}
	})
}

func (st *voiceState) stateHint() string {
	cur, sp, shown := st.load.data.Get(), st.setup(), st.shown()
	switch {
	case shown == "off" && sp.localOk():
		return i18n.T("settings.voice.offHint")
	case shown == "off":
		return i18n.T("settings.voice.localUnsupported")
	case st.filling.Get():
		return i18n.T("settings.voice.cloudNeeded")
	case shown == "local" && !sp.LocalInstalled && sp.installing():
		return i18n.T("settings.voice.localInstalling")
	case shown == "local" && !sp.LocalInstalled:
		return i18n.T("settings.voice.localNeeded")
	case cur.Ready:
		return tf("settings.voice.ready", "model", textOf(cur.Model))
	case cur.Error != nil:
		return *cur.Error
	}
	return i18n.T("settings.voice.starting")
}

func (st *voiceState) localHint() string {
	sp, picked := st.setup(), st.picked.Get()
	local, current := sp.local(picked), sp.current(picked)
	gb := func(v float64) string { return strconv.FormatFloat(v, 'f', -1, 64) }
	switch {
	case sp.installing():
		if sp.Install.Line != nil {
			return *sp.Install.Line
		}
		return i18n.T("settings.voice.installing")
	case sp.Install.Phase == "failed" && !current:
		return tf("settings.voice.failed", "line", textOf(sp.Install.Line))
	case current:
		return tf("settings.voice.installed", "size", gb(local.DiskGb))
	case !sp.localOk():
		return i18n.T("settings.voice.localUnsupported")
	case sp.Blocked != nil:
		return *sp.Blocked
	case sp.LocalInstalled:
		return tf("settings.voice.localReplaces", "size", gb(local.DownloadGb), "other", sp.titleOf(sp.LocalModel))
	}
	return tf("settings.voice.localHint", "size", gb(local.DownloadGb))
}
