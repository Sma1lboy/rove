package settings

import (
	"encoding/json"
	"strconv"

	"rove-native/internal/bridge"
)

type infoData struct {
	EditorCustomSet    bool     `json:"editorCustomSet"`
	WorktreeCustomPath string   `json:"worktreeCustomPath"`
	Shells             []string `json:"shells"`
	ShellDefault       string   `json:"shellDefault"`
}

type snap struct {
	values  map[string]json.RawMessage
	options map[string]json.RawMessage
	info    infoData
	themes  []bridge.ThemeEntry
}

func (s snap) clone() snap {
	out := snap{
		values:  make(map[string]json.RawMessage, len(s.values)),
		options: make(map[string]json.RawMessage, len(s.options)),
		info:    s.info,
		themes:  s.themes,
	}
	for k, v := range s.values {
		out.values[k] = v
	}
	for k, v := range s.options {
		out.options[k] = v
	}
	return out
}

func (s snap) raw(key string) json.RawMessage {
	if s.values == nil {
		return nil
	}
	return s.values[key]
}

func (s snap) str(key, fallback string) string {
	var v string
	if json.Unmarshal(s.raw(key), &v) == nil && v != "" {
		return v
	}
	return fallback
}

func (s snap) hasStr(key string) bool {
	var v string
	return json.Unmarshal(s.raw(key), &v) == nil
}

func (s snap) scalarStr(key, fallback string) string {
	raw := s.raw(key)
	if len(raw) == 0 {
		return fallback
	}
	var v string
	if json.Unmarshal(raw, &v) == nil {
		if v == "" {
			return fallback
		}
		return v
	}
	var num json.Number
	if json.Unmarshal(raw, &num) == nil {
		return num.String()
	}
	var b bool
	if json.Unmarshal(raw, &b) == nil {
		return strconv.FormatBool(b)
	}
	return fallback
}

func (s snap) boolv(key string, fallback bool) bool {
	var v bool
	if json.Unmarshal(s.raw(key), &v) == nil {
		return v
	}
	return fallback
}

func (s snap) num(key string, fallback float64) float64 {
	var v float64
	if json.Unmarshal(s.raw(key), &v) == nil {
		return v
	}
	return fallback
}

func (s snap) intv(key string, fallback int) int {
	var v float64
	if json.Unmarshal(s.raw(key), &v) == nil {
		return int(v)
	}
	return fallback
}

func (s snap) list(key string) []string {
	var arr []string
	if json.Unmarshal(s.raw(key), &arr) == nil {
		return arr
	}
	return nil
}

func (s snap) optionList(key string) []string {
	raw, ok := s.options[key]
	if !ok {
		return nil
	}
	var arr []json.RawMessage
	if json.Unmarshal(raw, &arr) != nil {
		return nil
	}
	out := make([]string, 0, len(arr))
	for _, item := range arr {
		var str string
		if json.Unmarshal(item, &str) == nil {
			out = append(out, str)
			continue
		}
		var num json.Number
		if json.Unmarshal(item, &num) == nil {
			out = append(out, num.String())
			continue
		}
		var b bool
		if json.Unmarshal(item, &b) == nil {
			out = append(out, strconv.FormatBool(b))
		}
	}
	return out
}

func (s snap) optionRange(key string, defLo, defHi float64) (float64, float64) {
	raw, ok := s.options[key]
	if !ok {
		return defLo, defHi
	}
	var r struct {
		Min *float64 `json:"min"`
		Max *float64 `json:"max"`
	}
	if json.Unmarshal(raw, &r) != nil {
		return defLo, defHi
	}
	lo, hi := defLo, defHi
	if r.Min != nil {
		lo = *r.Min
	}
	if r.Max != nil {
		hi = *r.Max
	}
	return lo, hi
}
