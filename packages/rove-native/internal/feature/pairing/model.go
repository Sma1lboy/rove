package pairing

import (
	"slices"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

// request is rove-bridge's PairingRequest.
type request struct {
	ID          string `json:"id"`
	UserAgent   string `json:"userAgent"`
	Name        string `json:"name"`
	IP          string `json:"ip"`
	Place       string `json:"place"`
	RequestedAt string `json:"requestedAt"`
	Verify      string `json:"verify"`
}

type pendingReply struct {
	Pending []request `json:"pending"`
	Pushed  bool      `json:"pushed"`
}

type model struct {
	app      *state.App
	ctx      *ui.Context
	pending  *ui.Signal[[]request]
	answered *ui.Signal[[]string]
	// pushed: the bridge says when the list changes, so polling is only a fallback.
	pushed *ui.Signal[bool]
}

func newModel(app *state.App) *model {
	return &model{
		app:      app,
		pending:  ui.NewSignalFunc[[]request](nil, slices.Equal[[]request]),
		answered: ui.NewSignalFunc[[]string](nil, slices.Equal[[]string]),
		pushed:   ui.NewSignal(false),
	}
}

func (m *model) load() {
	if m.app.Conn.Peek().Status != state.Open {
		return
	}
	kit.Go(m.app, 10*time.Second, "pairing.pending", map[string]any{}, func(reply pendingReply, err error) {
		if err != nil {
			return
		}
		m.pending.Set(reply.Pending)
		m.pushed.Set(reply.Pushed)
	})
}

// waiting is the requests not yet answered or put away here, oldest first.
func (m *model) waiting() []request {
	answered := m.answered.Get()
	var out []request
	for _, r := range m.pending.Get() {
		if !slices.Contains(answered, r.ID) {
			out = append(out, r)
		}
	}
	return out
}

// dismiss puts a request away without answering it, as Escape does in rove-web.
func (m *model) dismiss(id string) {
	m.answered.Set(append(slices.Clone(m.answered.Peek()), id))
}

// decide answers one request, once. A failed answer brings it back; it is never
// sent again by itself.
func (m *model) decide(id string, allow bool) {
	if slices.Contains(m.answered.Peek(), id) {
		return
	}
	m.dismiss(id)
	kit.Go(m.app, 20*time.Second, "pairing.decide", map[string]any{"id": id, "allow": allow}, func(_ struct{}, err error) {
		if err == nil {
			return
		}
		m.answered.Set(slices.DeleteFunc(slices.Clone(m.answered.Peek()), func(x string) bool { return x == id }))
		kit.Toast(m.ctx, "error", fill(i18n.Peek("pairing.failed"), "error", kit.ErrorText(err)))
	})
}

func fill(text, name, value string) string {
	return strings.ReplaceAll(text, "{"+name+"}", value)
}
