package chat

import (
	"rove-native/internal/kit"
	"rove-native/internal/theme"
)

func (m *Model) setMarkdownTheme() {
	m.rich.Apply(m.app.Palettes.Peek(), kit.Type(m.app))
}

func (m *Model) applyPalettes(p theme.Palettes) {
	m.rich.Apply(p, kit.Type(m.app))
	m.themeGen.Set(m.themeGen.Peek() + 1)
}
