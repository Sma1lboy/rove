package avatar

import (
	"math"
	"strings"
)

type eyeCfg struct {
	w, h, tilt, open float64
}

type gaze struct {
	yaw, pitch, roll float64
}

type expression struct {
	id    string
	gaze  gaze
	split float64
	eyes  [2]eyeCfg
}

func eye(w, h, tilt, open float64) eyeCfg { return eyeCfg{w, h, tilt, open} }
func pair(w, h, tilt, open float64) [2]eyeCfg {
	return [2]eyeCfg{eye(w, h, tilt, open), eye(w, h, -tilt, open)}
}

const (
	eyeSplit = 15.46
	eyeW     = 0.186
	eyeH     = 0.412
)

var restGaze = gaze{28.49, 28.62, -13}

var expressions = map[string]expression{
	"neutral":     {"neutral", restGaze, eyeSplit, [2]eyeCfg{eye(eyeW, eyeH, 0, 1), eye(eyeW, eyeH, 0, 1)}},
	"attentive":   {"attentive", gaze{4, 5, -4}, 16, pair(0.21, 0.44, 0, 1)},
	"surprised":   {"surprised", gaze{3, -3, 0}, 19, pair(0.45, 0.47, 0, 1)},
	"excited":     {"excited", gaze{6, -14, 0}, 19.5, pair(0.4, 0.56, -10, 1)},
	"happy":       {"happy", gaze{5, 9, 0}, 17, pair(0.27, 0.17, 14, 1)},
	"laughing":    {"laughing", gaze{4, 14, 0}, 18, pair(0.34, 0.13, 20, 1)},
	"angry":       {"angry", gaze{3, 7, 0}, 17, pair(0.34, 0.15, 30, 1)},
	"sad":         {"sad", gaze{3, -13, 0}, 16, pair(0.22, 0.4, -28, 1)},
	"scared":      {"scared", gaze{2, -20, 0}, 20.5, pair(0.4, 0.6, 0, 1)},
	"wary":        {"wary", gaze{12, 6, -6}, 16, [2]eyeCfg{eye(0.21, 0.4, 0, 1), eye(0.22, 0.15, 0, 1)}},
	"confused":    {"confused", gaze{-14, 3, 8}, 16.5, [2]eyeCfg{eye(0.2, 0.44, -18, 1), eye(0.28, 0.17, 14, 1)}},
	"curious":     {"curious", gaze{16, -9, -15}, 16.5, [2]eyeCfg{eye(0.24, 0.46, -8, 1), eye(0.2, 0.38, -8, 1)}},
	"proud":       {"proud", gaze{5, 17, 0}, 17, pair(0.3, 0.15, 18, 1)},
	"shy":         {"shy", gaze{-19, -14, -7}, 14, pair(0.17, 0.3, 0, 1)},
	"unimpressed": {"unimpressed", gaze{-22, 2, 0}, 16, pair(0.3, 0.12, 0, 1)},
	"sleepy":      {"sleepy", gaze{6, -9, -3}, 16, pair(0.2, 0.42, 0, 0.42)},
}

var faceIDs = []string{
	"neutral", "attentive", "surprised", "excited", "happy", "laughing", "angry", "sad",
	"scared", "wary", "confused", "curious", "proud", "shy", "unimpressed", "sleepy",
}

const (
	wideGazeYaw   = 6.92
	wideGazePitch = -21.96
	wideGazeRoll  = 11.6
	wideSplit     = 18.43
	wideEyeW      = 0.356
	wideEyeH      = 0.875

	notifyGazeYaw   = -21.94
	notifyGazePitch = -5.82
	notifyGazeRoll  = -12.2
	notifySplit     = 18.89
	notifyEyeW      = 0.505
	notifyEyeH      = 0.498

	failedAspect = 1.8
)

var (
	wideFace   = expression{"wide", gaze{wideGazeYaw, wideGazePitch, wideGazeRoll}, wideSplit, pair(wideEyeW, wideEyeH, 0, 1)}
	notifyFace = expression{"notify", gaze{notifyGazeYaw, notifyGazePitch, notifyGazeRoll}, notifySplit, pair(notifyEyeW, notifyEyeH, 0, 1)}
)

var blinkTimes = buildBlinks()

func buildBlinks() []float64 {
	a := uint32(0x5eed)
	rng := func() float64 {
		a += 0x6d2b79f5
		t := (a ^ (a >> 15)) * (1 | a)
		t = (t + (t^(t>>7))*(61|t)) ^ t
		return float64(t^(t>>14)) / 4294967296
	}
	var out []float64
	for t := 1.4; t < 900; t += 1.9 + rng()*2.7 {
		out = append(out, t)
		if rng() < 0.18 {
			out = append(out, t)
			t += 0.24
		}
	}
	return out
}

const blinkDur = 0.18

func blinkLid(t float64) float64 {
	if len(blinkTimes) == 0 {
		return 1
	}
	span := blinkTimes[len(blinkTimes)-1] + 1.9 - blinkTimes[0]
	phase := math.Mod(t, span)
	if phase < 0 {
		phase += span
	}
	start := -1.0
	for _, b := range blinkTimes {
		if b > phase {
			break
		}
		start = b
	}
	if start < 0 || phase-start >= blinkDur {
		return 1
	}
	k := (phase - start) / blinkDur
	if k < 0.45 {
		return 1 - k/0.45
	}
	return (k - 0.45) / 0.55
}

func blinkScale(lid float64) float64 {
	return 0.06 + 0.94*clamp(lid, 0, 1)
}

