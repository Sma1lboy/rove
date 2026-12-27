package mods

type Control struct {
	Kind   string
	Plugin string
	Pane   string
	Key    string
}

func (c Control) ID() string {
	return c.Kind + ":" + c.Plugin + "/" + c.Pane + "/" + c.Key
}

func Controls(panes []Pane) []Control {
	out := make([]Control, 0, 16)
	var walk func(node Node, plugin, pane string)
	walk = func(node Node, plugin, pane string) {
		switch node.Type {
		case "button", "input", "menu":
			out = append(out, Control{Kind: node.Type, Plugin: plugin, Pane: pane, Key: node.Key})
		case "box":
			for _, child := range node.Children {
				walk(child, plugin, pane)
			}
		}
	}
	for _, pane := range panes {
		walk(pane.Tree, pane.Plugin, pane.ID)
	}
	return out
}

func ResolveCursor(controls []Control, id string) Control {
	for _, c := range controls {
		if c.ID() == id {
			return c
		}
	}
	if len(controls) > 0 {
		return controls[0]
	}
	return Control{}
}

func MoveCursor(controls []Control, id string, delta int) Control {
	if len(controls) == 0 {
		return Control{}
	}
	at := 0
	found := false
	for i, c := range controls {
		if c.ID() == id {
			at = i
			found = true
			break
		}
	}
	if !found {
		at = 0
	}
	at = (at + delta + len(controls)) % len(controls)
	return controls[at]
}
