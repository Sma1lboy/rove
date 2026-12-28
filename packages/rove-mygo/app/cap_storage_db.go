package main

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
)

var (
	dbJobs = make(chan func(), 4096)
	dbDone sync.WaitGroup
	dbOnce sync.Once
)

var blobRef = regexp.MustCompile(`"\$blob":"([0-9a-f-]+)"`)

func dbJob(do func()) {
	dbDone.Add(1)
	dbJobs <- do
}

var database = capability{
	name: "database",
	host: map[string]func(string){
		"idb":      func(line string) { dbJob(func() { dbWrite(line) }) },
		"idb-blob": func(arg string) { dbJob(func() { dbWriteBlob(arg) }) },
		"idb-read": func(arg string) { dbJob(func() { dbReadBlob(arg) }) },
		"idb-load": func(string) { dbJob(dbLoad) },
	},
	start: func() {
		go func() {
			for do := range dbJobs {
				do()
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

func blobPath(id string) string { return filepath.Join(dbDir(), "blobs", filepath.Base(id)) }

func refsIn(b []byte) []string {
	var ids []string
	for _, m := range blobRef.FindAllSubmatch(b, -1) {
		ids = append(ids, string(m[1]))
	}
	return ids
}

func writeWhole(file string, b []byte) {
	os.MkdirAll(filepath.Dir(file), 0o700)
	err := os.WriteFile(file+"~", b, 0o600)
	if err == nil {
		err = os.Rename(file+"~", file)
	}
	if err != nil {
		log.Print("database not saved: ", err)
	}
}

func dropBlobsOf(files []string, keep string) {
	for _, file := range files {
		old, err := os.ReadFile(file)
		if err != nil {
			continue
		}
		for _, id := range refsIn(old) {
			if !strings.Contains(keep, id) {
				os.Remove(blobPath(id))
			}
		}
	}
}

func dbWrite(line string) {
	dir := dbDir()
	if dir == "" {
		return
	}
	part := strings.SplitN(line, "\n", 3)
	var name []string
	if len(part) != 3 || json.Unmarshal([]byte(part[0]), &name) != nil || len(name) != 2 {
		return
	}
	db := filepath.Join(dir, hashed(name[0]))
	store := filepath.Join(db, hashed(name[1]))
	if part[1] == "" {
		whole, pattern := store, filepath.Join(store, "*")
		if name[1] == "" {
			whole, pattern = db, filepath.Join(db, "*", "*")
		}
		files, _ := filepath.Glob(pattern)
		dropBlobsOf(files, "")
		os.RemoveAll(whole)
		return
	}
	file := filepath.Join(store, hashed(part[1]))
	dropBlobsOf([]string{file}, part[2])
	if part[2] == "" {
		os.Remove(file)
		return
	}
	writeWhole(file, []byte(line))
}

func dbWriteBlob(arg string) {
	id, text, _ := strings.Cut(arg, " ")
	if b, err := base64.StdEncoding.DecodeString(text); err == nil && dbDir() != "" {
		writeWhole(blobPath(id), b)
	}
}

func dbReadBlob(arg string) {
	req, id, _ := strings.Cut(arg, " ")
	var bytes any
	if b, err := os.ReadFile(blobPath(id)); err == nil {
		bytes = base64.StdEncoding.EncodeToString(b)
	}
	out, _ := json.Marshal([]any{atoi(req), bytes})
	jsCall("__idbRead", string(out))
}

func dbLoad() {
	dir := dbDir()
	if dir != "" {
		for _, pattern := range []string{"blobs/*~", "*/*/*~"} {
			torn, _ := filepath.Glob(filepath.Join(dir, pattern))
			for _, file := range torn {
				os.Remove(file)
			}
		}
		used := map[string]bool{}
		files, _ := filepath.Glob(filepath.Join(dir, "*", "*", "*"))
		for _, file := range files {
			if b, err := os.ReadFile(file); err == nil {
				for _, id := range refsIn(b) {
					used[id] = true
				}
				s, _ := json.Marshal(string(b))
				jsCall("__idb", string(s))
			}
		}
		blobs, _ := filepath.Glob(filepath.Join(dir, "blobs", "*"))
		for _, file := range blobs {
			if !used[filepath.Base(file)] {
				os.Remove(file)
			}
		}
	}
	jsCall("__idb", fmt.Sprint(dir != ""))
}
