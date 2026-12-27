package settings

import (
	"strings"

	"rove-native/internal/i18n"
)

func firstNonEmpty(values ...string) string {
	for _, v := range values {
		if strings.TrimSpace(v) != "" {
			return v
		}
	}
	return ""
}

func labelOfT(prefix string) func(string) string {
	return func(v string) string { return i18n.T(prefix + v) }
}
