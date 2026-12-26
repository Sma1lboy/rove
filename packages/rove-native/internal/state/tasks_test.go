package state

import (
	"encoding/json"
	"testing"
)

func TestPendingCountFiltersStaleTabs(t *testing.T) {
	p := Payload{
		Tasks: []Task{{ID: "t1"}, {ID: "gone", Deleting: true}},
		Attention: []Attention{
			{TaskID: "t1", TabID: "tab-1", State: "permission_needed"},
			{TaskID: "t1", TabID: "tab-1", State: "turn_complete", Later: true},
			{TaskID: "t1", TabID: "tab-9", State: "turn_complete"},
			{TaskID: "t1", TabID: "tab-9", State: "report_missing"},
			{TaskID: "gone", TabID: "tab-1", State: "turn_complete"},
			{TaskID: "missing", State: "decision_needed", GateID: "g1"},
			{State: "routine_failed"},
		},
	}
	tabs := map[string][]Tab{"t1": {{ID: "tab-1"}}}
	if got := PendingCount(p, tabs); got != 4 {
		t.Fatalf("pending = %d, want 4", got)
	}
	if got := PendingCount(p, nil); got != 5 {
		t.Fatalf("pending without tabs = %d, want 5", got)
	}
}

func TestDecodeSharedPayloadAndRow(t *testing.T) {
	raw := `{
		"rev": 2,
		"tasks": [{"id":"t1","label":"One","repo":"/r/a","pr":{"number":7,"lifecycle":"open","checkState":"passing"},"baseRef":"main","tabStatus":{"tab-1":{"kind":"running"}},"dispatcherTaskId":"d1"}],
		"attention": [{"taskId":"t1","tabId":"tab-1","state":"turn_complete","episodeKey":"e1"}],
		"gates": [{"id":"g1","taskId":"t1","question":"Pick","look":{"shape":"cloud"}}]
	}`
	var p Payload
	if err := json.Unmarshal([]byte(raw), &p); err != nil {
		t.Fatal(err)
	}
	if len(p.Tasks) != 1 || p.Tasks[0].PR == nil || p.Tasks[0].PR.Number != 7 || p.Tasks[0].BaseRef != "main" {
		t.Fatalf("task = %+v", p.Tasks[0])
	}
	row := p.Tasks[0].Row()
	if row.ID != "t1" || row.Label != "One" || row.Repo != "/r/a" {
		t.Fatalf("row = %+v", row)
	}
	if len(p.Attention) != 1 || p.Attention[0].TabID != "tab-1" || len(p.Gates) != 1 || p.Gates[0].Question != "Pick" {
		t.Fatalf("payload = %+v", p)
	}
}
