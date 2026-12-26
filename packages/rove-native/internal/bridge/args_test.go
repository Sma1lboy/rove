package bridge

import (
	"encoding/json"
	"testing"
)

func TestRequestLeavesOutNullArgs(t *testing.T) {
	var noMap map[string]any
	for name, tc := range map[string]struct {
		args any
		want string
	}{
		"untyped nil": {nil, `{"id":1,"op":"x"}`},
		"nil map":     {noMap, `{"id":1,"op":"x"}`},
		"empty map":   {map[string]any{}, `{"id":1,"op":"x","args":{}}`},
		"values":      {map[string]any{"a": 1}, `{"id":1,"op":"x","args":{"a":1}}`},
	} {
		args, err := requestArgs(tc.args)
		if err != nil {
			t.Fatal(name, err)
		}
		got, err := json.Marshal(request{ID: 1, Op: "x", Args: args})
		if err != nil || string(got) != tc.want {
			t.Errorf("%s: %s, want %s (%v)", name, got, tc.want, err)
		}
	}
}
