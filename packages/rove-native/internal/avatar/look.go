package avatar

import (
	"strconv"
	"strings"
)

type eyePad struct {
	name           string
	kw, kh, dx, dy float64
}

type plushCharacter struct {
	shape string
	ink   string
	face  expression
	pads  [2]eyePad
}

func character(id, shape, ink string, split float64, g gaze, left, right eyeCfg, m [2][4]float64) plushCharacter {
	c := plushCharacter{shape: shape, ink: ink, face: expression{id, g, split, [2]eyeCfg{left, right}}}
	for i, cfg := range c.face.eyes {
		c.pads[i] = measurePad(id+"-eye"+strconv.Itoa(i), cfg, m[i])
	}
	return c
}

func measurePad(name string, cfg eyeCfg, m [4]float64) eyePad {
	short := min(cfg.w, cfg.h)
	return eyePad{name, (m[0] - max(cfg.w-short, 0)) / short, (m[1] - max(cfg.h-short, 0)) / short, m[2], m[3]}
}

var characters = map[string]plushCharacter{
	"nexo": character("nexo", "squircle", "#e45206", 16, gaze{1, -7, -1}, eye(0.205, 0.43, -28, 1), eye(0.205, 0.43, 35, 1),
		[2][4]float64{{0.8463031722054379, 1.1432813538461537, 0.035, -0.065}, {0.8463031722054379, 1.1432813538461537, -0.015, -0.058}}),
	"vita": character("vita", "hexagon", "#22c377", 17, gaze{-4, 5, 8}, eye(0.27, 0.51, 3, 1), eye(0.49, 0.13, -4, 1),
		[2][4]float64{{1.1065201648485468, 1.3715440577454037, 0.034055756216271146, -0.05281578999623958}, {0.9879326262863181, 0.704834060505008, -0.026029860323685244, -0.05510519721699535}}),
	"cloe": character("cloe", "triangle", "#df2986", 20, gaze{3, 16, 0}, eye(0.33, 0.12, 28, 1), eye(0.34, 0.11, -26, 1),
		[2][4]float64{{0.7330933320692096, 0.5707016106480031, 0.024552162164021694, -0.038398427223289566}, {0.7626944185432071, 0.5431152830931956, -0.041541687753233185, -0.03950575553898529}}),
	"malu": character("malu", "circle", "#9a55ef", 15, gaze{9, 4, -8}, eye(0.23, 0.42, -3, 1), eye(0.19, 0.18, 0, 1),
		[2][4]float64{{1.0586630508735577, 1.201687371851717, 0.009231984564124829, -0.0044476764477897265}, {0.8266234890168364, 0.8621901641452211, -0.026116871314858032, 0.0003016649469345866}}),
	"yoshi": character("yoshi", "capsule", "#e94741", 18, gaze{11, 20, 2}, eye(0.3, 0.16, 17, 1), eye(0.31, 0.15, -18, 1),
		[2][4]float64{{0.8527194256418902, 0.7757119056093287, 0.03916727618687797, 0.007869041986432974}, {0.8797267768823489, 0.7829079218623657, -0.028381687537700435, 0.012892774756514975}}),
	"fred": character("fred", "hexagon", "#efb428", 21, gaze{7, -3, 0}, eye(0.46, 0.5, 0, 1), eye(0.48, 0.5, 0, 1),
		[2][4]float64{{1.7586780224155572, 1.667393362265376, 0.039353114938410254, -0.035566855454058126}, {1.8556643796915675, 1.6423739844251715, -0.055407781997306026, -0.03778285688705488}}),
}

var genericPad = func() eyePad {
	p := characters["fred"].pads[0]
	p.dx, p.dy = 0, 0
	return p
}()

var dealtFaces = []string{"attentive", "surprised", "excited", "curious"}
var narrowFaces = []string{"attentive", "curious"}

