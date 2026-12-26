package icons

import (
	"encoding/base64"
	"net/url"
	"strings"

	"github.com/egoist/mygo/ui"
)

func DecodeDataURL(raw string) (ui.ImageSource, error) {
	if !strings.HasPrefix(raw, "data:") {
		return ui.DecodeImage([]byte(raw))
	}
	head, body, ok := strings.Cut(strings.TrimPrefix(raw, "data:"), ",")
	if !ok {
		return ui.DecodeImage([]byte(raw))
	}
	var data []byte
	var err error
	if strings.Contains(head, ";base64") {
		data, err = base64.StdEncoding.DecodeString(body)
		if err != nil {
			return nil, err
		}
	} else {
		text, err := url.QueryUnescape(body)
		if err != nil {
			return nil, err
		}
		data = []byte(text)
	}
	return ui.DecodeImage(data)
}
