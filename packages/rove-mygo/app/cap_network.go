package main

import (
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

var network = capability{
	name: "network",
	host: map[string]func(string){
		"ws": func(arg string) {
			var a []json.RawMessage
			var id int
			var addr string
			var protocols []string
			json.Unmarshal([]byte(arg), &a)
			json.Unmarshal(a[0], &id)
			json.Unmarshal(a[1], &addr)
			json.Unmarshal(a[2], &protocols)
			wsOpen(id, addr, protocols)
		},
		"wsend": func(arg string) {
			id, m, _ := strings.Cut(arg, " ")
			wsSend(atoi(id), m)
		},
		"wsclose": func(id string) { wsClose(atoi(id)) },
		"fetch": func(arg string) {
			var q fetchReq
			json.Unmarshal([]byte(arg), &q)
			go fetch(q)
		},
	},
}

func atoi(s string) int { n, _ := strconv.Atoi(s); return n }

type socket struct{ out chan string }

var socketMu sync.Mutex

var sockets = map[int]*socket{}

func tellNet(v ...any) {
	b, _ := json.Marshal(v)
	jsCall("__net", string(b))
}

func wsOpen(id int, addr string, protocols []string) {
	s := &socket{make(chan string, 1024)}
	socketMu.Lock()
	sockets[id] = s
	socketMu.Unlock()
	go func() {
		u, _ := url.Parse(addr)
		origin := strings.Replace(u.Scheme, "ws", "http", 1) + "://" + u.Host
		d := websocket.Dialer{Subprotocols: protocols, HandshakeTimeout: 15 * time.Second, EnableCompression: true}
		c, _, err := d.Dial(addr, http.Header{"Origin": {origin}})
		code := 1006
		if err == nil {
			tellNet("open", id, c.Subprotocol())
			done := make(chan struct{})
			go func() {
				defer c.Close()
				for {
					select {
					case m, ok := <-s.out:
						if !ok {
							c.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(1000, ""), time.Now().Add(time.Second))
							return
						}
						latSent(m)
						if c.WriteMessage(websocket.TextMessage, []byte(m)) != nil {
							return
						}
					case <-done:
						return
					}
				}
			}()
			for {
				_, m, err := c.ReadMessage()
				if err == nil {
					latGot(string(m))
				}
				if err != nil {
					if ce, ok := err.(*websocket.CloseError); ok {
						code = ce.Code
					}
					break
				}
				tellNet("msg", id, string(m))
			}
			close(done)
		}
		wsClose(id)
		tellNet("close", id, code)
	}()
}

func wsSend(id int, m string) {
	socketMu.Lock()
	defer socketMu.Unlock()
	if s := sockets[id]; s != nil {
		select {
		case s.out <- m:
		default:
			close(s.out)
			delete(sockets, id)
		}
	}
}

func wsClose(id int) {
	socketMu.Lock()
	defer socketMu.Unlock()
	if s := sockets[id]; s != nil {
		close(s.out)
		delete(sockets, id)
	}
}

type fetchReq struct {
	ID      int
	URL     string
	Method  string
	Headers map[string]string
	Body    string
}

func bytesOf(s string) []byte {
	b := make([]byte, 0, len(s))
	for _, r := range s {
		b = append(b, byte(r))
	}
	return b
}

func charsOf(b []byte) string {
	r := make([]rune, len(b))
	for i, x := range b {
		r[i] = rune(x)
	}
	return string(r)
}

func fetch(q fetchReq) {
	r, err := http.NewRequest(q.Method, q.URL, strings.NewReader(string(bytesOf(q.Body))))
	if err != nil {
		tellNet("fail", q.ID, err.Error())
		return
	}
	for k, v := range q.Headers {
		r.Header.Set(k, v)
	}
	res, err := http.DefaultClient.Do(r)
	if err != nil {
		tellNet("fail", q.ID, err.Error())
		return
	}
	defer res.Body.Close()
	b, err := io.ReadAll(res.Body)
	if err != nil {
		tellNet("fail", q.ID, err.Error())
		return
	}
	h := map[string]string{}
	for k := range res.Header {
		h[k] = res.Header.Get(k)
	}
	tellNet("res", q.ID, res.StatusCode, h, charsOf(b))
}
