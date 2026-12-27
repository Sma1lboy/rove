package desktop

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/gorilla/websocket"
)

const (
	relayProtocol  = "relay-e2e/v1"
	pairCodeLength = 8
	claimPoll      = 2 * time.Second
	relayWait      = 20 * time.Second
	claimReplyMax  = 64 << 10
)

var errPairDenied = errors.New("pairing denied")

func normalizePairCode(typed string) (string, bool) {
	code := strings.Map(func(r rune) rune {
		switch {
		case r == 'O':
			return '0'
		case r == 'I' || r == 'L':
			return '1'
		case r == 'U':
			return 'V'
		case r >= '0' && r <= '9' || r >= 'A' && r <= 'Z':
			return r
		}
		return -1
	}, strings.ToUpper(typed))
	return code, len(code) == pairCodeLength
}

type relayTunnel struct {
	conn       *websocket.Conn
	send, recv cipher.AEAD
	sent       uint64
	seen       int64
}

func deriveKey(secret []byte, salt, info string, length int) []byte {
	key, _ := hkdf.Key(sha256.New, secret, []byte(salt), info, length)
	return key
}

func gcm(key []byte) (cipher.AEAD, error) {
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	return cipher.NewGCM(block)
}

func dialRelay(ctx context.Context, server, room string) (*relayTunnel, error) {
	token := base64.RawURLEncoding.EncodeToString(deriveKey([]byte(room), relayProtocol+"/routing", "", 16))
	url := "ws" + strings.TrimPrefix(strings.TrimRight(server, "/"), "http") + "/c/" + token + "/__alma_e2e__"
	ctx, cancel := context.WithTimeout(ctx, relayWait)
	defer cancel()
	conn, _, err := websocket.DefaultDialer.DialContext(ctx, url, nil)
	if err != nil {
		return nil, err
	}
	tunnel := &relayTunnel{conn: conn, seen: -1}
	if err := tunnel.handshake(room); err != nil {
		conn.Close()
		return nil, err
	}
	return tunnel, nil
}

func (t *relayTunnel) handshake(room string) error {
	own, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		return err
	}
	nonce := make([]byte, 16)
	rand.Read(nonce)
	enc := base64.RawURLEncoding
	t.conn.SetReadLimit(claimReplyMax)
	_ = t.conn.SetReadDeadline(time.Now().Add(relayWait))
	if err := t.conn.WriteJSON(map[string]string{"t": "hi", "epk": enc.EncodeToString(own.PublicKey().Bytes()), "n": enc.EncodeToString(nonce)}); err != nil {
		return err
	}
	var hi struct {
		T   string `json:"t"`
		EPK string `json:"epk"`
		N   string `json:"n"`
		CR  string `json:"cr"`
	}
	if err := t.conn.ReadJSON(&hi); err != nil {
		return err
	}
	peerRaw, err1 := enc.DecodeString(hi.EPK)
	peerNonce, err2 := enc.DecodeString(hi.N)
	confirm, err3 := enc.DecodeString(hi.CR)
	if hi.T != "hi" || err1 != nil || err2 != nil || err3 != nil {
		return errors.New("relay handshake: bad hello")
	}
	peer, err := ecdh.P256().NewPublicKey(peerRaw)
	if err != nil {
		return err
	}
	shared, err := own.ECDH(peer)
	if err != nil {
		return err
	}
	sum := sha256.Sum256([]byte(relayProtocol + string(own.PublicKey().Bytes()) + string(peerRaw) + string(nonce) + string(peerNonce)))
	label := func(name string) []byte { return deriveKey(shared, room, name+string(sum[:]), 32) }
	if subtle.ConstantTimeCompare(confirm, label("confirm-r|")) != 1 {
		return errors.New("relay handshake: authentication failed")
	}
	if err := t.conn.WriteJSON(map[string]string{"t": "ok", "ci": enc.EncodeToString(label("confirm-i|"))}); err != nil {
		return err
	}
	if t.send, err = gcm(label("c2s|")); err != nil {
		return err
	}
	t.recv, err = gcm(label("s2c|"))
	return err
}

func (t *relayTunnel) post(path string, body []byte) ([]byte, error) {
	idBytes := make([]byte, 8)
	rand.Read(idBytes)
	id := "h" + base64.RawURLEncoding.EncodeToString(idBytes)
	frame, err := json.Marshal(map[string]any{
		"t": "hreq", "id": id, "method": "POST", "path": path,
		"headers": map[string]string{"Content-Type": "application/json"},
		"b":       base64.StdEncoding.EncodeToString(body),
	})
	if err != nil {
		return nil, err
	}
	iv := make([]byte, 12)
	binary.BigEndian.PutUint64(iv[4:], t.sent)
	t.sent++
	if err := t.conn.WriteMessage(websocket.BinaryMessage, t.send.Seal(iv, iv, frame, nil)); err != nil {
		return nil, err
	}
	_ = t.conn.SetReadDeadline(time.Now().Add(relayWait))
	var out []byte
	for {
		kind, data, err := t.conn.ReadMessage()
		if err != nil {
			return nil, err
		}
		if kind != websocket.BinaryMessage || len(data) < 12 {
			continue
		}
		counter := int64(binary.BigEndian.Uint64(data[4:12]))
		if counter <= t.seen {
			return nil, errors.New("relay: replayed frame")
		}
		plain, err := t.recv.Open(nil, data[:12], data[12:], nil)
		if err != nil {
			return nil, err
		}
		t.seen = counter
		var reply struct {
			T  string `json:"t"`
			ID string `json:"id"`
			B  string `json:"b"`
		}
		if err := json.Unmarshal(plain, &reply); err != nil {
			return nil, err
		}
		if reply.ID != id {
			continue
		}
		switch reply.T {
		case "hchunk":
			chunk, err := base64.StdEncoding.DecodeString(reply.B)
			if err != nil || len(out)+len(chunk) > claimReplyMax {
				return nil, errors.New("relay: bad reply body")
			}
			out = append(out, chunk...)
		case "hend":
			return out, nil
		case "herr":
			return nil, errors.New("relay: request failed")
		}
	}
}

func claimPairCode(ctx context.Context, relay, code string, waiting func(computer, verify string)) (Computer, error) {
	tunnel, err := dialRelay(ctx, relay, "rove-pair-"+code)
	if err != nil {
		return Computer{}, err
	}
	defer tunnel.conn.Close()
	defer context.AfterFunc(ctx, func() { tunnel.conn.Close() })()
	idBytes := make([]byte, 16)
	rand.Read(idBytes)
	body, _ := json.Marshal(map[string]string{"id": hex.EncodeToString(idBytes), "userAgent": AppName + " (Macintosh)"})
	for {
		raw, err := tunnel.post("/pair/claim", body)
		if err != nil {
			return Computer{}, err
		}
		var reply struct {
			State  string `json:"state"`
			Verify string `json:"verify"`
			Computer
		}
		if err := json.Unmarshal(raw, &reply); err != nil {
			return Computer{}, err
		}
		switch reply.State {
		case "approved":
			return reply.Computer, nil
		case "pending":
			waiting(reply.Name, reply.Verify)
		default:
			return Computer{}, errPairDenied
		}
		select {
		case <-ctx.Done():
			return Computer{}, ctx.Err()
		case <-time.After(claimPoll):
		}
	}
}
