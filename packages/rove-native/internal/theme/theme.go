package theme

import (
	"math"

	"github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/markdown"
	"github.com/egoist/mygo/ui/syntax"

	"rove-native/internal/bridge"
)

type Palette struct {
	Dark bool

	Paper, Sidebar, Surface, Inset, Menu       style.Color
	Line, LineFaint, LineActive, LineSubtle    style.Color
	Ink, Muted, Subtle                         style.Color
	Accent, AccentHover, AccentSoft, Hover     style.Color
	Error, Warning, Success, Info, Merged      style.Color
	DiffAdded, DiffRemoved                     style.Color
	DiffAddedBg, DiffRemovedBg                 style.Color
	SyntaxComment, SyntaxString, SyntaxKeyword style.Color
	SyntaxNumber, SyntaxFunction, SyntaxType   style.Color
	SyntaxOperator                             style.Color
	Focus                                      style.Color
	FontFamily                                 string
}

type Palettes struct {
	Light, Dark Palette
}

func Active(p Palettes, mode string, systemDark bool) Palette {
	switch mode {
	case "dark":
		return p.Dark
	case "light":
		return p.Light
	}
	if systemDark {
		return p.Dark
	}
	return p.Light
}

func DefaultPalettes() Palettes {
	return Palettes{Light: fromMyGo(false, ui.LightTheme()), Dark: fromMyGo(true, ui.DarkTheme())}
}

func PalettesFrom(reply bridge.PrefsReply, focusAccent string) Palettes {
	lightName := reply.String("themeLight")
	darkName := reply.String("themeDark")
	if lightName == "" {
		lightName = reply.String("theme")
	}
	if darkName == "" {
		darkName = reply.String("theme")
	}
	names := map[string]bridge.ThemeEntry{}
	for _, t := range reply.Themes {
		names[t.Name] = t
	}
	slotsOf := func(entry bridge.ThemeEntry, mode string) map[string]string {
		if mode == "light" {
			return entry.Light
		}
		return entry.Dark
	}
	pick := func(name, mode string) map[string]string {
		for _, candidate := range []string{name, "claude"} {
			if entry, ok := names[candidate]; ok {
				if slots := slotsOf(entry, mode); len(slots) > 0 {
					return slots
				}
			}
		}
		for _, entry := range reply.Themes {
			if slots := slotsOf(entry, mode); len(slots) > 0 {
				return slots
			}
		}
		return nil
	}
	family := func(name string) string {
		if entry, ok := names[name]; ok {
			return entry.FontFamily
		}
		return names["claude"].FontFamily
	}
	colorblind := reply.String("colorblind") == "on"
	out := DefaultPalettes()
	if slots := pick(lightName, "light"); slots != nil {
		out.Light = FromSlots(false, focusAccent, colorblind, slots)
	}
	if slots := pick(darkName, "dark"); slots != nil {
		out.Dark = FromSlots(true, focusAccent, colorblind, slots)
	}
	out.Light.FontFamily, out.Dark.FontFamily = family(lightName), family(darkName)
	return out
}

