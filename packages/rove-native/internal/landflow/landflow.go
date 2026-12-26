package landflow

import (
	"context"
	"errors"
	"strconv"
	"strings"
	"sync"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type Keeps struct {
	Why   string   `json:"why"`
	Files []string `json:"files"`
}

type PR struct {
	State      string `json:"state"`
	Number     int    `json:"number"`
	Repo       string `json:"repo"`
	Base       string `json:"base"`
	NewCommits *int   `json:"newCommits"`
	Reason     string `json:"reason"`
}

type RepoPreflight struct {
	Name       string   `json:"name"`
	Status     string   `json:"status"`
	Branch     string   `json:"branch"`
	LandedOn   string   `json:"landedOn"`
	Ahead      int      `json:"ahead"`
	Refusal    string   `json:"refusal"`
	Message    string   `json:"message"`
	BaseDir    string   `json:"baseDir"`
	DirtyFiles []string `json:"dirtyFiles"`
	Conflicts  []string `json:"conflicts"`
	Keeps      *Keeps   `json:"keeps"`
	Landed     bool     `json:"landed"`
}

type Preflight struct {
	Branch     string          `json:"branch"`
	LandedOn   string          `json:"landedOn"`
	Ahead      int             `json:"ahead"`
	BaseDirty  bool            `json:"baseDirty"`
	Landed     bool            `json:"landed"`
	Refusal    string          `json:"refusal"`
	Message    string          `json:"message"`
	BaseDir    string          `json:"baseDir"`
	DirtyFiles []string        `json:"dirtyFiles"`
	Conflicts  []string        `json:"conflicts"`
	Repos      []RepoPreflight `json:"repos"`
	PRs        []PR            `json:"prs"`
	Keeps      *Keeps          `json:"keeps"`
}

type Residue struct {
	Path   string `json:"path"`
	Reason string `json:"reason"`
}

type WorktreeCleanup struct {
	Removed bool     `json:"removed"`
	Reason  string   `json:"reason"`
	Residue *Residue `json:"residue"`
}

type BranchKept struct {
	Reason string `json:"reason"`
}

type RepoResult struct {
	Name       string           `json:"name"`
	Status     string           `json:"status"`
	Branch     string           `json:"branch"`
	LandedOn   string           `json:"landedOn"`
	Ahead      int              `json:"ahead"`
	Commit     string           `json:"commit"`
	Error      string           `json:"error"`
	Code       string           `json:"code"`
	Worktree   *WorktreeCleanup `json:"worktree"`
	BranchKept *BranchKept      `json:"branchKept"`
}

type PublishedRepo struct {
	Name   string `json:"name"`
	Branch string `json:"branch"`
	Pushed bool   `json:"pushed"`
	PR     *struct {
		URL string `json:"url"`
	} `json:"pr"`
	PrError   string `json:"prError"`
	Error     string `json:"error"`
	Unchanged bool   `json:"unchanged"`
}

type Published struct {
	Branch string `json:"branch"`
	Pushed bool   `json:"pushed"`
	PR     *struct {
		URL string `json:"url"`
	} `json:"pr"`
	PrError      string          `json:"prError"`
	AttachError  string          `json:"attachError"`
	Repos        []PublishedRepo `json:"repos"`
	OthersUnread bool            `json:"othersUnread"`
}

type LandReply struct {
	Branch     string           `json:"branch"`
	Strategy   string           `json:"strategy"`
	LandedOn   string           `json:"landedOn"`
	Commit     string           `json:"commit"`
	Worktree   *WorktreeCleanup `json:"worktree"`
	BranchKept *BranchKept      `json:"branchKept"`
	Repos      []RepoResult     `json:"repos"`
	Published  *Published       `json:"published"`
}

type Escalation struct {
	Match func(error) bool
	Title func(error) string
	Body  func(error) string
	Label string
	Run   func(error) error
}

type Target struct {
	TaskID       string
	Branch       string
	Notes        []string
	ConfirmLabel string
	OnLanded     func()
	OnMerged     func(dialogOpen func() bool) error
	Escalate     *Escalation
}

type ConfirmSpec struct {
	Key       string
	Title     string
	Body      string
	Label     string
	Danger    bool
	OnConfirm func() error
	OnSuccess func()
	Escalate  *Escalation
}

type dialogModel struct {
	open        *ui.Signal[bool]
	busy        *ui.Signal[bool]
	title       *ui.Signal[string]
	body        *ui.Signal[string]
	label       *ui.Signal[string]
	key         *ui.Signal[string]
	errText     *ui.Signal[string]
	danger      *ui.Signal[bool]
	active      ConfirmSpec
	landingTask string
}

var (
	modelsMu sync.Mutex
	models   = map[*state.App]*dialogModel{}
)

func modelFor(app *state.App) *dialogModel {
	modelsMu.Lock()
	defer modelsMu.Unlock()
	if m := models[app]; m != nil {
		return m
	}
	m := &dialogModel{
		open: ui.NewSignal(false), busy: ui.NewSignal(false),
		title: ui.NewSignal(""), body: ui.NewSignal(""), label: ui.NewSignal(""),
		key: ui.NewSignal(""), errText: ui.NewSignal(""), danger: ui.NewSignal(false),
	}
	models[app] = m
	return m
}

func Fill(key string, kv ...string) string {
	text := i18n.Peek(key)
	for i := 0; i+1 < len(kv); i += 2 {
		text = strings.ReplaceAll(text, "{"+kv[i]+"}", kv[i+1])
	}
	return text
}

func Files(files []string) string {
	if len(files) == 0 {
		return "?"
	}
	const named = 6
	more := len(files) - named
	out := strings.Join(files[:min(len(files), named)], ", ")
	if more > 0 {
		out += " +" + strconv.Itoa(more)
	}
	return out
}

func ConfirmText(pf Preflight, branch string, notes ...string) string {
	parts := []string{mergeText(pf, branch)}
	for _, pr := range pf.PRs {
		if text := prText(pr); text != "" {
			parts = append(parts, text)
		}
	}
	for _, note := range notes {
		if strings.TrimSpace(note) != "" {
			parts = append(parts, note)
		}
	}
	return strings.Join(parts, "\n\n")
}

func mergeText(pf Preflight, branch string) string {
	if len(pf.Repos) > 1 {
		var lines []string
		for _, repo := range pf.Repos {
			if repo.Status != "ready" {
				continue
			}
			b := repo.Branch
			if b == "" {
				b = branch
			}
			nested := Preflight{
				Branch: b, LandedOn: repo.LandedOn, Ahead: repo.Ahead, Keeps: repo.Keeps,
			}
			lines = append(lines, repo.Name+": "+mergeText(nested, b))
		}
		if len(lines) > 0 {
			return strings.Join(lines, "\n\n")
		}
	}
	commits := "?"
	if pf.Ahead > 0 {
		commits = strconv.Itoa(pf.Ahead)
	}
	if pf.Keeps != nil && pf.Keeps.Why != "" {
		key := "worktrees.land.confirmKeepsUncommitted"
		switch pf.Keeps.Why {
		case "ignored":
			key = "worktrees.land.confirmKeepsIgnored"
		case "shared":
			key = "worktrees.land.confirmKeepsShared"
		}
		return Fill(key, "branch", branch, "landedOn", pf.LandedOn, "commits", commits, "files", Files(pf.Keeps.Files))
	}
	if pf.Ahead == 1 {
		return Fill("worktrees.land.confirmBodyOne", "branch", branch, "landedOn", pf.LandedOn)
	}
	return Fill("worktrees.land.confirmBody", "branch", branch, "landedOn", pf.LandedOn, "commits", commits)
}

func prText(pr PR) string {
	number := "?"
	if pr.Number > 0 {
		number = strconv.Itoa(pr.Number)
	}
	var text string
	switch pr.State {
	case "open":
		text = Fill("worktrees.land.prOpen", "number", number)
	case "unread":
		key := "worktrees.land.prUnread"
		if pr.Reason == "missing-binary" {
			key = "worktrees.land.prUnreadNoGh"
		} else if pr.Reason == "auth" {
			key = "worktrees.land.prUnreadAuth"
		}
		text = i18n.Peek(key)
	default:
		if pr.NewCommits == nil {
			text = Fill("worktrees.land.prMerged", "number", number, "base", stringOr(pr.Base, "?"))
		} else {
			text = Fill("worktrees.land.prMergedSince", "number", number, "count", strconv.Itoa(*pr.NewCommits))
		}
	}
	if pr.Repo != "" {
		return pr.Repo + ": " + text
	}
	return text
}

func RefusalText(pf Preflight, branch string) string {
	if pf.Refusal == "MAIN_CHECKOUT_DIRTY" {
		if len(pf.DirtyFiles) > 0 && pf.BaseDir != "" {
			return Fill("worktrees.land.dirtyBaseAt", "dir", pf.BaseDir, "files", Files(pf.DirtyFiles))
		}
		return i18n.Peek("worktrees.land.dirtyBase")
	}
	key := "worktrees.land.refusal." + pf.Refusal
	b := pf.Branch
	if b == "" {
		b = branch
	}
	text := i18n.Peek(key)
	if text == key {
		reason := pf.Message
		if reason == "" {
			reason = pf.Refusal
		}
		return Fill("worktrees.land.failed", "error", reason)
	}
	return Fill(key, "branch", b, "landedOn", pf.LandedOn, "files", Files(pf.DirtyFiles))
}

func ErrorText(err error) string {
	if err == nil {
		return ""
	}
	msg := bridge.ErrorText(err)
	code := msg
	var api *bridge.APIError
	if errors.As(err, &api) {
		if api.Code != "" {
			code = api.Code + ": " + msg
		}
	}
	if strings.Contains(code, "LAND_CONFLICT") {
		return Fill("worktrees.land.conflict", "files", msg)
	}
	if strings.Contains(code, "MAIN_CHECKOUT_DIRTY") {
		return i18n.Peek("worktrees.land.dirtyBase")
	}
	return Fill("worktrees.land.failed", "error", msg)
}

func LandedText(reply LandReply, branch string) string {
	landed := 0
	var names []string
	for _, repo := range reply.Repos {
		if repo.Status == "landed" {
			landed++
			names = append(names, repo.Name)
		}
	}
	if landed > 1 {
		return Fill("worktrees.land.doneRepos", "count", strconv.Itoa(landed), "names", strings.Join(names, ", "))
	}
	commit := reply.Commit
	if len(commit) > 8 {
		commit = commit[:8]
	}
	if commit == "" {
		commit = "commit"
	}
	on := reply.LandedOn
	if on == "" {
		on = "main"
	}
	return Fill("worktrees.land.done", "branch", branch, "landedOn", on, "commit", commit)
}

func stringOr(value, fallback string) string {
	if value == "" {
		return fallback
	}
	return value
}

func toast(app *state.App, msg string, err bool) {
	if msg == "" {
		return
	}
	if c := ui.Current(); c != nil {
		t := ui.Toast{ID: "landflow", Title: msg}
		if err {
			t.Type = "error"
		}
		c.AddToast(t)
	}
}

func Probe(ctx context.Context, app *state.App, taskID string) (Preflight, error) {
	var pf Preflight
	err := app.Client.Request(ctx, "task.landPreflight", map[string]any{"taskId": taskID, "prs": true}, &pf)
	return pf, err
}

func Land(ctx context.Context, app *state.App, taskID string) (LandReply, error) {
	var reply LandReply
	err := app.Client.Request(ctx, "task.land", map[string]any{"taskId": taskID}, &reply)
	return reply, err
}

func show(app *state.App, m *dialogModel, spec ConfirmSpec) {
	m.active = spec
	m.title.Set(spec.Title)
	m.body.Set(spec.Body)
	m.label.Set(spec.Label)
	m.key.Set(spec.Key)
	m.danger.Set(spec.Danger)
	m.errText.Set("")
	m.busy.Set(false)
	m.open.Set(true)
}

func Ask(app *state.App, spec ConfirmSpec) {
	show(app, modelFor(app), spec)
}

func (m *dialogModel) close() {
	if m.busy.Peek() {
		return
	}
	m.open.Set(false)
	m.landingTask = ""
	m.errText.Set("")
}

func (m *dialogModel) runConfirm(app *state.App) {
	if m.busy.Peek() || !m.open.Peek() {
		return
	}
	spec := m.active
	if spec.OnConfirm == nil {
		return
	}
	m.busy.Set(true)
	m.errText.Set("")
	go func() {
		err := spec.OnConfirm()
		app.Post(func() {
			m.busy.Set(false)
			if err != nil {
				if spec.Escalate != nil && spec.Escalate.Match(err) {
					esc := spec.Escalate
					title, body := "", ""
					if esc.Title != nil {
						title = esc.Title(err)
					}
					if esc.Body != nil {
						body = esc.Body(err)
					}
					m.active = ConfirmSpec{
						Key: spec.Key, Title: title, Body: body, Label: esc.Label, Danger: spec.Danger,
						Escalate: esc, OnSuccess: spec.OnSuccess,
						OnConfirm: func() error { return esc.Run(err) },
					}
					m.title.Set(title)
					m.body.Set(body)
					m.label.Set(esc.Label)
					m.errText.Set("")
					return
				}
				var post *postError
				if errors.As(err, &post) {
					m.open.Set(false)
					m.landingTask = ""
					toast(app, ErrorText(post.err), true)
					if spec.OnSuccess != nil {
						spec.OnSuccess()
					}
					return
				}
				m.errText.Set(ErrorText(err))
				return
			}
			m.open.Set(false)
			m.landingTask = ""
			if spec.OnSuccess != nil {
				spec.OnSuccess()
			}
		})
	}()
}

type postError struct {
	err error
}

func (e *postError) Error() string {
	if e.err == nil {
		return ""
	}
	return e.err.Error()
}

func (e *postError) Unwrap() error { return e.err }

func Open(app *state.App, target Target) {
	if strings.TrimSpace(target.TaskID) == "" {
		toast(app, i18n.Peek("worktrees.land.noTask"), true)
		return
	}
	m := modelFor(app)
	if m.open.Peek() || m.landingTask == target.TaskID {
		return
	}
	m.landingTask = target.TaskID
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
		pf, err := Probe(ctx, app, target.TaskID)
		cancel()
		app.Post(func() {
			if m.landingTask != target.TaskID {
				return
			}
			if err != nil {
				m.landingTask = ""
				toast(app, ErrorText(err), true)
				return
			}
			branch := target.Branch
			if branch == "" {
				branch = pf.Branch
			}
			if len(pf.Conflicts) > 0 {
				m.landingTask = ""
				toast(app, Fill("worktrees.land.conflictAhead",
					"branch", branch, "landedOn", pf.LandedOn, "files", Files(pf.Conflicts)), true)
				return
			}
			if pf.Refusal != "" {
				m.landingTask = ""
				toast(app, RefusalText(pf, branch), true)
				return
			}
			label := target.ConfirmLabel
			if label == "" {
				label = i18n.Peek("worktrees.land.button")
			}
			title := i18n.Peek("worktrees.land.confirmTitle")
			danger := true
			if len(pf.Repos) > 1 {
				danger = false
				for _, repo := range pf.Repos {
					if repo.Status == "ready" && repo.Keeps == nil {
						danger = true
						break
					}
				}
			} else if pf.Keeps != nil {
				danger = false
			}
			var reply LandReply
			spec := ConfirmSpec{
				Key: "land", Title: title, Label: label, Danger: danger,
				Body:     ConfirmText(pf, branch, target.Notes...),
				Escalate: target.Escalate,
				OnConfirm: func() error {
					ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
					defer cancel()
					res, err := Land(ctx, app, target.TaskID)
					if err != nil {
						return err
					}
					reply = res
					if res.Published == nil && target.OnMerged != nil {
						if err := target.OnMerged(func() bool { return m.open.Peek() }); err != nil {
							return &postError{err: err}
						}
					}
					return nil
				},
				OnSuccess: func() {
					msg := LandedText(reply, branch)
					if reply.Published != nil {
						msg = Fill("worktrees.land.done", "branch", branch, "landedOn", stringOr(reply.LandedOn, "main"), "commit", "published")
					}
					if reply.Worktree != nil {
						if !reply.Worktree.Removed {
							reason := reply.Worktree.Reason
							if reason == "" {
								reason = "refused"
							}
							kept := keptText(pf, reason)
							msg += "\n" + kept
						} else if reply.Worktree.Reason != "" {
							msg += "\n" + Fill("worktrees.land.worktreePathStale", "reason", reply.Worktree.Reason)
						}
						if reply.Worktree.Residue != nil {
							msg += "\n" + Fill("worktrees.land.worktreeResidue",
								"path", reply.Worktree.Residue.Path, "reason", reply.Worktree.Residue.Reason)
						}
					}
					toast(app, msg, reply.Published == nil && reply.Worktree != nil && reply.Worktree.Residue != nil)
					if target.OnLanded != nil {
						target.OnLanded()
					}
				},
			}
			show(app, m, spec)
		})
	}()
}

