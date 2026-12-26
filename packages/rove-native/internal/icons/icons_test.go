package icons

import "testing"

func TestEveryIconParses(t *testing.T) {
	names := Names()
	if len(names) < 20 {
		t.Fatalf("icons = %d, want a shared set", len(names))
	}
	for _, name := range names {
		svg, ok := Lookup(name)
		if !ok || svg == nil {
			t.Errorf("icon %q missing", name)
		}
		if w, h := svg.Size(); w != 24 || h != 24 {
			t.Errorf("icon %q size = %vx%v, want 24x24", name, w, h)
		}
	}
	for _, name := range []string{"settings", "ghost", "inbox", "add", "message", "layout-sidebar-right", "paste-not-an-icon"} {
		_, ok := Lookup(name)
		want := name != "paste-not-an-icon"
		if ok != want {
			t.Errorf("Lookup(%q) = %v, want %v", name, ok, want)
		}
	}
}

func TestUnknownIconIsEmpty(t *testing.T) {
	if svg, ok := Lookup("missing"); ok || svg != nil {
		t.Fatalf("unknown icon resolved: %v %v", svg, ok)
	}
}
