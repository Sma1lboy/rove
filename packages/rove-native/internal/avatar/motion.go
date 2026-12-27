package avatar

import "math"

func shakeYaw(t float64) float64 {
	const shake = 0.8
	if t <= 0 || t >= shake {
		return 0
	}
	return 12 * math.Sin(2*tau*t/shake) * math.Sin(math.Pi*t/shake)
}

func dotPulse(t float64, index int) float64 {
	p := math.Mod((t-float64(index)*0.5)/1.5, 1)
	if p < 0 {
		p++
	}
	if p < 0.5 {
		return 0.5 - 0.5*math.Cos(2*p*tau)
	}
	return 0
}