func FromSlots(dark bool, focusAccent string, colorblind bool, slots map[string]string) Palette {
	paper := colorSlot(slots, "#141413", "background")
	if !paper.IsSet() {
		paper = style.Hex("#141413")
	}
	surface := colorSlot(slots, "", "backgroundPanel")
	if !surface.IsSet() {
		surface = paper
	}
	inset := colorSlot(slots, "", "backgroundElement")
	if !inset.IsSet() {
		inset = surface
	}
	menu := colorSlot(slots, "", "backgroundMenu")
	if !menu.IsSet() {
		menu = inset
	}
	line := colorSlot(slots, "", "border")
	if !line.IsSet() {
		line = surface
	}
	lineActive := colorSlot(slots, "", "borderActive")
	if !lineActive.IsSet() {
		lineActive = line
	}
	lineSubtle := colorSlot(slots, "", "borderSubtle")
	if !lineSubtle.IsSet() {
		lineSubtle = line
	}
	ink := colorSlot(slots, "", "text")
	if !ink.IsSet() {
		ink = style.RGB(255, 255, 255)
	}
	textMuted := colorSlot(slots, "", "textMuted")
	if !textMuted.IsSet() {
		textMuted = ink
	}
	diffLine := colorSlot(slots, "", "diffLineNumber")
	if !diffLine.IsSet() {
		diffLine = textMuted
	}
	primary := colorSlot(slots, "", "primary")
	if !primary.IsSet() {
		primary = ink
	}
	secondary := colorSlot(slots, "", "secondary")
	if !secondary.IsSet() {
		secondary = primary
	}
	success := colorSlot(slots, "", "success")
	if !success.IsSet() {
		success = ink
	}
	warning := colorSlot(slots, "", "warning")
	if !warning.IsSet() {
		warning = ink
	}
	errColor := colorSlot(slots, "", "error")
	if !errColor.IsSet() {
		errColor = ink
	}
	info := colorSlot(slots, "", "info")
	if !info.IsSet() {
		info = primary
	}
	syntaxType := colorSlot(slots, "", "syntaxType")
	if !syntaxType.IsSet() {
		syntaxType = info
	}
	diffAdded := colorSlot(slots, "", "diffAdded")
	if !diffAdded.IsSet() {
		diffAdded = success
	}
	diffRemoved := colorSlot(slots, "", "diffRemoved")
	if !diffRemoved.IsSet() {
		diffRemoved = errColor
	}
	diffAddedBg := colorSlot(slots, "", "diffAddedBg")
	if !diffAddedBg.IsSet() {
		diffAddedBg = diffAdded.Alpha(0.10)
	}
	diffRemovedBg := colorSlot(slots, "", "diffRemovedBg")
	if !diffRemovedBg.IsSet() {
		diffRemovedBg = diffRemoved.Alpha(0.10)
	}

	if colorblind {
		diffAdded = colorSlotOr(slots, diffAdded, "diffAddedColorblind")
		diffAddedBg = colorSlotOr(slots, diffAddedBg, "diffAddedBgColorblind")
	}
	focus := primary
	switch focusAccent {
	case "success":
		focus = success
	case "info":
		focus = info
	}

	surfaces := []style.Color{paper, surface, inset, menu}
	subtle := legibleOn(diffLine, surfaces, func(style.Color) float64 { return 4.5 })
	muted := legibleOn(textMuted, surfaces, func(s style.Color) float64 {
		return math.Max(4.5, contrast(subtle, s)*1.1)
	})
	p := Palette{
		Dark:          dark,
		Paper:         paper,
		Sidebar:       sidebarOf(paper),
		Surface:       surface,
		Inset:         inset,
		Menu:          menu,
		Line:          line,
		LineFaint:     line.Alpha(0.5),
		LineActive:    lineActive,
		LineSubtle:    lineSubtle,
		Ink:           ink,
		Muted:         muted,
		Subtle:        subtle,
		Accent:        primary,
		AccentHover:   secondary,
		AccentSoft:    primary.Alpha(0.14),
		Hover:         ink.Alpha(0.07),
		Error:         errColor,
		Warning:       warning,
		Success:       success,
		Info:          info,
		Merged:        syntaxType,
		DiffAdded:     diffAdded,
		DiffRemoved:   diffRemoved,
		DiffAddedBg:   diffAddedBg,
		DiffRemovedBg: diffRemovedBg,
	}
	p.SyntaxComment = colorSlotOr(slots, subtle, "syntaxComment")
	p.SyntaxString = colorSlotOr(slots, success, "syntaxString")
	p.SyntaxKeyword = colorSlotOr(slots, primary, "syntaxKeyword")
	p.SyntaxNumber = colorSlotOr(slots, warning, "syntaxNumber")
	p.SyntaxFunction = colorSlotOr(slots, info, "syntaxFunction")
	p.SyntaxType = syntaxType
	p.Focus = focus
	p.SyntaxOperator = colorSlotOr(slots, secondary, "syntaxOperator")
	return p
}