type resolved struct {
	shape     *bodyShape
	file      string
	tinted    bool
	ink       [3]uint8
	face      expression
	base      expression
	pads      [2]eyePad
	character bool
	phase     float64
}

func parseHex(hex string) [3]uint8 {
	n, _ := strconv.ParseUint(strings.TrimPrefix(hex, "#"), 16, 32)
	return [3]uint8{uint8(n >> 16), uint8(n >> 8), uint8(n)}
}

func resolve(repo string, look Look) resolved {
	seed := botSeed(repo)
	h := hashSeed(seed)
	phase := float64(h%1200) / 100
	color := bodyColors[(h>>8)%uint32(len(bodyColors))]
	if validHex(look.Color) {
		color = strings.ToLower(look.Color)
	}
	shapeID, ok := hairShape[look.Hair]
	switch {
	case shapeProfiles[look.Shape] != nil:
		shapeID = look.Shape
	case !ok:
		shapeID = shapeIDs[int(h%uint32(len(shapeIDs)))]
	}
	chosen, hasFace := expressions[look.Face]
	id := look.Character
	if _, ok := characters[id]; !ok {
		id = ""
		untouched := look.Character == "" && look.Shape == "" && look.Hair == "" && look.Face == "" && look.Color == "" && len(look.Acc) == 0
		if untouched && seed == "rove" {
			id = "nexo"
		}
	}
	if ch, ok := characters[id]; ok {
		face := ch.face
		if hasFace {
			face = chosen
		}
		return resolved{shape: shapeProfiles[ch.shape], file: id + "-body", ink: parseHex(ch.ink), face: face, base: ch.face, pads: ch.pads, character: true, phase: phase}
	}
	face := chosen
	if !hasFace {
		dealt := dealtFaces
		if shapeID == "droplet" {
			dealt = narrowFaces
		}
		face = expressions[dealt[hashSeed(shapeID+color)%uint32(len(dealt))]]
	}
	return resolved{shape: shapeProfiles[shapeID], file: "shape-" + shapeID, tinted: true, ink: parseHex(color), face: face, base: expressions["neutral"], pads: [2]eyePad{genericPad, genericPad}, phase: phase}
}

func (r resolved) eyeScale(p Pose) float64 {
	if r.character {
		return 1
	}
	k := r.shape.fit.eyes
	switch p {
	case Done:
		k *= 0.78
	case Waiting:
		k *= 0.88
	}
	return k
}

func (r resolved) fit() plushFit {
	if r.character {
		return plushFit{scale: 1, eyes: 1}
	}
	return r.shape.fit
}

func openEye(f expression) int {
	if f.eyes[1].w*f.eyes[1].h > f.eyes[0].w*f.eyes[0].h {
		return 1
	}
	return 0
}

func failedFace(base expression) expression {
	sad := expressions["sad"]
	o := base.eyes[openEye(base)]
	w, h := o.w, o.h
	if ratio := w / h; ratio > 0.6 && ratio < 1.7 {
		h = w / failedAspect
	}
	return expression{base.id + "-failed", sad.gaze, base.split, [2]eyeCfg{eye(w, h, sad.eyes[0].tilt, 1), eye(w, h, sad.eyes[1].tilt, 1)}}
}

var asleepFace = expression{"asleep", gaze{6, -9, -3}, 16, [2]eyeCfg{eye(0.3, 0.089, 0, 1), eye(0.3, 0.089, 0, 1)}}

func (r resolved) faceFor(p Pose) expression {
	switch p {
	case Waiting:
		return wideFace
	case Done:
		return notifyFace
	case Failed:
		return failedFace(r.base)
	case Asleep:
		return asleepFace
	}
	return r.face
}

func (r resolved) padsFor(p Pose) [2]eyePad {
	if p != Failed {
		return r.pads
	}
	open := r.pads[openEye(r.base)]
	out := [2]eyePad{open, open}
	for i := range out {
		out[i].dx, out[i].dy = r.pads[i].dx, r.pads[i].dy
	}
	return out
}
