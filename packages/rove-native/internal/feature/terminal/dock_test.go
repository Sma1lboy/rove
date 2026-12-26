package terminal

import "testing"

func TestFilterInput(t *testing.T) {
	cases := []struct {
		name      string
		data      string
		replaying bool
		want      string
	}{
		{"host answered live", "\x1b[?1;2c", false, ""},
		{"decrqm answered live", "\x1b[?2004;2$y", false, ""},
		{"scheme answered live", "\x1b[?997;2n", false, ""},
		{"fg color answered live", "\x1b]10;rgb:fafa/f9f9/f5f5\x07", false, ""},
		{"bg color answered live", "\x1b]11;rgb:1414/1414/1313\x1b\\", false, ""},
		{"typing glued to answered", "a\x1b[?1;2cb", false, "ab"},
		{"cursor position live", "\x1b[12;1R", false, "\x1b[12;1R"},
		{"kitty query live", "\x1b[?0u", false, "\x1b[?0u"},
		{"da2 live", "\x1b[>0;276;0c", false, "\x1b[>0;276;0c"},
		{"dsr live", "\x1b[0n", false, "\x1b[0n"},
		{"focus live", "\x1b[I", false, "\x1b[I"},
		{"graphics live", "\x1b_Gi=31;OK\x1b\\", false, "\x1b_Gi=31;OK\x1b\\"},
		{"reports dropped in replay", "\x1b[?1;2c\x1b[12;1R\x1b[?2004;2$y\x1b[?0u\x1b]11;rgb:1414/1414/1313\x1b\\\x1bP>|xterm.js(6.0.0)\x1b\\", true, ""},
		{"keys kept in replay", "\x03", true, "\x03"},
		{"arrows kept in replay", "\x1b[A", true, "\x1b[A"},
		{"kitty escape kept in replay", "\x1b[27u", true, "\x1b[27u"},
		{"plain kept in replay", "q", true, "q"},
		{"graphics dropped in replay", "\x1b_Gi=31;OK\x1b\\", true, ""},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := string(filterInput([]byte(tc.data), tc.replaying))
			if got != tc.want {
				t.Fatalf("filterInput(%q, %v) = %q, want %q", tc.data, tc.replaying, got, tc.want)
			}
		})
	}
}

func TestShownKeys(t *testing.T) {
	if got := shownKeys("a\r\n\t\x7f\x1b\x01"); got != "a⏎⏎⇥⌫⎋^A" {
		t.Fatalf("shownKeys = %q", got)
	}
	long := ""
	for range 60 {
		long += "字"
	}
	got := []rune(shownKeys(long))
	if len(got) != shownKeysTo+1 || got[len(got)-1] != '…' {
		t.Fatalf("shownKeys truncation = %q", string(got))
	}
}

func TestSplitUTF8(t *testing.T) {
	s := "ab中文cd"
	head, tail := splitUTF8(s, 5)
	if head != "ab中" || tail != "文cd" {
		t.Fatalf("splitUTF8 = %q, %q", head, tail)
	}
	head, tail = splitUTF8("abc", 10)
	if head != "abc" || tail != "" {
		t.Fatalf("short splitUTF8 = %q, %q", head, tail)
	}
}
