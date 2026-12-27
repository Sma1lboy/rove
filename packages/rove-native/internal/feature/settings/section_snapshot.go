package settings

import (
	"log"
	"strings"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/plugins/permissionflow"
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/desktop"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

var snapshotKeyNames = map[string]string{"shift": "Shift", "control": "Control", "option": "Option", "command": "Command"}

func snapshotGroup(app *state.App) {
	if !desktop.SnapshotAvailable() {
		return
	}
	saved := desktop.LoadSnapshotSettings()
	enabled := ui.NewSignal(saved.Enabled)
	modifier := ui.NewSignal(saved.Modifier)
	includeText := ui.NewSignal(saved.IncludeText)
	sound := ui.NewSignal(saved.Sound)
	ui.Watch(func() desktop.SnapshotSettings {
		return desktop.SnapshotSettings{Enabled: enabled.Get(), Modifier: modifier.Get(), IncludeText: includeText.Get(), Sound: sound.Get()}
	}, func(next, _ desktop.SnapshotSettings) {
		if next != desktop.LoadSnapshotSettings() {
			desktop.SaveSnapshotSettings(next)
		}
	})

	screen := ui.NewSignal(permissionflow.Allowed(permissionflow.ScreenRecording))
	accessibility := ui.NewSignal(permissionflow.Allowed(permissionflow.Accessibility))
	off := mygo.App.OnDidBecomeActive(func() {
		app.Post(func() {
			screen.Set(permissionflow.Allowed(permissionflow.ScreenRecording))
			accessibility.Set(permissionflow.Allowed(permissionflow.Accessibility))
		})
	})
	ui.OnCleanup(off)

	toggle := func(id, label string, hint func() string, sig *ui.Signal[bool]) func() {
		return func() {
			settingRow(app, id, tr(label), hint, func() {
				ui.Switch(sig, "").Key("setting-toggle:" + id).Label(tr(label))
			})
		}
	}
	permission := func(id, label, note string, granted *ui.Signal[bool], p permissionflow.Permission) func() {
		return func() {
			settingRow(app, id, tr(label), tr(note), func() {
				ui.Show(granted.Get, func() {
					ui.Text(tr("desktop.snapshotGranted")).Style(
						s.FontSize(typeScale(app).Meta),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				}, func() {
					kit.Button(app, kit.ButtonProps{Key: "snapshot-open:" + id, Label: tr("desktop.snapshotOpenSettings"), OnClick: func() {
						if err := permissionflow.OpenSettings(p); err != nil {
							log.Printf("open privacy settings: %v", err)
						}
					}})
				})
			})
		}
	}
	enabledNote := func() string {
		return strings.ReplaceAll(i18n.T("desktop.snapshotEnabledNote"), "{key}", snapshotKeyNames[modifier.Get()])
	}

	ui.Dynamic(func() {
		rows := []func(){toggle("snapshot.enabled", "desktop.snapshotEnabled", enabledNote, enabled)}
		if enabled.Get() {
			rows = append(rows,
				func() {
					settingRow(app, "snapshot.modifier", tr("desktop.snapshotModifier"), tr("desktop.snapshotModifierNote"), func() {
						ui.Dynamic(func() {
							picks := make([]kit.Pick, len(desktop.SnapshotModifiers))
							for i, v := range desktop.SnapshotModifiers {
								picks[i] = kit.Pick{Value: v, Label: kit.Fixed(snapshotKeyNames[v])}
							}
							kit.Segmented(app, "snapshot.modifier", modifier.Get(), picks, modifier.Set)
						})
					})
				},
				toggle("snapshot.includeText", "desktop.snapshotIncludeText", tr("desktop.snapshotIncludeTextNote"), includeText),
				toggle("snapshot.sound", "desktop.snapshotSound", nil, sound),
				permission("snapshot.screen", "desktop.snapshotScreen", "desktop.snapshotScreenNote", screen, permissionflow.ScreenRecording),
			)
			if includeText.Get() {
				rows = append(rows, permission("snapshot.accessibility", "desktop.snapshotAccessibility", "desktop.snapshotAccessibilityNote", accessibility, permissionflow.Accessibility))
			}
		}
		settingGroupFoot(app, "desktop.snapshotGroup", tr("desktop.snapshotHint"), rows...)
	})
}
