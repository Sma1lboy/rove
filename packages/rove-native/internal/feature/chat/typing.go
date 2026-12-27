package chat

import (
	"math"
	"unicode"

	"github.com/egoist/mygo/ui"
)

// typedText reveals a live answer at a steady pace instead of in the lumps it
// arrives in. The frame loop stops once it has caught up.
func typedText(e *Entry) *ui.Signal[string] {
	if c := ui.Current(); c == nil || c.Preferences().ReduceMotion {
		return e.Text
	}
	head := func() string {
		r := []rune(e.Text.Peek())
		e.typed = min(e.typed, len(r))
		return string(r[:e.typed])
	}
	shown := ui.NewSignal(head())
	running, velocity, budget := false, 0.0, 0.0
	run := func() {
		if running || e.typed >= len([]rune(e.Text.Peek())) {
			shown.Set(head())
			return
		}
		running = true
		ui.OnFrame(func(f ui.Frame) bool {
			r := []rune(e.Text.Peek())
			left := len(r) - e.typed
			if left <= 0 {
				shown.Set(head())
				running, velocity, budget = false, 0, 0
				return false
			}
			dt := min(f.Delta.Seconds(), 0.048)
			target := min(360, max(45, float64(left)/0.18))
			velocity += (target - velocity) * (1 - math.Exp(-dt/0.065))
			budget += velocity * dt
			if n := int(budget); n > 0 {
				end := min(len(r), e.typed+n)
				// Finish a short word, so none shows half spelled.
				for stop := min(len(r), end+18); end < stop && latinLetter(r[end-1]) && latinLetter(r[end]); {
					end++
				}
				budget = max(0, budget-float64(end-e.typed))
				e.typed = end
				shown.Set(head())
			}
			return true
		})
	}
	ui.Watch(e.Text.Get, func(string, string) { run() })
	run()
	return shown
}

func latinLetter(r rune) bool { return r < 128 && (unicode.IsLetter(r) || unicode.IsDigit(r)) }
