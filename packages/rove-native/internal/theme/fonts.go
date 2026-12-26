package theme

import (
	_ "embed"

	"github.com/egoist/mygo/ui"
)

//go:embed fonts/JetBrainsMono-Regular.ttf
var jetBrainsMonoRegular []byte

//go:embed fonts/JetBrainsMono-Medium.ttf
var jetBrainsMonoMedium []byte

//go:embed fonts/JetBrainsMono-SemiBold.ttf
var jetBrainsMonoSemiBold []byte

//go:embed fonts/JetBrainsMono-Bold.ttf
var jetBrainsMonoBold []byte

//go:embed fonts/MapleMono-Regular.ttf
var mapleMonoRegular []byte

//go:embed fonts/MapleMono-Bold.ttf
var mapleMonoBold []byte

func RegisterFonts() error {
	for _, data := range [][]byte{jetBrainsMonoRegular, jetBrainsMonoMedium, jetBrainsMonoSemiBold, jetBrainsMonoBold} {
		if err := ui.RegisterFont(data, JetBrainsMonoFamily); err != nil {
			return err
		}
	}
	for _, data := range [][]byte{mapleMonoRegular, mapleMonoBold} {
		if err := ui.RegisterFont(data, MapleMonoFamily); err != nil {
			return err
		}
	}
	return nil
}
