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

func TestTermPrefsFallBackToDefaults(t *testing.T) {
	var raw map[string]json.RawMessage
	if err := json.Unmarshal([]byte(`{"termFontSize":20,"termFontWeight":600,"termLineHeight":130,"termLetterSpacing":2,"monoFont":"Maple Mono"}`), &raw); err != nil {
		t.Fatal(err)
	}
	if got := termFontSizeFrom(raw); got != 20 {
		t.Errorf("termFontSize = %v, want 20", got)
	}
	if got := termFontWeightFrom(raw); got != 600 {
		t.Errorf("termFontWeight = %v, want 600", got)
	}
	if got := prefFloat(raw, "termLineHeight", defaultTermLineHeight); got != 130 {
		t.Errorf("termLineHeight = %v, want 130", got)
	}
	if got := prefFloat(raw, "termLetterSpacing", defaultTermLetterSpacing); got != 2 {
		t.Errorf("termLetterSpacing = %v, want 2", got)
	}
	if got := prefString(raw, "monoFont"); got != "Maple Mono" {
		t.Errorf("monoFont = %q, want Maple Mono", got)
	}
	raw = nil
	if got := termFontSizeFrom(raw); got != defaultTermFontSize {
		t.Errorf("missing termFontSize = %v, want %v", got, defaultTermFontSize)
	}
	if got := termFontWeightFrom(raw); got != defaultTermFontWeight {
		t.Errorf("missing termFontWeight = %v, want %v", got, defaultTermFontWeight)
	}
	if got := prefFloat(raw, "termLineHeight", defaultTermLineHeight); got != defaultTermLineHeight {
		t.Errorf("missing termLineHeight = %v, want %v", got, defaultTermLineHeight)
	}
	if got := prefString(raw, "monoFont"); got != "" {
		t.Errorf("missing monoFont = %q, want empty", got)
	}
}

func TestAppPrefsStartAtDefaultFontSize(t *testing.T) {
	cfg, err := bridge.ParseConfig("http://127.0.0.1:1", "")
	if err != nil {
		t.Fatal(err)
	}
	app := New(cfg, "")
	defer app.Close()
	prefs := app.Prefs.Peek()
	if prefs.UIFontSize != 14 {
		t.Fatalf("initial uiFontSize = %v, want 14", prefs.UIFontSize)
	}
	if prefs.TermFontSize != 15 || prefs.TermFontWeight != 400 || prefs.TermLineHeight != 115 || prefs.TermLetterSpacing != 0 || prefs.MonoFont != "" {
		t.Fatalf("initial terminal prefs = %+v", prefs)
	}
	if prefs.WorkingBorder != "flow" || !prefs.KeyHints {
		t.Fatalf("initial shell prefs = %+v", prefs)
	}
}

func TestWorkingBorderAndKeyHintsPrefs(t *testing.T) {
	cases := []struct {
		raw      string
		border   string
		keyHints bool
	}{
		{`{"workingBorder":"still","keyHints":false}`, "still", false},
		{`{"workingBorder":"flow","keyHints":true}`, "flow", true},
		{`{"workingBorder":"sparkle","keyHints":"yes"}`, "flow", true},
		{`{}`, "flow", true},
	}
	for _, tc := range cases {
		var raw map[string]json.RawMessage
		if err := json.Unmarshal([]byte(tc.raw), &raw); err != nil {
			t.Fatal(err)
		}
		if got := workingBorderFrom(raw); got != tc.border {
			t.Errorf("%s: workingBorder = %q, want %q", tc.raw, got, tc.border)
		}
		if got := prefBool(raw, "keyHints", defaultKeyHints); got != tc.keyHints {
			t.Errorf("%s: keyHints = %v, want %v", tc.raw, got, tc.keyHints)
		}
	}
}
