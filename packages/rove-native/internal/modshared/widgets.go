package mods

import "encoding/json"

type WidgetAsk struct {
	Name  string `json:"name"`
	Label string `json:"label"`
}

type WidgetColors struct {
	Background string `json:"background"`
	Text       string `json:"text"`
	Accent     string `json:"accent"`
}

type WidgetNode struct {
	Type      string       `json:"type"`
	Direction string       `json:"direction"`
	Gap       int          `json:"gap"`
	Align     string       `json:"align"`
	Fill      string       `json:"fill"`
	Children  []WidgetNode `json:"children"`
	Text      string       `json:"text"`
	Value     string       `json:"value"`
	Bold      bool         `json:"bold"`
	Lines     int          `json:"lines"`
	Unit      string       `json:"unit"`
	Name      string       `json:"name"`
	Style     string       `json:"style"`
	Max       any          `json:"max"`
	Marker    string       `json:"marker"`
	Note      string       `json:"note"`
	Size      string       `json:"size"`
	Tone      string       `json:"tone"`
	Label     string       `json:"label"`
	Shape     string       `json:"shape"`
}

type WidgetFace struct {
	Layouts map[string]*WidgetNode `json:"layouts"`
	Values  map[string]any         `json:"values"`
	Colors  *WidgetColors          `json:"colors"`
}

type WidgetRow struct {
	Widget    string      `json:"widget"`
	Mod       string      `json:"mod"`
	Title     string      `json:"title"`
	Scope     string      `json:"scope"`
	State     string      `json:"state"`
	ID        string      `json:"id"`
	Ask       []WidgetAsk `json:"ask"`
	Allowed   []string    `json:"allowed"`
	LockOn    bool        `json:"lockOn"`
	At        *int64      `json:"at"`
	ExpiresAt *int64      `json:"expiresAt"`
	Error     string      `json:"error"`
	Home      *WidgetFace `json:"home"`
	Lock      *WidgetFace `json:"lock"`
}

type WidgetsReply struct {
	Widgets []WidgetRow `json:"widgets"`
}

func ParseWidgetsPayload(raw json.RawMessage) ([]WidgetRow, bool) {
	var reply WidgetsReply
	if len(raw) == 0 || json.Unmarshal(raw, &reply) != nil {
		return nil, false
	}
	return reply.Widgets, true
}
