package composer

import (
	"context"
	"strings"
	"time"
	"unicode/utf16"

	"rove-native/internal/i18n"
)

// voiceHeard is a draft with dictated words in it. Spans are UTF-16 offsets,
// as the service that learns from them counts.
type voiceHeard struct {
	base  string
	spans [][2]int
}

func units(s string) int { return len(utf16.Encode([]rune(s))) }

// heardTake notes where the take landed, moving the earlier ones with it.
func (sc *composerState) heardTake(session, before, next, lead, text string) {
	at := units(lead)
	shift := units(next) - units(before)
	end := at + units(text) - shift // where the replaced stretch ended
	spans := [][2]int{}
	if old, ok := sc.heard[session]; ok && old.base == before {
		for _, span := range old.spans {
			switch {
			case span[1] <= at:
				spans = append(spans, span)
			case span[0] >= end:
				spans = append(spans, [2]int{span[0] + shift, span[1] + shift})
			}
		}
	}
	if sc.heard == nil {
		sc.heard = map[string]voiceHeard{}
	}
	sc.heard[session] = voiceHeard{base: next, spans: append(spans, [2]int{at, at + units(text)})}
}

type voiceLearned struct {
	Term   string `json:"term"`
	Spoken string `json:"spoken"`
}

// learnSent tells the service what the user changed in dictated words before
// sending, and offers to undo what it learned.
func (sc *composerState) learnSent(session, sent string) {
	heard, ok := sc.heard[session]
	delete(sc.heard, session)
	if !ok || sent == heard.base {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		var reply struct {
			Learned []voiceLearned `json:"learned"`
		}
		if sc.do(ctx, "voice.learn", map[string]any{"base": heard.base, "spans": heard.spans, "sent": sent}, &reply) != nil || len(reply.Learned) == 0 {
			return
		}
		sc.dispatch(func() { sc.offerUnlearn(reply.Learned) })
	}()
}

func (sc *composerState) offerUnlearn(learned []voiceLearned) {
	if sc.ctx == nil {
		return
	}
	pairs := make([]string, len(learned))
	for i, l := range learned {
		pairs[i] = strings.NewReplacer("{spoken}", l.Spoken, "{term}", l.Term).Replace(i18n.T("composer.voiceLearnedPair"))
	}
	sc.ctx.ToastAction(strings.ReplaceAll(i18n.T("composer.voiceLearned"), "{pairs}", strings.Join(pairs, ", ")), i18n.T("composer.voiceUndo"), func() {
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
			defer cancel()
			err := sc.do(ctx, "voice.unlearn", map[string]any{"learned": learned}, nil)
			sc.dispatch(func() {
				if err != nil {
					sc.toastError(i18n.T("composer.voiceUnlearnFailed"))
					return
				}
				sc.toast(i18n.T("composer.voiceUnlearned"))
			})
		}()
	})
}