func loopNoise(t, period, seed float64) float64 {
	p := t / period * tau
	return 0.55*math.Sin(p+seed) +
		0.3*math.Sin(2*p+seed*1.7+1.1) +
		0.15*math.Sin(3*p+seed*2.3+2.4)
}

type liveliness struct {
	dYaw, dPitch, dRoll, lid, driftX, driftY, breath float64
}

func livelyAt(t, wander float64, blink bool) liveliness {
	lid := 1.0
	if blink {
		lid = blinkLid(t)
	}
	return liveliness{
		dYaw:   (loopNoise(t, 11.3, 0.4)*5.5 + loopNoise(t, 3.7, 2.1)*1.6) * wander,
		dPitch: (loopNoise(t, 9.1, 1.3)*4.2 + loopNoise(t, 4.3, 0.7)*1.3) * wander,
		dRoll:  loopNoise(t, 13.7, 3.2) * 2.2 * wander,
		lid:    lid,
		driftX: loopNoise(t, 7.9, 1.9) * 0.006,
		driftY: loopNoise(t, 5.3, 0.3) * 0.007,
		breath: 1 + math.Sin(t/3.4*tau)*0.005,
	}
}

type eyePose struct {
	x, y, a, b, c, d, depth float64
}

func eyePoses(g gaze, scale, split float64) [2]eyePose {
	spin := func(u, v [3]float64, angle float64) ([3]float64, [3]float64) {
		c, s := math.Cos(angle), math.Sin(angle)
		return [3]float64{u[0]*c + v[0]*s, u[1]*c + v[1]*s, u[2]*c + v[2]*s},
			[3]float64{v[0]*c - u[0]*s, v[1]*c - u[1]*s, v[2]*c - u[2]*s}
	}
	f := [3]float64{0, 0, 1}
	right := [3]float64{1, 0, 0}
	down := [3]float64{0, 1, 0}
	f, right = spin(f, right, deg(g.yaw))
	down, f = spin(down, f, deg(g.pitch))
	right, down = spin(right, down, deg(g.roll))
	build := func(side float64) eyePose {
		ef, er := spin(f, right, deg(split*side))
		return eyePose{
			x:     ef[0] * scale,
			y:     ef[1] * scale,
			a:     er[0],
			b:     er[1],
			c:     down[0],
			d:     down[1],
			depth: ef[2],
		}
	}
	return [2]eyePose{build(-1), build(1)}
}

func eyeVisibility(depth float64) float64 { return clamp((depth-0.02)/0.1, 0, 1) }

func projectEyes(face expression, radii []float64, rot, scale float64) [2]eyePose {
	poses := eyePoses(face.gaze, scale, face.split)
	step := tau / float64(len(radii))
	span := 0.0
	for i := range 2 {
		e := &poses[i]
		cfg := face.eyes[i]
		phi := cfg.tilt * math.Pi / 180
		cp, sp := math.Cos(phi), math.Sin(phi)
		a, b, c, d := e.a, e.b, e.c, e.d
		e.a = a*cp + c*sp
		e.b = b*cp + d*sp
		e.c = -a*sp + c*cp
		e.d = -b*sp + d*cp
		angle := math.Atan2(e.y, e.x) - rot
		fit := (radiusAtAngle(radii, angle-step) + 2*radiusAtAngle(radii, angle) + radiusAtAngle(radii, angle+step)) / 4
		e.x *= fit
		e.y *= fit
		r := math.Min(cfg.w, cfg.h)
		span += math.Abs(e.a)*(cfg.w-r) + math.Abs(e.c)*(cfg.h-r) + r*math.Hypot(e.a, e.c)
	}
	left, right := poses[0], poses[1]
	visibility := eyeVisibility(math.Min(left.depth, right.depth))
	halfGap := math.Max(0, ((span/2+0.02)*scale-(right.x-left.x))/2) * visibility
	poses[0].x -= halfGap
	poses[1].x += halfGap
	return poses
}

func deg(d float64) float64 { return d * math.Pi / 180 }

func clamp(v, lo, hi float64) float64 {
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}

func lerp(a, b, t float64) float64 { return a + (b-a)*t }

func easeOutQuint(t float64) float64 {
	t = clamp(t, 0, 1)
	return 1 - math.Pow(1-t, 5)
}

func easeOutCubic(t float64) float64 {
	t = clamp(t, 0, 1)
	return 1 - math.Pow(1-t, 3)
}

func easeInOutCubic(t float64) float64 {
	t = clamp(t, 0, 1)
	if t < 0.5 {
		return 4 * t * t * t
	}
	return 1 - math.Pow(-2*t+2, 3)/2
}

func validHex(s string) bool {
	if len(s) != 7 || s[0] != '#' {
		return false
	}
	for i := 1; i < 7; i++ {
		c := s[i]
		if !(c >= '0' && c <= '9' || c >= 'a' && c <= 'f' || c >= 'A' && c <= 'F') {
			return false
		}
	}
	return true
}

func validPart(s string) bool {
	if len(s) == 0 || len(s) > 24 {
		return false
	}
	for i := range len(s) {
		c := s[i]
		if !(c >= 'a' && c <= 'z' || c >= '0' && c <= '9' || c == '-') {
			return false
		}
	}
	return true
}

func containsID(all []string, v string) bool {
	for _, s := range all {
		if s == v {
			return true
		}
	}
	return false
}

func normalizeHex(s string) string {
	return strings.ToLower(s)
}
