package files

import (
	"testing"

	"github.com/egoist/mygo/ui/editor"
)

func TestSyntaxLanguagesMatchPath(t *testing.T) {
	for _, path := range []string{"src/app.ts", "main.go", "package.json", "README.md", "style.css", "index.html", "script.py"} {
		if editor.LanguageFor(path) == nil {
			t.Errorf("LanguageFor(%q) is nil", path)
		}
	}
	m := &Model{}
	st := m.newCodeState("src/app.ts", "export const x = 1\n", "src/app.ts")
	if st.Buffer.Language() == nil {
		t.Fatalf("code editor has no language for .ts")
	}
	patches, err := editor.ParsePatch(sampleDiff("src/app.ts"))
	if err != nil || len(patches) == 0 {
		t.Fatalf("ParsePatch: %v", err)
	}
	var d editor.DiffState
	d.SetPatch(patches[0])
	if d.New.Language() == nil || d.Old.Language() == nil {
		t.Fatalf("diff sides lost their language: old=%v new=%v", d.Old.Language(), d.New.Language())
	}
	if got := editor.LanguageFor("notes.md"); got == nil {
		t.Fatalf("markdown source editor has no language")
	}
}
