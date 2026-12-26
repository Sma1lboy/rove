package listparts

import (
	"math"
	"strconv"
)

func RelativeAge(ms, now float64) string {
	delta := now - ms
	if delta < 0 {
		delta = 0
	}
	minutes := int(math.Floor(delta / 60000))
	hours := minutes / 60
	days := hours / 24
	switch {
	case minutes < 1:
		return strconv.Itoa(int(delta/1000)) + "s"
	case hours < 1:
		return strconv.Itoa(minutes) + "m"
	case days < 1:
		return strconv.Itoa(hours) + "h"
	}
	return strconv.Itoa(days) + "d"
}
