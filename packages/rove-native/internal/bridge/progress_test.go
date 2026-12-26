package bridge

import (
	"encoding/json"
	"testing"
)

func TestProgressFramesRouteByRequestID(t *testing.T) {
	c := &Client{pending: map[int64]*pendingCall{}}
	const idA, idB = int64(7), int64(9)
	var gotA, gotB []string
	c.pending[idA] = &pendingCall{ch: make(chan envelope, 1), progress: func(raw json.RawMessage) {
		var line string
		_ = json.Unmarshal(raw, &line)
		gotA = append(gotA, line)
	}}
	c.pending[idB] = &pendingCall{ch: make(chan envelope, 1), progress: func(raw json.RawMessage) {
		var line string
		_ = json.Unmarshal(raw, &line)
		gotB = append(gotB, line)
	}}
	c.handleFrame([]byte(`{"event":"op.progress","data":{"id":9,"line":"[\"b1\"]"}}`))
	c.handleFrame([]byte(`{"event":"op.progress","data":{"id":7,"line":"[\"a1\"]"}}`))
	c.handleFrame([]byte(`{"event":"op.progress","data":{"id":7,"line":"[\"a2\"]"}}`))
	if len(gotA) != 2 || gotA[0] != `["a1"]` || gotA[1] != `["a2"]` {
		t.Fatalf("A got %q", gotA)
	}
	if len(gotB) != 1 || gotB[0] != `["b1"]` {
		t.Fatalf("B got %q", gotB)
	}
	if len(c.pending[idA].ch) != 0 || len(c.pending[idB].ch) != 0 {
		t.Fatalf("progress resolved a pending request")
	}
}
