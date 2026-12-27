package artifacts

import (
	"math"
	"regexp"
	"sort"
	"strconv"
	"strings"

	"golang.org/x/text/collate"
	"golang.org/x/text/language"
)

var (
	groupedRe  = regexp.MustCompile(`^[-+]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$`)
	numberRe   = regexp.MustCompile(`^[-+]?(?:\d|\.\d)[\d.eE+-]*$`)
	currencyRe = regexp.MustCompile(`^([-+]?)[$€£¥￥]\s?`)
)

func numberIn(cell string) (float64, bool) {
	text := strings.TrimSpace(cell)
	if text == "" {
		return 0, false
	}
	text = currencyRe.ReplaceAllString(text, "$1")
	text = strings.TrimSuffix(strings.TrimSuffix(text, "%"), " ")
	if groupedRe.MatchString(text) {
		text = strings.ReplaceAll(text, ",", "")
	}
	if !numberRe.MatchString(text) {
		return 0, false
	}
	n, err := strconv.ParseFloat(text, 64)
	if err != nil || math.IsNaN(n) {
		return 0, false
	}
	return n, true
}

type tableFilter struct {
	Column int
	Op     string
	Value  string
}

func filterOn(f tableFilter) bool {
	if f.Op == "empty" || f.Op == "filled" {
		return true
	}
	return strings.TrimSpace(f.Value) != ""
}

type tableSort struct {
	Column int
	Down   bool
}

type tableAsk struct {
	query   string
	filters []tableFilter
	sort    *tableSort
	header  bool
}

var filterOps = []string{"contains", "lacks", "is", "above", "below", "empty", "filled"}

func tableOrder(tb *table, ask tableAsk) []int {
	query := strings.ToLower(strings.TrimSpace(ask.query))
	if query == "" && len(ask.filters) == 0 && ask.sort == nil {
		return nil
	}
	// rove-web's Intl.Collator {numeric, sensitivity: "base"}.
	order := collate.New(language.Und, collate.Numeric, collate.IgnoreCase, collate.IgnoreDiacritics)
	hit := func(row int) bool {
		for col := range tableCellsIn(tb, row) {
			if strings.Contains(strings.ToLower(tableCellText(tb, row, col)), query) {
				return true
			}
		}
		return false
	}
	pass := func(f tableFilter, cell string) bool {
		switch f.Op {
		case "empty":
			return strings.TrimSpace(cell) == ""
		case "filled":
			return strings.TrimSpace(cell) != ""
		}
		want := strings.ToLower(strings.TrimSpace(f.Value))
		if want == "" {
			return true
		}
		lower := strings.ToLower(cell)
		switch f.Op {
		case "contains":
			return strings.Contains(lower, want)
		case "lacks":
			return !strings.Contains(lower, want)
		case "is":
			return strings.ToLower(strings.TrimSpace(cell)) == want
		case "above", "below":
			if strings.TrimSpace(cell) == "" {
				return false
			}
			sign := 1.0
			if f.Op == "below" {
				sign = -1
			}
			limit, ok := numberIn(want)
			if !ok {
				return float64(order.CompareString(cell, want))*sign > 0
			}
			n, ok := numberIn(cell)
			return ok && (n-limit)*sign > 0
		}
		return true
	}
	first := 0
	if ask.header {
		first = 1
	}
	picked := make([]int, 0) // never nil: nil means "file order, every row"
	for row := first; row < tb.rows; row++ {
		ok := true
		for _, f := range ask.filters {
			if !pass(f, tableCellText(tb, row, f.Column)) {
				ok = false
				break
			}
		}
		if ok && (query == "" || hit(row)) {
			picked = append(picked, row)
		}
	}
	if ask.sort == nil {
		return picked
	}
	sortCol := ask.sort.Column
	down := ask.sort.Down
	type keyed struct {
		row    int
		text   string
		number float64
		rank   int
	}
	items := make([]keyed, len(picked))
	for i, row := range picked {
		text := strings.TrimSpace(tableCellText(tb, row, sortCol))
		n, ok := numberIn(text)
		rank := 1
		if text == "" {
			rank = 2
		} else if ok {
			rank = 0
		}
		items[i] = keyed{row: row, text: text, number: n, rank: rank}
	}
	sort.SliceStable(items, func(i, j int) bool {
		a, b := items[i], items[j]
		if a.rank == 2 || b.rank == 2 {
			if a.rank == b.rank {
				return a.row < b.row
			}
			return a.rank < b.rank
		}
		var by int
		if a.rank != b.rank {
			by = a.rank - b.rank
		} else if a.rank == 0 {
			switch {
			case a.number < b.number:
				by = -1
			case a.number > b.number:
				by = 1
			}
		} else {
			by = order.CompareString(a.text, b.text)
		}
		if down {
			by = -by
		}
		if by != 0 {
			return by < 0
		}
		return a.row < b.row
	})
	out := make([]int, len(items))
	for i, it := range items {
		out[i] = it.row
	}
	return out
}
