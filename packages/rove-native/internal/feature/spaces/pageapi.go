package spaces

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/url"
	"strings"

	"golang.org/x/net/idna"

	"rove-native/internal/bridge"
	"rove-native/internal/kit"
)

// attached is one page that connected its port. Its messages and replies are
// the SpacePageEvent / SpaceReply shapes of rove-web's space-live.ts.
type attached struct {
	frame   *frame
	started bool
	loaded  bool
	held    bool
	waiting []func()
}

func (l *liveSpace) attach(f *frame, held bool) *attached {
	p := &attached{frame: f, held: held}
	l.pages[p] = true
	if l.hasRev {
		l.open()
	}
	return p
}

func (p *attached) release() {
	acts := p.waiting
	p.waiting, p.held = nil, false
	for _, act := range acts {
		act()
	}
}

type pageSays struct {
	Type    string          `json:"type"`
	Message json.RawMessage `json:"message"`
	ID      json.RawMessage `json:"id"`
	Writes  json.RawMessage `json:"writes"`
	Target  json.RawMessage `json:"target"`
	Job     json.RawMessage `json:"job"`
	Params  json.RawMessage `json:"params"`
}

func jsString(raw json.RawMessage) string {
	var v string
	if json.Unmarshal(raw, &v) != nil {
		return string(raw)
	}
	return v
}

func (p *attached) hear(data json.RawMessage) {
	var said pageSays
	if json.Unmarshal(data, &said) != nil {
		return
	}
	switch said.Type {
	case "loaded":
		p.loaded = true
		if p.started {
			p.frame.settle()
		}
		return
	case "typing":
		p.frame.typing()
		return
	case "error":
		msg := []rune(jsString(said.Message))
		p.frame.failed(string(msg[:min(len(msg), 500)]))
		return
	}
	var id float64
	if len(said.ID) == 0 || json.Unmarshal(said.ID, &id) != nil || id != math.Trunc(id) || math.Abs(id) > 1<<53 {
		return
	}
	act := func() { p.act(int64(id), said) }
	if p.held {
		p.waiting = append(p.waiting, act)
		return
	}
	act()
}

var errUnknown = errors.New("Rove does not know this request")

func (p *attached) act(id int64, said pageSays) {
	f := p.frame
	l := f.live
	switch said.Type {
	case "write":
		l.write(said.Writes, func(changes []json.RawMessage, err error) {
			if err != nil {
				p.refuse(id, err)
				return
			}
			p.answer(id, map[string]any{"changes": changes})
		})
	case "open":
		var target string
		_ = json.Unmarshal(said.Target, &target)
		place := target
		if _, ok := l.sessionTitle(target); !ok {
			place = webAddress(target)
		}
		if place == "" {
			p.refuse(id, errors.New("open takes a session this space can see, or an https address"))
			return
		}
		f.hooks.open(place)
		p.answer(id, nil)
	case "run":
		params := map[string]any{}
		dec := json.NewDecoder(bytes.NewReader(said.Params))
		dec.UseNumber()
		if dec.Decode(&params) != nil || params == nil {
			params = map[string]any{}
		}
		f.hooks.run(jsString(said.Job), params, func(result json.RawMessage, err error) {
			if err != nil {
				p.refuse(id, err)
				return
			}
			p.answer(id, result)
		})
	default:
		p.refuse(id, errUnknown)
	}
}

func (p *attached) answer(id int64, result any) {
	reply := map[string]any{"type": "reply", "id": id, "ok": true}
	if result != nil {
		reply["result"] = result
	}
	p.reply(reply)
}

func (p *attached) refuse(id int64, err error) {
	reply := map[string]any{"type": "reply", "id": id, "ok": false, "code": "FAILED", "message": kit.ErrorText(err)}
	switch code := kit.ErrorCode(err); {
	case spaceErrorCodes[code]:
		data := map[string]any{}
		var api *bridge.APIError
		if errors.As(err, &api) {
			_ = json.Unmarshal(api.Detail, &data)
		}
		data["code"] = code
		reply["code"], reply["data"] = code, data
	case kit.Offline(err):
		reply["code"] = "OFFLINE"
	}
	p.reply(reply)
}

func (p *attached) reply(msg any) {
	if p.frame.live.pages[p] {
		p.frame.post(msg)
	}
}

func writesOf(raw json.RawMessage) []map[string]json.RawMessage {
	var given []map[string]json.RawMessage
	_ = json.Unmarshal(raw, &given)
	writes := []map[string]json.RawMessage{}
	for _, one := range given {
		w := map[string]json.RawMessage{}
		if key, ok := one["key"]; ok {
			w["key"] = key
		}
		if string(one["remove"]) == "true" {
			w["remove"] = one["remove"]
		} else if value, ok := one["value"]; ok {
			w["value"] = value
		}
		if rev, ok := one["ifRev"]; ok {
			w["ifRev"] = rev
		}
		writes = append(writes, w)
	}
	return writes
}

// write sends writes in the order the page asked for them.
func (l *liveSpace) write(raw json.RawMessage, done func([]json.RawMessage, error)) {
	writes := writesOf(raw)
	before, after := l.written, make(chan struct{})
	l.written = after
	app, space := l.m.app, l.space
	go func() {
		defer close(after)
		if before != nil {
			<-before
		}
		var reply dataSaid
		err := kit.Call(app, callTimeout, "space.write", map[string]any{"space": space, "writes": writes}, &reply)
		app.Post(func() {
			if err == nil {
				l.hear(reply)
				done(list(reply.Changes), nil)
				return
			}
			done(nil, err)
		})
	}()
}

// webAddress is target as an https address without credentials, spelled so
// that what the person reads is what opens; "" when it is not one.
func webAddress(target string) string {
	u, err := url.Parse(strings.TrimSpace(target))
	if err != nil || u.Scheme != "https" || u.User != nil || u.Hostname() == "" || strings.Contains(target, "\\") {
		return ""
	}
	host := u.Hostname()
	if !strings.Contains(host, ":") {
		if host, err = idna.Lookup.ToASCII(host); err != nil {
			return ""
		}
	} else {
		host = "[" + strings.ToLower(host) + "]"
	}
	if port := u.Port(); port != "" && port != "443" {
		host += ":" + port
	}
	u.Host = host
	if u.Path == "" {
		u.Path = "/"
	}
	var out strings.Builder
	for _, b := range []byte(u.String()) {
		if b <= 0x20 || b >= 0x7f {
			fmt.Fprintf(&out, "%%%02X", b)
		} else {
			out.WriteByte(b)
		}
	}
	if out.Len() > 2000 {
		return ""
	}
	return out.String()
}
