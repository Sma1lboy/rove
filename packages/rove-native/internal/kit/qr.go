package kit

import (
	"image"
	"image/color"
	"strings"

	"github.com/egoist/mygo/ui"
	qrcode "github.com/skip2/go-qrcode"
)

// QR draws link as a black-on-white pairing code, nil when there is nothing to draw.
func QR(link string) *ui.Bitmap {
	if strings.TrimSpace(link) == "" {
		return nil
	}
	qr, err := qrcode.New(link, qrcode.Medium)
	if err != nil {
		return nil
	}
	qr.DisableBorder = false
	bitmap := qr.Bitmap()
	if len(bitmap) == 0 {
		return nil
	}
	scale := 6
	pad := 4 * scale
	size := len(bitmap)*scale + pad*2
	img := image.NewRGBA(image.Rect(0, 0, size, size))
	white := color.RGBA{R: 255, G: 255, B: 255, A: 255}
	black := color.RGBA{R: 0, G: 0, B: 0, A: 255}
	for y := 0; y < size; y++ {
		for x := 0; x < size; x++ {
			img.SetRGBA(x, y, white)
		}
	}
	for y, row := range bitmap {
		for x, dark := range row {
			if !dark {
				continue
			}
			for dy := 0; dy < scale; dy++ {
				for dx := 0; dx < scale; dx++ {
					img.SetRGBA(pad+x*scale+dx, pad+y*scale+dy, black)
				}
			}
		}
	}
	return ui.NewBitmap(img)
}
