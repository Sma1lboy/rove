package desktop

import (
	"encoding/json"
	"errors"
	"log"
	"net/url"
	"os"
	"path/filepath"
	"strings"

	"github.com/egoist/mygo"
)

type Computer struct {
	Server string `json:"server"`
	Code   string `json:"code"`
	Token  string `json:"token"`
	Name   string `json:"name,omitempty"`
}

func RemoteTarget(raw string) (*url.URL, error) {
	target, err := url.Parse(strings.TrimSpace(raw))
	if err != nil {
		return nil, errors.New("desktop: invalid computer url")
	}
	if target.Host == "" || (target.Scheme != "https" && target.Scheme != "http") {
		return nil, errors.New("desktop: only http or https addresses can be opened")
	}
	return target, nil
}

func OpenURL(raw string) error {
	target, err := RemoteTarget(raw)
	if err != nil {
		return err
	}
	return mygo.Shell.OpenExternal(target.String())
}

func OpenComputer(raw string) error {
	target, err := RemoteTarget(raw)
	if err != nil {
		return err
	}
	log.Printf("[rove-native] opening a paired computer through %s", target.Scheme+"://"+target.Host)
	return mygo.Shell.OpenExternal(target.String())
}

func HomeURL(bridgeURL string) string {
	return BridgeHTTPURL(bridgeURL)
}

func computersFile() (string, error) {
	dir, err := mygo.App.Path(mygo.PathUserData)
	if err != nil {
		return "", err
	}
	return filepath.Join(dir, "computers.json"), nil
}

func SavedComputers() []Computer {
	path, err := computersFile()
	if err != nil {
		return nil
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return nil
	}
	var list []Computer
	if json.Unmarshal(data, &list) != nil {
		return nil
	}
	out := list[:0]
	for _, c := range list {
		if c.Server != "" && c.Code != "" && c.Token != "" {
			out = append(out, c)
		}
	}
	return out
}

func RememberComputer(c Computer) error {
	if c.Server == "" || c.Code == "" || c.Token == "" {
		return errors.New("desktop: a computer needs server, code and token")
	}
	old := SavedComputers()
	next := make([]Computer, 0, len(old)+1)
	for _, item := range old {
		if item.Server == c.Server && item.Code == c.Code {
			continue
		}
		next = append(next, item)
	}
	next = append([]Computer{c}, next...)
	path, err := computersFile()
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	data, err := json.Marshal(next)
	if err != nil {
		return err
	}
	return os.WriteFile(path, data, 0o600)
}

func ForgetComputer(server, code string) error {
	old := SavedComputers()
	next := old[:0]
	for _, item := range old {
		if item.Server == server && item.Code == code {
			continue
		}
		next = append(next, item)
	}
	path, err := computersFile()
	if err != nil {
		return err
	}
	data, err := json.Marshal(next)
	if err != nil {
		return err
	}
	return os.WriteFile(path, data, 0o600)
}
