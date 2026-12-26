package composer

import (
	"path/filepath"
	"regexp"
	"strings"

	"rove-native/internal/feature"
)

var (
	attachRefRe    = regexp.MustCompile(`(?m)^(images|pdf|files)\[\d+\]: ([^\r\n]+)\r?\n?`)
	storedPrefixRe = regexp.MustCompile(`^attach-\d{8}-[^-.]+-`)
	imageExtRe     = regexp.MustCompile(`(?i)\.(png|jpe?g|gif|webp)$`)
)

func splitAttachments(text string) (string, []feature.Attachment) {
	locs := attachRefRe.FindAllStringSubmatchIndex(text, -1)
	if len(locs) == 0 {
		return text, nil
	}
	atts := make([]feature.Attachment, 0, len(locs))
	var b strings.Builder
	last := 0
	for _, m := range locs {
		b.WriteString(text[last:m[0]])
		last = m[1]
		label := text[m[2]:m[3]]
		path := strings.TrimSpace(text[m[4]:m[5]])
		name := filepath.Base(path)
		name = storedPrefixRe.ReplaceAllString(name, "")
		kind := "file"
		switch {
		case label == "images" || imageExtRe.MatchString(path):
			kind = "image"
		case label == "pdf" || strings.EqualFold(filepath.Ext(path), ".pdf"):
			kind = "pdf"
		}
		atts = append(atts, feature.Attachment{Name: name, Path: path, Kind: kind})
	}
	b.WriteString(text[last:])
	return strings.TrimSpace(b.String()), atts
}
