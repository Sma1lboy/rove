package textdoc

import (
	"encoding/json"
	"os"
	"path/filepath"
	"sync"
)

type Draft struct {
	Text     string `json:"text"`
	Base     string `json:"base,omitempty"`
	Held     string `json:"held,omitempty"`
	Sent     string `json:"sent,omitempty"`
	Sending  bool   `json:"sending,omitempty"` // Sent is set, empty or not
	Encoding string `json:"encoding,omitempty"`
	Kept     string `json:"kept,omitempty"`
}

type Drafts struct {
	mu     sync.Mutex
	path   string
	items  map[string]Draft
	failed bool
}

func NewDrafts(stateDir string) *Drafts {
	d := &Drafts{items: map[string]Draft{}}
	if stateDir == "" {
		return d
	}
	d.path = filepath.Join(stateDir, "text-drafts.json")
	data, err := os.ReadFile(d.path)
	if err == nil {
		_ = json.Unmarshal(data, &d.items)
	}
	if d.items == nil {
		d.items = map[string]Draft{}
	}
	return d
}

func (d *Drafts) load(slot string) (Draft, bool) {
	d.mu.Lock()
	defer d.mu.Unlock()
	v, ok := d.items[slot]
	return v, ok
}

func (d *Drafts) set(slot string, v Draft) (stored bool) {
	d.mu.Lock()
	changed := d.items[slot] != v || d.failed
	d.items[slot] = v
	d.mu.Unlock()
	if changed {
		d.flush()
	}
	d.mu.Lock()
	defer d.mu.Unlock()
	return !d.failed
}

func (d *Drafts) clear(slot string) {
	d.mu.Lock()
	_, ok := d.items[slot]
	if ok {
		delete(d.items, slot)
	}
	d.mu.Unlock()
	if ok {
		d.flush()
	}
}

func (d *Drafts) Move(from, to string) {
	if from == to {
		return
	}
	d.mu.Lock()
	v, ok := d.items[from]
	if _, taken := d.items[to]; ok && !taken {
		delete(d.items, from)
		d.items[to] = v
	}
	d.mu.Unlock()
	if ok {
		d.flush()
	}
}

func (d *Drafts) Has(slot string) bool {
	d.mu.Lock()
	defer d.mu.Unlock()
	_, ok := d.items[slot]
	return ok
}

func (d *Drafts) flush() {
	if d.path == "" {
		return
	}
	d.mu.Lock()
	defer d.mu.Unlock()
	d.failed = d.write() != nil
}

func (d *Drafts) write() error {
	data, err := json.Marshal(d.items)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(d.path), 0o700); err != nil {
		return err
	}
	tmp := d.path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, d.path)
}