func colorSlot(slots map[string]string, fallback string, names ...string) style.Color {
	var c style.Color
	if fallback != "" {
		if parsed, err := style.ParseHex(fallback); err == nil {
			c = parsed
		}
	}
	for _, name := range names {
		raw := slots[name]
		if raw == "" || raw == "transparent" || raw == "none" {
			continue
		}
		if parsed, err := style.ParseHex(raw); err == nil {
			return parsed
		}
	}
	return c
}

func colorSlotOr(slots map[string]string, fallback style.Color, name string) style.Color {
	if c := colorSlot(slots, "", name); c.IsSet() {
		return c
	}
	return fallback
}

func fromMyGo(dark bool, t *ui.Theme) Palette {
	accent := t.Accent
	info := accent
	success := t.Success
	warning := t.Warning
	errColor := t.Danger
	muted := t.TextMuted
	return Palette{
		Dark:           dark,
		Paper:          t.Background,
		Sidebar:        sidebarOf(t.Background),
		Surface:        t.Surface,
		Inset:          t.Surface,
		Menu:           t.SurfacePressed,
		Line:           t.Border,
		LineFaint:      t.Border.Alpha(0.5),
		LineActive:     t.Border,
		LineSubtle:     t.Border,
		Ink:            t.Text,
		Muted:          muted,
		Subtle:         muted,
		Accent:         accent,
		AccentHover:    t.AccentHover,
		AccentSoft:     accent.Alpha(0.14),
		Hover:          t.Text.Alpha(0.07),
		Error:          errColor,
		Warning:        warning,
		Success:        success,
		Info:           info,
		Merged:         accent,
		DiffAdded:      success,
		DiffRemoved:    errColor,
		DiffAddedBg:    success.Alpha(0.10),
		DiffRemovedBg:  errColor.Alpha(0.10),
		SyntaxComment:  muted,
		SyntaxString:   success,
		SyntaxKeyword:  accent,
		SyntaxNumber:   warning,
		SyntaxFunction: info,
		SyntaxType:     accent,
		SyntaxOperator: accent,
		Focus:          accent,
	}
}

func MyGoTheme(p Palette) *ui.Theme {
	return &ui.Theme{
		Dark:               p.Dark,
		DisableAutoDimming: true,
		Background:         p.Paper,
		Surface:            p.Inset,
		SurfaceHover:       p.Inset.Mix(p.Ink, 0.07),
		SurfacePressed:     p.Menu,
		Border:             p.Line,
		Text:               p.Ink,
		TextMuted:          p.Muted,
		Accent:             p.Accent,
		AccentHover:        p.AccentHover,
		AccentPressed:      p.Accent.Mix(p.Paper, 0.25),
		AccentText:         p.Paper,
		InactiveAccent:     p.Muted,
		Danger:             p.Error,
		Warning:            p.Warning,
		Success:            p.Success,
		Selection:          p.AccentSoft,
		Focus:              p.Focus,
		FocusRingWidth:     2,
		FocusRingOffset:    1,
		Scrollbar:          p.Muted.Alpha(0.45),
		BorderStrong:       p.LineActive,
		Inverse:            p.Menu,
		InverseText:        p.Ink,
		Radius:             8,
		FontSize:           13,
		Font:               Sans(),
		Spacing:            4,
	}
}

