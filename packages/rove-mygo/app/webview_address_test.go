package main

import "testing"

func TestRovesOwnAddressIsRefusedByAnyName(t *testing.T) {
	const own = "http://127.0.0.1:7890"
	for link, opens := range map[string]bool{
		"http://127.0.0.1:7890/":         false,
		"http://localhost:7890/x":        false,
		"http://LOCALHOST.:7890/":        false,
		"http://rove.localhost:7890/":    false,
		"https://localhost:7890/":        false,
		"http://[::1]:7890/":             false,
		"http://[::ffff:127.0.0.1]:7890": false,
		"http://127.1:7890/":             false,
		"http://2130706433:7890/":        false,
		"http://0x7f.0.0.1:7890/":        false,
		"http://0.0.0.0:7890/":           false,
		"http://me@localhost:07890/":     false,
		"file:///etc/hosts":              false,
		"javascript:1":                   false,
		"http://localhost:7891/":         true,
		"http://localhost/":              true,
		"http://example.com:7890/":       true,
		"https://example.com/":           true,
	} {
		if othersPage(link, own) != opens {
			t.Errorf("%s: opens is %v, want %v", link, !opens, opens)
		}
	}
	if othersPage("http://localhost/", "http://127.0.0.1") {
		t.Error("port 80 left out is still port 80")
	}
	if othersPage("https://Rove.example/", "https://rove.example") || !othersPage("https://localhost/", "https://rove.example") {
		t.Error("a bridge elsewhere is known by its own name only")
	}
}