func keptText(pf Preflight, reason string) string {
	if pf.Keeps == nil || len(pf.Repos) > 1 {
		return Fill("worktrees.land.worktreeKept", "reason", reason)
	}
	switch pf.Keeps.Why {
	case "ignored":
		return Fill("worktrees.land.keptIgnored", "files", Files(pf.Keeps.Files))
	case "shared":
		return i18n.Peek("worktrees.land.keptShared")
	default:
		return Fill("worktrees.land.keptUncommitted", "files", Files(pf.Keeps.Files))
	}
}

func Dialogs(app *state.App) {
	m := modelFor(app)
	sz := theme.Type(func() float64 { return app.Prefs.Get().UIFontSize })
	ui.Dialog(m.open, func(panel ui.Element) {
		panel.Key("landflow-dialog").Label(func() string { return m.title.Get() }).Style(
			s.Width(460), s.MaxWidth(s.Percent(100)), s.Padding(20), s.Gap(14), s.Radius(12),
			s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		)
		panel.OverlayShortcut(0, ui.KeyEscape, func() { m.close() })
		panel.Children(func() {
			ui.Text(func() string { return m.title.Get() }).Style(
				s.FontSize(sz.Title), s.FontWeight(s.Semibold), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			ui.Text(func() string { return m.body.Get() }).Style(
				s.FontSize(sz.Meta), s.Wrap(true), s.LineHeight(1.5),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			ui.Show(func() bool { return m.errText.Get() != "" }, func() {
				ui.Text(func() string { return m.errText.Get() }).Key("landflow-error").Style(
					s.FontSize(sz.Meta), s.Wrap(true), s.LineHeight(1.4),
					s.TextColor(func() s.Color { return app.Palette.Get().Error }),
				)
			}, func() {})
			ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.Justify(s.End)).Children(func() {
				cancel := ui.Button(func() string { return i18n.T("worktrees.cancel") }).
					Key("landflow-cancel").OnClick(func() { m.close() })
				cancel.Disabled(func() bool { return m.busy.Get() })
				cancel.Style(
					s.Height(30), s.Padding(0, 12), s.Radius(8),
					s.FontSize(sz.Meta), s.FontWeight(s.Medium),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					s.Background(func() s.Color { return app.Palette.Get().Paper }),
					s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
				)
				confirm := ui.Button(func() string { return m.label.Get() }).
					Key("landflow-confirm").Label(func() string { return m.label.Get() }).
					OnClick(func() { m.runConfirm(app) })
				confirm.Disabled(func() bool { return m.busy.Get() })
				confirm.Style(
					s.Height(30), s.Padding(0, 14), s.Radius(8),
					s.FontSize(sz.Meta), s.FontWeight(s.Medium),
					s.TextColor(func() s.Color { return app.Palette.Get().Paper }),
					s.Background(func() s.Color {
						if m.danger.Get() {
							return app.Palette.Get().Error
						}
						return app.Palette.Get().Accent
					}),
				)
			})
		})
	})
}
