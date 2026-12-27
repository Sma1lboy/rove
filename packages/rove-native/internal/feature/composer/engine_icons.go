package composer

import (
	"github.com/egoist/mygo/ui"

	"rove-native/internal/icons"
)

type rawEnginePath = icons.RawEnginePath

type rawEngineIcon = icons.RawEngineIcon

type engineIcon struct {
	svg *ui.SVG
	img ui.ImageSource
}

func engineIconEqual(a, b engineIcon) bool {
	return a.svg == b.svg && a.img == b.img
}