func MarkdownTheme(light, dark Palette) *markdown.Theme {
	p := style.Palette
	th := &markdown.Theme{
		FontSize:            14,
		LineHeight:          1.5,
		CodeFont:            Mono(),
		CodeLineHeight:      1.4,
		Text:                p.Text,
		Muted:               p.TextMuted,
		Link:                p.Accent,
		Strong:              p.Text,
		StrongWeight:        style.Semibold,
		LinkWeight:          style.Medium,
		Code:                p.Text,
		CodeBackground:      p.Surface,
		CodeSize:            0.857,
		InlineCodeSize:      0.857,
		BlockSpacing:        0.75,
		ItemSpacing:         0.25,
		ListIndent:          1.6,
		QuoteBar:            p.Border,
		QuoteText:           p.TextMuted,
		QuoteBarWidth:       3,
		Alerts:              [5]markdown.Color{p.Accent, p.Success, p.Accent, p.Warning, p.Danger},
		Rule:                p.Border,
		CodeBlockBackground: p.Surface,
		CodeBlockBorder:     p.Border,
		CodeBlockRadius:     6,
		CodeBlockPadding:    0.6,
		CodeColors:          codeColors(light, dark),
		TableBorder:         p.Border,
		TableHeader:         p.Surface,
		TableCellPadding:    [2]float32{0.6, 0.4},
		TableMaxColumn:      24,
		Checkbox:            p.Accent,
	}
	sizes := [6]float32{1.6, 1.35, 1.15, 1, 0.95, 0.9}
	weights := [6]style.Weight{700, 650, 600, 600, 600, 600}
	for i := range th.Headings {
		th.Headings[i] = markdown.HeadingStyle{Size: sizes[i], Weight: weights[i], Color: p.Text, Top: 1.4, Bottom: 0.55}
	}
	th.Headings[5].Color = p.TextMuted
	return th
}

func codeColors(light, dark Palette) *markdown.CodeColors {
	cc := &markdown.CodeColors{Text: style.Palette.Text}
	set := func(k syntax.TokenKind, l, d style.Color, italic, bold bool) {
		cc.Tokens[k] = markdown.TokenStyle{Color: style.LightDark(l, d), Italic: italic, Bold: bold}
	}
	set(syntax.TokenKeyword, light.SyntaxKeyword, dark.SyntaxKeyword, false, false)
	set(syntax.TokenOperator, light.SyntaxOperator, dark.SyntaxOperator, false, false)
	set(syntax.TokenType, light.SyntaxType, dark.SyntaxType, false, false)
	set(syntax.TokenFunction, light.SyntaxFunction, dark.SyntaxFunction, false, false)
	set(syntax.TokenMeta, light.SyntaxType, dark.SyntaxType, false, false)
	set(syntax.TokenProperty, light.SyntaxFunction, dark.SyntaxFunction, false, false)
	set(syntax.TokenConstant, light.SyntaxNumber, dark.SyntaxNumber, false, false)
	set(syntax.TokenNumber, light.SyntaxNumber, dark.SyntaxNumber, false, false)
	set(syntax.TokenAttribute, light.SyntaxFunction, dark.SyntaxFunction, false, false)
	set(syntax.TokenString, light.SyntaxString, dark.SyntaxString, false, false)
	set(syntax.TokenEscape, light.SyntaxFunction, dark.SyntaxFunction, false, false)
	set(syntax.TokenRegexp, light.SyntaxString, dark.SyntaxString, false, false)
	set(syntax.TokenTag, light.SyntaxKeyword, dark.SyntaxKeyword, false, false)
	set(syntax.TokenComment, light.SyntaxComment, dark.SyntaxComment, true, false)
	set(syntax.TokenHeading, light.SyntaxFunction, dark.SyntaxFunction, false, true)
	set(syntax.TokenLink, light.SyntaxString, dark.SyntaxString, false, false)
	set(syntax.TokenCode, light.SyntaxString, dark.SyntaxString, false, false)
	set(syntax.TokenInserted, light.Success, dark.Success, false, false)
	set(syntax.TokenDeleted, light.Error, dark.Error, false, false)
	set(syntax.TokenInvalid, light.Error, dark.Error, false, false)
	set(syntax.TokenStrong, light.Ink, dark.Ink, false, true)
	set(syntax.TokenEmphasis, light.Ink, dark.Ink, true, false)
	return cc
}

