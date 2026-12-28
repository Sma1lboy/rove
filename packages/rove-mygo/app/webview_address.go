package main

/*
#include <arpa/inet.h>
#include <stdlib.h>
*/
import "C"

import (
	"net"
	"net/url"
	"strings"
	"unsafe"
)

// The bridge's own pages would be Rove inside Rove, as the desktop app says.
// This machine has many names, and the port tells its servers apart.
func othersPage(link, own string) bool {
	u, err := url.Parse(link)
	if err != nil || u.Scheme != "http" && u.Scheme != "https" || u.Hostname() == "" {
		return false
	}
	o, err := url.Parse(own)
	if err != nil || portOf(u) != portOf(o) {
		return err == nil
	}
	return !strings.EqualFold(u.Hostname(), o.Hostname()) && !(thisMachine(u.Hostname()) && thisMachine(o.Hostname()))
}

func portOf(u *url.URL) string {
	if p := u.Port(); p != "" {
		return strings.TrimLeft(p, "0")
	}
	return map[string]string{"http": "80", "https": "443"}[u.Scheme]
}

func thisMachine(host string) bool {
	host = strings.TrimSuffix(strings.ToLower(host), ".")
	if host == "localhost" || strings.HasSuffix(host, ".localhost") {
		return true
	}
	ip := net.ParseIP(host)
	if ip == nil {
		// 127.1, 2130706433 and 0x7f.1 are addresses to a browser too.
		text := C.CString(host)
		defer C.free(unsafe.Pointer(text))
		var in C.struct_in_addr
		if C.inet_aton(text, &in) == 0 {
			return false
		}
		b := (*[4]byte)(unsafe.Pointer(&in))
		ip = net.IPv4(b[0], b[1], b[2], b[3])
	}
	return ip.IsLoopback() || ip.IsUnspecified()
}
