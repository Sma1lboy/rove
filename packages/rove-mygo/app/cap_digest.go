package main

import (
	"crypto/sha1"
	"crypto/sha256"
	"crypto/sha512"
	"encoding/base64"
	"encoding/json"
	"hash"
	"strings"
)

var hashes = map[string]func() hash.Hash{
	"SHA-1": sha1.New, "SHA-256": sha256.New, "SHA-384": sha512.New384, "SHA-512": sha512.New,
}

var digest = capability{
	name: "digest",
	host: map[string]func(string){"digest": func(arg string) {
		part := strings.SplitN(arg, " ", 3)
		go func() {
			b, _ := base64.StdEncoding.DecodeString(part[2])
			h := hashes[part[1]]()
			h.Write(b)
			out, _ := json.Marshal([]any{atoi(part[0]), base64.StdEncoding.EncodeToString(h.Sum(nil))})
			jsCall("__digest", string(out))
		}()
	}},
}
