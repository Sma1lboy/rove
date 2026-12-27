package kanban

import (
	"slices"
	"strings"
	"unicode"

	"golang.org/x/text/collate"
	"golang.org/x/text/language"

	"rove-native/internal/i18n"
)

func pathOrder(locale string) func(a, b string) int {
	coll := collate.New(language.Make(locale))
	hanFirst := strings.HasPrefix(locale, "zh")
	return func(a, b string) int {
		if hanFirst {
			left, right := []rune(a), []rune(b)
			for i := 0; i < len(left) && i < len(right); i++ {
				if left[i] == right[i] {
					continue
				}
				x, y := unicode.Is(unicode.Han, left[i]), unicode.Is(unicode.Han, right[i])
				if x != y && unicode.IsLetter(left[i]) && unicode.IsLetter(right[i]) {
					if x {
						return -1
					}
					return 1
				}
				break
			}
		}
		return coll.CompareString(a, b)
	}
}

func sortBoards(boards []Board) {
	order := pathOrder(i18n.LocalePeek())
	slices.SortStableFunc(boards, func(a, b Board) int { return order(a.RepoRoot, b.RepoRoot) })
}
