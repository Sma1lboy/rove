package mods

import (
	"encoding/json"
	"regexp"
)

const (
	maxTreeNodes = 400
	maxTreeDepth = 12
)

var (
	keyRe    = regexp.MustCompile(`^[A-Za-z0-9._:-]{1,64}$`)
	promptRe = regexp.MustCompile(`^[A-Za-z0-9-]{1,64}$`)
)

func ParsePanes(raw []byte) []Pane {
	var payload struct {
		Panes []json.RawMessage `json:"panes"`
	}
	if len(raw) == 0 || json.Unmarshal(raw, &payload) != nil {
		return nil
	}
	out := make([]Pane, 0, len(payload.Panes))
	for _, item := range payload.Panes {
		var pane Pane
		if json.Unmarshal(item, &pane) != nil || pane.Plugin == "" || pane.ID == "" || pane.Title == "" {
			continue
		}
		seen := map[string]bool{}
		nodes := 0
		tree, ok := validateNode(pane.Tree, 1, &nodes, seen)
		if !ok {
			continue
		}
		pane.Tree = tree
		out = append(out, pane)
	}
	return out
}

func ParsePrompt(raw []byte) (*Prompt, bool) {
	var prompt Prompt
	if len(raw) == 0 || json.Unmarshal(raw, &prompt) != nil {
		return nil, false
	}
	if !promptRe.MatchString(prompt.PromptID) || prompt.Title == "" {
		return nil, false
	}
	return &prompt, true
}

func validTone(tone string) bool {
	switch tone {
	case "", "info", "success", "warning", "error", "muted":
		return true
	}
	return false
}

func validSpace(v int) bool {
	return v >= 0 && v <= 3
}

func claimKey(key string, seen map[string]bool) bool {
	if !keyRe.MatchString(key) || seen[key] {
		return false
	}
	seen[key] = true
	return true
}

func validateNode(n Node, depth int, nodes *int, seen map[string]bool) (Node, bool) {
	if depth > maxTreeDepth {
		return Node{}, false
	}
	*nodes++
	if *nodes > maxTreeNodes || !validTone(n.Tone) {
		return Node{}, false
	}
	switch n.Type {
	case "text":
		if len(n.Text) > 4000 {
			return Node{}, false
		}
		return n, true
	case "button":
		if len(n.Label) == 0 || len(n.Label) > 80 || !claimKey(n.Key, seen) {
			return Node{}, false
		}
		return n, true
	case "input":
		if !claimKey(n.Key, seen) || len(n.Placeholder) > 4000 || len(n.Value) > 4000 {
			return Node{}, false
		}
		return n, true
	case "menu":
		if len(n.Label) == 0 || len(n.Label) > 80 || !claimKey(n.Key, seen) {
			return Node{}, false
		}
		if len(n.Items) == 0 && n.Other == nil {
			return Node{}, false
		}
		items := make([]MenuItem, 0, len(n.Items))
		for _, item := range n.Items {
			if len(item.Label) == 0 || len(item.Label) > 80 || !claimKey(item.Key, seen) {
				return Node{}, false
			}
			items = append(items, item)
		}
		n.Items = items
		if n.Other != nil {
			if len(n.Other.Label) == 0 || len(n.Other.Label) > 80 || !claimKey(n.Other.Key, seen) ||
				len(n.Other.Placeholder) > 4000 {
				return Node{}, false
			}
		}
		return n, true
	case "box":
		if n.Direction != "" && n.Direction != "row" && n.Direction != "column" {
			return Node{}, false
		}
		if !validSpace(n.Gap) || !validSpace(n.Padding) {
			return Node{}, false
		}
		children := make([]Node, 0, len(n.Children))
		for _, child := range n.Children {
			valid, ok := validateNode(child, depth+1, nodes, seen)
			if !ok {
				return Node{}, false
			}
			children = append(children, valid)
		}
		n.Children = children
		return n, true
	}
	return Node{}, false
}
