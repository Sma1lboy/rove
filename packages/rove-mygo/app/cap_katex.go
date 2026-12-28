package main

import (
	"log"
	"os"
	"path/filepath"
	"strings"

	"github.com/egoist/mygo/ui"
)

// The fonts KaTeX draws formulas with, registered the first time a page asks for
// its style sheet, so an app without formulas never reads them.
var katex = capability{
	name: "katex",
	host: map[string]func(string){"katex-fonts": func(string) { onWindow(katexFonts) }},
}

var katexLoaded bool

func katexFonts() {
	if katexLoaded {
		return
	}
	katexLoaded = true
	files, _ := filepath.Glob(filepath.Join(os.Getenv("ROVE_MYGO_JS"), "fonts", "KaTeX_*.ttf"))
	for _, file := range files {
		family, _, _ := strings.Cut(filepath.Base(file), "-")
		if b, err := os.ReadFile(file); err != nil {
			log.Print("font: ", err)
		} else if err := ui.RegisterFont(b, family); err != nil {
			log.Print("font: ", file, ": ", err)
		}
	}
	log.Printf("KaTeX fonts: %d", len(files))
}
