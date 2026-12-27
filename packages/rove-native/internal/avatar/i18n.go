package avatar

import "rove-native/internal/i18n"

func init() {
	i18n.Register("avatar", zh, en)
}

var zh = map[string]string{
	"avatar.lookShape":       "形状",
	"avatar.lookColor":       "颜色",
	"avatar.pat":             "摸摸头",
	"avatar.customColor":     "自定义颜色",
	"avatar.shape.circle":    "圆",
	"avatar.shape.pebble":    "鹅卵石",
	"avatar.shape.squircle":  "圆角方",
	"avatar.shape.capsule":   "胶囊",
	"avatar.shape.triangle":  "三角",
	"avatar.shape.hexagon":   "六边形",
	"avatar.shape.cloud":     "云朵",
	"avatar.shape.droplet":   "水滴",
	"avatar.shape.square":    "方块",
	"avatar.shape.diamond":   "菱形",
	"avatar.shape.pentagon":  "五边形",
	"avatar.shape.ghost":     "幽灵",
	"avatar.shape.jellyfish": "水母",
	"avatar.shape.octopus":   "章鱼",
}

var en = map[string]string{
	"avatar.lookShape":       "Shape",
	"avatar.lookColor":       "Colour",
	"avatar.pat":             "Pat its head",
	"avatar.customColor":     "Custom colour",
	"avatar.shape.circle":    "Circle",
	"avatar.shape.pebble":    "Pebble",
	"avatar.shape.squircle":  "Squircle",
	"avatar.shape.capsule":   "Capsule",
	"avatar.shape.triangle":  "Triangle",
	"avatar.shape.hexagon":   "Hexagon",
	"avatar.shape.cloud":     "Cloud",
	"avatar.shape.droplet":   "Droplet",
	"avatar.shape.square":    "Square",
	"avatar.shape.diamond":   "Diamond",
	"avatar.shape.pentagon":  "Pentagon",
	"avatar.shape.ghost":     "Ghost",
	"avatar.shape.jellyfish": "Jellyfish",
	"avatar.shape.octopus":   "Octopus",
}
