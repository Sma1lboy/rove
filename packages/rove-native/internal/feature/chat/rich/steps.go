package rich

import (
	"strconv"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/markdown"

	"rove-native/internal/i18n"
	"rove-native/internal/theme"
)

func (v *View) stepsCard(st *cardState, d *stepsData, live bool) {
	v.frame("steps", func() {
		title := ""
		var steps []textBox
		more := 0
		if d != nil {
			title, steps, more = d.title, d.steps, d.more
		}
		v.head(title, "", live, "rich.cardSteps", nil)
		ui.DynamicOn(st.all.Get, func(all int) {
			ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
				if all == 1 {
					ui.Column().Style(s.Width(s.Fill), s.Gap(12)).Children(func() {
						for i, step := range steps {
							v.step(step, i+1)
						}
					})
					return
				}
				if len(steps) == 0 {
					return
				}
				labels := make([]string, len(steps))
				for i := range steps {
					labels[i] = strconv.Itoa(i + 1)
				}
				v.segmented("chat-card-step", "rich.cardSteps", st.pick, labels)
				ui.DynamicOn(st.pick.Get, func(at int) {
					ui.Column().Style(s.Width(s.Fill), s.MinHeight(64)).Children(func() {
						v.step(steps[max(0, min(at, len(steps)-1))], 0)
					})
				})
			})
		})
		if more > 0 {
			v.note(func() string { return fill("rich.cardMoreSteps", "n", strconv.Itoa(more)) })
		}
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.Wrap(true)).Children(func() {
			ui.Dynamic(func() {
				if st.all.Get() == 1 {
					return
				}
				at := max(0, min(st.pick.Get(), len(steps)-1))
				ui.Row().Style(s.Gap(8)).Children(func() {
					v.button(buttonProps{key: "chat-card-prev", label: label("rich.cardPrev"), disabled: at == 0,
						onClick: func() { st.pick.Set(at - 1) }})
					v.button(buttonProps{key: "chat-card-next", label: label("rich.cardNext"), primary: true, disabled: at >= len(steps)-1,
						onClick: func() { st.pick.Set(at + 1) }})
				})
			})
			ui.Spacer()
			ui.Button(func() string {
				if st.all.Get() == 1 {
					return i18n.T("rich.cardStepByStep")
				}
				return i18n.T("rich.cardAllSteps")
			}).Key("chat-card-steps-all").OnClick(func() { st.all.Set(1 - st.all.Peek()) }).Style(
				s.Padding(0), s.BorderWidth(0), s.Background(s.Transparent), s.Cursor(s.CursorPointer), s.FontSize(v.size().Meta),
				s.TextColor(v.color(func(p theme.Palette) s.Color { return p.Accent.Mix(p.Ink, 0.15) })),
			)
		})
	})
}

func label(key string) func() string { return func() string { return i18n.T(key) } }

func (v *View) step(step textBox, n int) {
	sz := v.size()
	ui.Column().Style(s.Width(s.Fill), s.Gap(4)).Children(func() {
		if step.title != "" {
			ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Baseline)).Children(func() {
				if n > 0 {
					ui.Text(strconv.Itoa(n)).Style(s.NoShrink(true), s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.TextColor(v.color(subtle)))
				}
				ui.Text(step.title).Selectable().Style(s.Shrink(1), s.MinWidth(0), s.Wrap(true), s.FontSize(sz.Title), s.FontWeight(s.Semibold), s.TextColor(v.color(ink)))
			})
		}
		if step.text != "" {
			markdown.View(step.text, v.options(nil))
		}
	})
}
