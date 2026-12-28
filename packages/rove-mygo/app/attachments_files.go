package main

import (
	"encoding/base64"
	"errors"
	"io"
	"log"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
)

type handed struct {
	path  string
	data  []byte
	size  int64
	mtime int64
}

var handedMu sync.Mutex

var handedFiles = map[int]handed{}

var handedNext int

type fileInfo struct {
	ID    int    `json:"id"`
	Name  string `json:"name"`
	Size  int64  `json:"size"`
	MTime int64  `json:"mtime"`
	Type  string `json:"type"`
}

func keep(h handed, name string) fileInfo {
	handedMu.Lock()
	defer handedMu.Unlock()
	handedNext++
	handedFiles[handedNext] = h
	return fileInfo{handedNext, name, h.size, h.mtime, mimeOf(name)}
}

func handOver(paths []string) []fileInfo {
	out := []fileInfo{}
	for _, p := range paths {
		st, err := os.Stat(p)
		if err != nil {
			log.Print(err)
			continue
		}
		h := handed{path: p, size: st.Size(), mtime: st.ModTime().UnixMilli()}
		if st.IsDir() {
			h.size = 0
		}
		out = append(out, keep(h, filepath.Base(p)))
	}
	return out
}

const longestRead = 8 << 20

func readHanded(id int, from, to int64) ([]byte, error) {
	handedMu.Lock()
	h, ok := handedFiles[id]
	handedMu.Unlock()
	if !ok || from < 0 || to < from || to > h.size || to-from > longestRead {
		return nil, errors.New("no such file or range")
	}
	if h.data != nil {
		return h.data[from:to], nil
	}
	f, err := os.Open(h.path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	if st, err := f.Stat(); err != nil || st.Size() != h.size || st.ModTime().UnixMilli() != h.mtime {
		return nil, errors.New("the file changed after it was chosen")
	}
	b := make([]byte, to-from)
	if _, err := f.ReadAt(b, from); err != nil && err != io.EOF {
		return nil, err
	}
	return b, nil
}

func fileRead(arg string) {
	f := strings.Fields(arg)
	if len(f) != 4 {
		return
	}
	req, id := atoi(f[0]), atoi(f[1])
	from, _ := strconv.ParseInt(f[2], 10, 64)
	to, _ := strconv.ParseInt(f[3], 10, 64)
	go func() {
		b, err := readHanded(id, from, to)
		if err != nil {
			log.Print("file not read: ", err)
			send(map[string]any{"t": "file-read", "req": req, "error": err.Error()})
			return
		}
		jsCall("__fileRead", `[`+strconv.Itoa(req)+`,"`+base64.StdEncoding.EncodeToString(b)+`"]`)
	}()
}

var mimeTypes = map[string]string{
	"png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "gif": "image/gif", "webp": "image/webp",
	"svg": "image/svg+xml", "bmp": "image/bmp", "ico": "image/x-icon", "tif": "image/tiff", "tiff": "image/tiff",
	"heic": "image/heic", "avif": "image/avif", "pdf": "application/pdf", "txt": "text/plain", "md": "text/markdown",
	"html": "text/html", "css": "text/css", "csv": "text/csv", "js": "text/javascript", "json": "application/json",
	"xml": "text/xml", "zip": "application/zip", "gz": "application/gzip", "mp3": "audio/mpeg", "wav": "audio/wav",
	"m4a": "audio/x-m4a", "mp4": "video/mp4", "mov": "video/quicktime", "webm": "video/webm",
}

func mimeOf(name string) string {
	return mimeTypes[strings.ToLower(strings.TrimPrefix(filepath.Ext(name), "."))]
}
