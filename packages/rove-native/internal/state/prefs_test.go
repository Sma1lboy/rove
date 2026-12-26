package state

import (
	"encoding/json"
	"testing"

	"rove-native/internal/bridge"
)

func TestUIFontSizeFallsBackToDefault(t *testing.T) {
	cases := []struct {
		name string
		raw  string
		want float64
	}{
		{"present", `{"uiFontSize":15}`, 15},
		{"missing", `{}`, 14},
		{"not a number", `{"uiFontSize":"big"}`, 14},
		{"not positive", `{"uiFontSize":0}`, 14},
	}
	for _, tc := range cases {
		var raw map[string]json.RawMessage
		if err := json.Unmarshal([]byte(tc.raw), &raw); err != nil {
			t.Fatal(err)
		}
		if got := uiFontSizeFrom(raw); got != tc.want {
			t.Errorf("%s: uiFontSize = %v, want %v", tc.name, got, tc.want)
		}
	}
}

func TestAppPrefsStartAtDefaultFontSize(t *testing.T) {
	cfg, err := bridge.ParseConfig("http://127.0.0.1:1", "")
	if err != nil {
		t.Fatal(err)
	}
	app := New(cfg, "")
	defer app.Close()
	if got := app.Prefs.Peek().UIFontSize; got != 14 {
		t.Fatalf("initial uiFontSize = %v, want 14", got)
	}
}
