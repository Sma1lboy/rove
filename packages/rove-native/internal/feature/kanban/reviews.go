package kanban

import (
	"strconv"
	"strings"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/kit"
	"rove-native/internal/state"
)

func issuesReviews(app *state.App, m *IssuesModel) {
	reply, err := m.Reviews.Get(), m.ReviewsErr.Get()
	if err != "" {
		loadFailed(app, "issues-review-retry", err, func() { m.Reload(true) })
	}
	if reply == nil {
		if err == "" {
			pendingCards(app)
		}
		return
	}
	if reply.Reason != "" {
		kit.Empty(app, kit.EmptyProps{Message: reviewReason(reply.Reason)})
		return
	}
	other := fill("issues.review.other", "count", strconv.Itoa(reply.Other))
	if len(reply.Prs) == 0 {
		kit.Empty(app, kit.EmptyProps{Message: i18nT("issues.review.empty")})
		if reply.Other > 0 {
			muted(app, kit.Fixed(other))
		}
		return
	}
	rowList(app, func() {
		for i, pr := range reply.Prs {
			short := pr.NameWithOwn[strings.Index(pr.NameWithOwn, "/")+1:]
			bits := []string{short + "#" + strconv.Itoa(pr.Number)}
			if pr.Author != "" {
				bits = append(bits, pr.Author)
			}
			if pr.IsDraft {
				bits = append(bits, i18nP("issues.review.draft"))
			}
			if pr.Fork {
				bits = append(bits, i18nP("issues.review.fork"))
			}
			switch pr.Checks {
			case "passing":
				bits = append(bits, i18nP("issues.review.checksPassing"))
			case "failing":
				bits = append(bits, i18nP("issues.review.checksFailing"))
			case "pending":
				bits = append(bits, i18nP("issues.review.checksPending"))
			}
			bits = append(bits, "+"+strconv.Itoa(pr.Additions)+" −"+strconv.Itoa(pr.Deletions))
			key := "issues-review:" + strconv.Itoa(i)
			row := issueRow(app, m, i, key+":row", pr.Title, strings.Join(bits, " · "), updatedAge(pr.CreatedAt), func() {
				kit.Button(app, kit.ButtonProps{
					Key: key, Label: tr("issues.review.start"), Tone: kit.Primary,
					Disabled: func() bool { return m.ReviewBusy.Get() != 0 }, OnClick: func() { m.StartReview(pr) },
				})
			})
			row.OnClick(func() { m.Cursor.Set(i) })
		}
		if reply.Other > 0 {
			muted(app, kit.Fixed(other))
		}
		ui.Show(func() bool { return m.ReviewNotice.Get() != "" }, func() { muted(app, m.ReviewNotice.Get) }, func() {})
	})
}

func reviewReason(reason string) string {
	switch strings.TrimPrefix(reason, "gh-") {
	case "missing":
		return i18nP("issues.review.gh.missing")
	case "unauthenticated":
		return i18nP("issues.review.gh.unauthenticated")
	case "failed":
		return i18nP("issues.review.gh.failed")
	}
	return reason
}
