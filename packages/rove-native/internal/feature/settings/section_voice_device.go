package settings

import (
	"slices"
	"strconv"

	"github.com/egoist/mygo/plugins/audiocapture"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/dictation"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func voiceDeviceSearch() []searchRow {
	return []searchRow{
		{id: "voice.thisBrowser", labelKey: "settings.voice.app", hintKey: "settings.desc.voice", keywords: "voice dictation microphone 语音 口述"},
		{id: "voice.mic", labelKey: "settings.voice.mic", hintKey: "settings.desc.voice", keywords: "voice microphone input device 语音 麦克风"},
		{id: "voice.key", labelKey: "settings.voice.key", hintKey: "settings.voice.keyHint", keywords: "voice dictation key push to talk 口述 按键"},
	}
}

func voiceDeviceRows(app *state.App, available func() bool) {
	device := dictation.Signal(app)
	mode := func() string { return firstNonEmpty(device.Get().Mode, "auto") }
	rowDivider(app)
	voiceChoice(app, "voice.thisBrowser", tr("settings.voice.app"), func() string {
		switch {
		case mode() == "off":
			return i18n.T("settings.voice.appOff")
		case !available():
			return i18n.T("settings.voice.appNoService")
		}
		return i18n.T("settings.voice.appReady")
	}, func() []string { return []string{"auto", "on", "off"} }, labelOfT("settings.voice.app_"), mode, func(next string) {
		cur := device.Peek()
		cur.Mode = next
		dictation.Set(app, cur)
	})
	ui.Show(func() bool { return mode() != "off" }, func() {
		rowDivider(app)
		voiceMicRow(app, device)
		rowDivider(app)
		voiceKeyRow(app)
	})
}

func voiceMicRow(app *state.App, device *ui.Signal[dictation.Device]) {
	mics := ui.NewSignalFunc[[]audiocapture.Device](nil, nil)
	go func() {
		all, err := audiocapture.Devices()
		if err != nil {
			return
		}
		found := slices.DeleteFunc(all, func(d audiocapture.Device) bool {
			return d.Kind != audiocapture.KindMicrophone || d.ID == ""
		})
		app.Post(func() { mics.Set(found) })
	}()
	chosen := func() string { return device.Get().Mic }
	voiceChoice(app, "voice.mic", tr("settings.voice.mic"), tr("settings.voice.micHint"), func() []string {
		ids := []string{""}
		for _, d := range mics.Get() {
			ids = append(ids, d.ID)
		}
		if !slices.Contains(ids, chosen()) {
			ids = append(ids, chosen())
		}
		return ids
	}, func(id string) string {
		if id == "" {
			return i18n.T("settings.voice.micDefault")
		}
		list := mics.Get()
		n := len(list)
		for i, d := range list {
			if d.ID == id {
				n = i
				if d.Name != "" {
					return d.Name
				}
			}
		}
		return tf("settings.voice.micUnnamed", "n", strconv.Itoa(n+1))
	}, chosen, func(next string) {
		cur := device.Peek()
		cur.Mic = next
		dictation.Set(app, cur)
	})
}