func luminance(c style.Color) float64 {
	lin := func(v uint8) float64 {
		s := float64(v) / 255
		if s <= 0.03928 {
			return s / 12.92
		}
		return math.Pow((s+0.055)/1.055, 2.4)
	}
	return 0.2126*lin(c.R) + 0.7152*lin(c.G) + 0.0722*lin(c.B)
}

func contrast(a, b style.Color) float64 {
	la, lb := luminance(a), luminance(b)
	if la < lb {
		la, lb = lb, la
	}
	return (la + 0.05) / (lb + 0.05)
}

func legibleOn(c style.Color, surfaces []style.Color, floor func(style.Color) float64) style.Color {
	reads := func(x style.Color) bool {
		for _, s := range surfaces {
			if contrast(x, s) < floor(s) {
				return false
			}
		}
		return true
	}
	if reads(c) {
		return c
	}
	pole := 0.0
	if luminance(surfaces[0]) < 0.18 {
		pole = 255
	}
	mix := func(v uint8, t float64) uint8 {
		return uint8(float64(v) + (pole-float64(v))*t + 0.5)
	}
	for t := 0.02; t < 1; t += 0.02 {
		cand := style.RGB(mix(c.R, t), mix(c.G, t), mix(c.B, t))
		if reads(cand) {
			return cand
		}
	}
	if pole > 0 {
		return style.RGB(255, 255, 255)
	}
	return style.RGB(0, 0, 0)
}

func SRGBDecode(v float64) float64 {
	if v <= 0.04045 {
		return v / 12.92
	}
	return math.Pow((v+0.055)/1.055, 2.4)
}

func SRGBEncode(v float64) float64 {
	if v <= 0.0031308 {
		return 12.92 * v
	}
	return 1.055*math.Pow(math.Max(v, 0), 1/2.4) - 0.055
}

func ToOklab(c style.Color) (float64, float64, float64) {
	r, g, b := SRGBDecode(float64(c.R)/255), SRGBDecode(float64(c.G)/255), SRGBDecode(float64(c.B)/255)
	l := math.Cbrt(0.4122214708*r + 0.5363325363*g + 0.0514459929*b)
	m := math.Cbrt(0.2119034982*r + 0.6806995451*g + 0.1073969566*b)
	s := math.Cbrt(0.0883024619*r + 0.2817188376*g + 0.6299787005*b)
	return 0.2104542553*l + 0.793617785*m - 0.0040720468*s,
		1.9779984951*l - 2.428592205*m + 0.4505937099*s,
		0.0259040371*l + 0.7827717662*m - 0.808675766*s
}

func OklabLinear(L, A, B float64) [3]float64 {
	l := math.Pow(L+0.3963377774*A+0.2158037573*B, 3)
	m := math.Pow(L-0.1055613458*A-0.0638541728*B, 3)
	s := math.Pow(L-0.0894841775*A-1.291485548*B, 3)
	return [3]float64{
		4.0767416621*l - 3.3077115913*m + 0.2309699292*s,
		-1.2684380046*l + 2.6097574011*m - 0.3413193965*s,
		-0.0041960863*l - 0.7034186147*m + 1.707614701*s,
	}
}

func FromOklab(L, A, B float64) style.Color {
	var rgb [3]uint8
	for i, v := range OklabLinear(L, A, B) {
		s := math.Min(1, math.Max(0, SRGBEncode(v)))
		rgb[i] = uint8(math.Round(s * 255))
	}
	return style.RGB(rgb[0], rgb[1], rgb[2])
}

func sidebarOf(paper style.Color) style.Color {
	L, A, B := ToOklab(paper)
	dl := -0.008
	if luminance(paper) < 0.18 {
		dl = -0.01
	}
	return FromOklab(L+dl, A, B)
}
