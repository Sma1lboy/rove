package main

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strings"
	"sync"
)

var (
	dbWrites = make(chan string, 4096)
	dbDone   sync.WaitGroup
	dbOnce   sync.Once
)

var database = capability{
	name: "database",
	host: map[string]func(string){
		"idb":      func(line string) { dbDone.Add(1); dbWrites <- line },
		"idb-load": func(string) { dbLoad() },
	},
	start: func() {
		go func() {
			for line := range dbWrites {
				dbWrite(line)
				dbDone.Done()
			}
		}()
	},
	quit: func() { dbOnce.Do(dbDone.Wait) },
}

func dbDir() string {
	if storePath == "" {
		return ""
	}
	return filepath.Join(filepath.Dir(storePath), "idb")
}

func hashed(s string) string {
	sum := sha256.Sum256([]byte(s))
	return fmt.Sprintf("%x", sum[:16])
}

func dbWrite(line string) {
	dir := dbDir()
	if dir == "" {
		return
	}
	part := strings.SplitN(line, "\n", 3)
	if len(part) != 3 {
		return
	}
	store := filepath.Join(dir, hashed(part[0]))
	if part[1] == "" {
		os.RemoveAll(store)
		return
	}
	file := filepath.Join(store, hashed(part[1]))
	if part[2] == "" {
		os.Remove(file)
		return
	}
	os.MkdirAll(store, 0o700)
	err := os.WriteFile(file+"~", []byte(line), 0o600)
	if err == nil {
		err = os.Rename(file+"~", file)
	}
	if err != nil {
		log.Print("database not saved: ", err)
	}
}

func dbLoad() {
	dbDone.Wait()
	if dir := dbDir(); dir != "" {
		files, _ := filepath.Glob(filepath.Join(dir, "*", "*"))
		for _, file := range files {
			if strings.HasSuffix(file, "~") {
				continue
			}
			if b, err := os.ReadFile(file); err == nil {
				s, _ := json.Marshal(string(b))
				jsCall("__idb", string(s))
			}
		}
	}
	jsCall("__idb", "null")
}
