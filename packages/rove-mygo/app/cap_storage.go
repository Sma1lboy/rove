package main

import (
	"encoding/json"
	"log"
	"os"
	"path/filepath"
	"sync"
	"time"
)

var storage = capability{
	name: "storage",
	host: map[string]func(string){"store": func(arg string) {
		var kv []string
		json.Unmarshal([]byte(arg), &kv)
		storeSet(kv)
	}},
	quit: storeFlush,
}

var storePath = os.Getenv("ROVE_MYGO_STORE")

var storeMu sync.Mutex

var stored = map[string]string{}

var storeWait *time.Timer

func storeLoad() string {
	if storePath != "" {
		if b, err := os.ReadFile(storePath); err == nil {
			if err := json.Unmarshal(b, &stored); err != nil {
				log.Print("unreadable storage, kept as .bad: ", err)
				os.Rename(storePath, storePath+".bad")
			}
		}
	}
	b, _ := json.Marshal(stored)
	return string(b)
}

func storeSet(kv []string) {
	storeMu.Lock()
	defer storeMu.Unlock()
	if len(kv) == 1 {
		delete(stored, kv[0])
	} else {
		stored[kv[0]] = kv[1]
	}
	if storePath != "" && storeWait == nil {
		storeWait = time.AfterFunc(300*time.Millisecond, storeFlush)
	}
}

func storeFlush() {
	storeMu.Lock()
	defer storeMu.Unlock()
	if storeWait == nil {
		return
	}
	storeWait.Stop()
	storeWait = nil
	b, _ := json.Marshal(stored)
	os.MkdirAll(filepath.Dir(storePath), 0o700)
	if err := os.WriteFile(storePath+"~", b, 0o600); err != nil {
		log.Print("storage not saved: ", err)
		return
	}
	os.Rename(storePath+"~", storePath)
}
