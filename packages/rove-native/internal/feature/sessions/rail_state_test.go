package sessions

import (
	"os"
	"path/filepath"
	"testing"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
)

func TestMain(m *testing.M) {
	dir, err := os.MkdirTemp("", "rove-native-sessions-test-")
	if err != nil {
		panic(err)
	}
	old, had := os.LookupEnv("ROVE_NATIVE_UI_STATE")
	os.Setenv("ROVE_NATIVE_UI_STATE", filepath.Join(dir, "layout.json"))
	code := m.Run()
	if had {
		os.Setenv("ROVE_NATIVE_UI_STATE", old)
	} else {
		os.Unsetenv("ROVE_NATIVE_UI_STATE")
	}
	os.RemoveAll(dir)
	os.Exit(code)
}

func TestRailFilePersistsModesAndCollapse(t *testing.T) {
	defer updateRailFile(func(st *railFileState) { *st = railFileState{} })
	updateRailFile(func(st *railFileState) {
		*st = railFileState{Sort: SortActivity, Group: GroupState}
	})
	updateRailFile(func(st *railFileState) {
		encodeCollapsed(map[string]bool{"g:acme/app": true, FoldKey("t1"): true}, st)
	})
	saved := loadRailFile()
	if saved.Sort != SortActivity || saved.Group != GroupState {
		t.Fatalf("modes = %q/%q", saved.Sort, saved.Group)
	}
	collapsed := decodeCollapsed(saved)
	if !collapsed["g:acme/app"] || !collapsed[FoldKey("t1")] {
		t.Fatalf("collapsed = %v", collapsed)
	}
}

func TestConnectorGroupLabels(t *testing.T) {
	i18n.Set("zh")
	cases := []struct {
		id, repo, connector, want string
	}{
		{"w", "/work/wechat", "weixin", "微信"},
		{"l", "/work/lark", "lark", "飞书"},
		{"i", "/work/hooks", "inbox", "外部事件"},
	}
	for _, c := range cases {
		task := task(c.id, c.repo, "2026-01-02T00:00:00Z")
		task.Connector = c.connector
		items := Build([]bridge.TaskRow{task}, nil, nil)
		if len(items) < 2 || items[0].Kind != KindGroup || items[0].Label != c.want {
			t.Fatalf("%s group label = %+v, want %q", c.id, items, c.want)
		}
	}
}
