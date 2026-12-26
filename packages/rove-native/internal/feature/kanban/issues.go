package kanban

import (
	"context"
	"math"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"

	s "github.com/egoist/mygo/style"
)

type WorkItem struct {
	Number    int      `json:"number"`
	Title     string   `json:"title"`
	Author    string   `json:"author"`
	Labels    []string `json:"labels"`
	UpdatedAt string   `json:"updatedAt"`
}

type WorkItemList struct {
	Items []WorkItem `json:"items"`
}

type WorkItemLinks struct {
	Links []struct {
		Number int    `json:"number"`
		TaskID string `json:"taskId"`
	} `json:"links"`
}

type WorkItemStart struct {
	Started bool   `json:"started"`
	TaskID  string `json:"taskId"`
	Title   string `json:"title"`
}

type ReviewPr struct {
	Repo        string `json:"repo"`
	NameWithOwn string `json:"nameWithOwner"`
	Number      int    `json:"number"`
	Title       string `json:"title"`
	URL         string `json:"url"`
	Author      string `json:"author"`
	IsDraft     bool   `json:"isDraft"`
	CreatedAt   string `json:"createdAt"`
	UpdatedAt   string `json:"updatedAt"`
	Additions   int    `json:"additions"`
	Deletions   int    `json:"deletions"`
	HeadRef     string `json:"headRef"`
	BaseRef     string `json:"baseRef"`
	Fork        bool   `json:"fork"`
	Checks      string `json:"checks"`
}

type ReviewReply struct {
	Prs    []ReviewPr `json:"prs"`
	Other  int        `json:"other"`
	Reason string     `json:"reason"`
}

type IssuesModel struct {
	app     *state.App
	ctx     *ui.Context
	mu      sync.Mutex
	request func(context.Context, string, any, any) error
	post    func(func())
	loading map[string]bool
	pollGen int

	ModsKnown *ui.Signal[bool]
	ModsOn    *ui.Signal[bool]
	Source    *ui.Signal[string]
	Repos     *ui.Signal[[]string]
	Repo      *ui.Signal[string]
	Mine      *ui.Signal[bool]
	Cursor    *ui.Signal[int]

	Items    *ui.Signal[[]WorkItem]
	Links    *ui.Signal[map[int]string]
	Loaded   *ui.Signal[bool]
	Err      *ui.Signal[string]
	Stale    *ui.Signal[bool]
	Starting *ui.Signal[bool]
	Notice   *ui.Signal[string]

	Reviews       *ui.Signal[*ReviewReply]
	ReviewsLoaded *ui.Signal[bool]
	ReviewsErr    *ui.Signal[string]
	ReviewsStale  *ui.Signal[bool]
	ReviewBusy    *ui.Signal[int]
	ReviewNotice  *ui.Signal[string]
}

var (
	issuesMu     sync.Mutex
	issuesModels = map[*state.App]*IssuesModel{}
)

func RegisterIssues(r *feature.Registry) {
	r.AddPage(feature.Page{ID: "issues", Title: func() string { return i18n.Peek("issues.title") }, Icon: "circle-dot", View: IssuesView})
}

func issuesModelFor(app *state.App) *IssuesModel {
	issuesMu.Lock()
	defer issuesMu.Unlock()
	m := issuesModels[app]
	if m == nil {
		m = newIssuesModel(app)
		issuesModels[app] = m
	}
	return m
}

func newIssuesModel(app *state.App) *IssuesModel {
	m := &IssuesModel{
		app:           app,
		request:       app.Client.Request,
		post:          app.Post,
		loading:       map[string]bool{},
		ModsKnown:     ui.NewSignal(false),
		ModsOn:        ui.NewSignal(true),
		Source:        ui.NewSignal("issues"),
		Repos:         ui.NewSignalFunc([]string(nil), nil),
		Repo:          ui.NewSignal(""),
		Mine:          ui.NewSignal(false),
		Cursor:        ui.NewSignal(0),
		Items:         ui.NewSignalFunc([]WorkItem(nil), nil),
		Links:         ui.NewSignalFunc(map[int]string{}, nil),
		Loaded:        ui.NewSignal(false),
		Err:           ui.NewSignal(""),
		Stale:         ui.NewSignal(false),
		Starting:      ui.NewSignal(false),
		Notice:        ui.NewSignal(""),
		Reviews:       ui.NewSignal[*ReviewReply](nil),
		ReviewsLoaded: ui.NewSignal(false),
		ReviewsErr:    ui.NewSignal(""),
		ReviewsStale:  ui.NewSignal(false),
		ReviewBusy:    ui.NewSignal(0),
		ReviewNotice:  ui.NewSignal(""),
	}
	app.Client.OnOpen(func() {
		go func() {
			if app.Page.Peek() == "issues" {
				m.Enter()
			}
		}()
	})
	return m
}

func (m *IssuesModel) begin(key string) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.loading[key] {
		return false
	}
	m.loading[key] = true
	return true
}

func (m *IssuesModel) end(key string) {
	m.mu.Lock()
	delete(m.loading, key)
	m.mu.Unlock()
}

func (m *IssuesModel) do(ctx context.Context, op string, args any, out any) error {
	if m.request != nil {
		return m.request(ctx, op, args, out)
	}
	return m.app.Client.Request(ctx, op, args, out)
}

func (m *IssuesModel) Enter() {
	m.loadMods()
	m.loadRepos()
	m.StartPoll()
}

func (m *IssuesModel) StartPoll() {
	m.mu.Lock()
	m.pollGen++
	gen := m.pollGen
	m.mu.Unlock()
	go func() {
		tick := time.NewTicker(15 * time.Second)
		defer tick.Stop()
		for range tick.C {
			if m.app.Page.Peek() != "issues" {
				return
			}
			m.mu.Lock()
			same := m.pollGen == gen
			m.mu.Unlock()
			if !same {
				return
			}
			if m.Source.Peek() == "reviews" {
				m.loadReviews(false)
			} else {
				m.loadIssues(false)
			}
		}
	}()
}

func (m *IssuesModel) loadMods() {
	if !m.begin("mods") {
		return
	}
	go func() {
		defer m.end("mods")
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply BuiltinModsReply
		err := m.do(ctx, "builtinMods.list", map[string]any{}, &reply)
		if err != nil {
			return
		}
		on := true
		for _, mod := range reply.Mods {
			if mod.ID == "issues" {
				on = mod.Installed
				break
			}
		}
		m.post(func() {
			m.ModsOn.Set(on)
			m.ModsKnown.Set(true)
		})
	}()
}

func (m *IssuesModel) taskRepos() []string {
	seen := map[string]bool{}
	var out []string
	for _, t := range m.app.Tasks.Peek() {
		if t.Repo == "" || seen[t.Repo] {
			continue
		}
		seen[t.Repo] = true
		out = append(out, t.Repo)
	}
	sort.Strings(out)
	return out
}

func (m *IssuesModel) loadRepos() {
	repos := m.taskRepos()
	repo := m.Repo.Peek()
	found := false
	for _, r := range repos {
		if r == repo {
			found = true
		}
	}
	if !found {
		chosen := ""
		if selected := m.app.Selected.Peek(); selected != "" {
			for _, t := range m.app.Tasks.Peek() {
				if t.ID == selected && t.Repo != "" {
					chosen = t.Repo
					break
				}
			}
		}
		for _, r := range repos {
			if r == chosen {
				found = true
				break
			}
		}
		if !found && len(repos) > 0 {
			chosen = repos[0]
		}
		repo = chosen
		m.Repo.Set(repo)
	}
	m.Repos.Set(repos)
	m.Cursor.Set(0)
	if m.Source.Peek() == "reviews" {
		m.loadReviews(false)
	} else {
		m.loadIssues(false)
	}
}

func (m *IssuesModel) SetRepo(repo string) {
	m.Repo.Set(repo)
	m.Cursor.Set(0)
	m.Notice.Set("")
	if m.Source.Peek() == "reviews" {
		m.loadReviews(false)
	} else {
		m.loadIssues(false)
	}
}

func (m *IssuesModel) SetSource(source string) {
	if source != "issues" && source != "reviews" {
		return
	}
	if m.Source.Peek() == source {
		return
	}
	m.Source.Set(source)
	m.Cursor.Set(0)
	m.Notice.Set("")
	if source == "reviews" {
		m.loadReviews(false)
	} else {
		m.loadIssues(false)
	}
}

func (m *IssuesModel) ToggleMine() {
	m.Mine.Update(func(old bool) bool { return !old })
	m.Cursor.Set(0)
	m.Notice.Set("")
	m.loadIssues(false)
}

func (m *IssuesModel) loadIssues(force bool) {
	if !m.begin("issues") {
		return
	}
	repo := m.Repo.Peek()
	mine := m.Mine.Peek()
	if repo == "" {
		m.end("issues")
		m.post(func() {
			m.Items.Set(nil)
			m.Links.Set(map[int]string{})
			m.Loaded.Set(true)
			m.Err.Set("")
			m.Stale.Set(false)
		})
		return
	}
	go func() {
		defer m.end("issues")
		req := func(op string, args any, out any) error {
			ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
			defer cancel()
			return m.do(ctx, op, args, out)
		}
		args := map[string]any{"repo": repo, "limit": 30}
		if mine {
			args["assignee"] = "@me"
		}
		if force {
			args["refresh"] = true
		}
		var reply WorkItemList
		err := req("workitem.list", args, &reply)
		var links WorkItemLinks
		linkErr := req("workitem.links", map[string]any{"repo": repo}, &links)
		linkMap := map[int]string{}
		if linkErr == nil {
			for _, l := range links.Links {
				linkMap[l.Number] = l.TaskID
			}
		}
		m.post(func() {
			if repo != m.Repo.Peek() || mine != m.Mine.Peek() {
				return
			}
			if err != nil {
				m.Err.Set(errorText(err))
				m.Stale.Set(m.Loaded.Peek())
				m.Loaded.Set(true)
				return
			}
			m.Err.Set("")
			m.Stale.Set(false)
			m.Items.Set(reply.Items)
			m.Links.Set(linkMap)
			m.Loaded.Set(true)
			if cur := m.Cursor.Peek(); cur >= len(reply.Items) {
				m.Cursor.Set(0)
			}
		})
	}()
}

func (m *IssuesModel) loadReviews(force bool) {
	if !m.begin("reviews") {
		return
	}
	go func() {
		defer m.end("reviews")
		ctx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
		defer cancel()
		args := map[string]any{}
		if force {
			args["refresh"] = true
		}
		var reply ReviewReply
		err := m.do(ctx, "review.queue", args, &reply)
		m.post(func() {
			if err != nil {
				m.ReviewsErr.Set(errorText(err))
				m.ReviewsStale.Set(m.ReviewsLoaded.Peek())
				m.ReviewsLoaded.Set(true)
				return
			}
			if reply.Prs == nil {
				reply.Prs = []ReviewPr{}
			}
			m.ReviewsErr.Set(reply.Reason)
			m.ReviewsStale.Set(false)
			m.Reviews.Set(&reply)
			m.ReviewsLoaded.Set(true)
			if cur := m.Cursor.Peek(); cur >= len(reply.Prs) {
				m.Cursor.Set(0)
			}
		})
	}()
}

func (m *IssuesModel) Reload(force bool) {
	if m.Source.Peek() == "reviews" {
		m.loadReviews(force)
	} else {
		m.loadIssues(force)
	}
}

func (m *IssuesModel) openTask(id string) {
	m.app.Page.Set("")
	m.app.Selected.Set(id)
}

func (m *IssuesModel) StartSelected() {
	if m.Source.Peek() == "reviews" {
		reply := m.Reviews.Peek()
		if reply == nil || len(reply.Prs) == 0 {
			return
		}
		idx := m.Cursor.Peek()
		if idx < 0 || idx >= len(reply.Prs) {
			idx = 0
		}
		m.StartReview(reply.Prs[idx])
		return
	}
	items := m.Items.Peek()
	if len(items) == 0 {
		return
	}
	idx := m.Cursor.Peek()
	if idx < 0 || idx >= len(items) {
		idx = 0
	}
	m.StartWork(items[idx])
}

func (m *IssuesModel) StartWork(item WorkItem) {
	repo := m.Repo.Peek()
	if repo == "" || m.Starting.Peek() {
		return
	}
	linked := m.Links.Peek()[item.Number]
	if linked != "" {
		title, ok := m.taskLabel(linked)
		if !ok {
			title = linked
		}
		m.Notice.Set(fill("issues.openingLinked", "title", title))
		m.openTask(linked)
		return
	}
	if !m.begin("start:" + strconv.Itoa(item.Number)) {
		return
	}
	m.Starting.Set(true)
	m.Notice.Set(fill("issues.starting", "number", strconv.Itoa(item.Number)))
	itemCopy := item
	go func() {
		defer m.end("start:" + strconv.Itoa(itemCopy.Number))
		ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
		defer cancel()
		var res WorkItemStart
		err := m.do(ctx, "workitem.start", map[string]any{"repo": repo, "number": itemCopy.Number}, &res)
		m.post(func() {
			m.Starting.Set(false)
			if err != nil {
				m.Notice.Set("")
				m.toast("error", fillT("issues.startFailed", "number", strconv.Itoa(itemCopy.Number), "error", errorText(err)))
				return
			}
			if res.Started && res.TaskID != "" {
				m.Notice.Set("")
				m.openTask(res.TaskID)
				return
			}
			title := res.Title
			if title == "" {
				title = itemCopy.Title
			}
			m.Notice.Set(fill("issues.startedNoEngine", "title", title))
		})
		m.loadIssues(false)
	}()
}

func (m *IssuesModel) StartReview(pr ReviewPr) {
	if m.ReviewBusy.Peek() != 0 {
		return
	}
	if !m.begin("review:" + strconv.Itoa(pr.Number)) {
		return
	}
	m.ReviewBusy.Set(pr.Number)
	m.ReviewNotice.Set(fill("issues.review.preparing", "number", strconv.Itoa(pr.Number)))
	repo := pr.Repo
	prCopy := pr
	go func() {
		defer m.end("review:" + strconv.Itoa(prCopy.Number))
		req := func(timeout time.Duration, op string, args any, out any) error {
			ctx, cancel := context.WithTimeout(context.Background(), timeout)
			defer cancel()
			return m.do(ctx, op, args, out)
		}
		var prepared struct {
			Ref string `json:"ref"`
		}
		err := req(60*time.Second, "review.prepare", map[string]any{"repo": repo, "number": prCopy.Number}, &prepared)
		var taskID string
		if err == nil {
			prompt := fill("issues.review.prompt",
				"number", strconv.Itoa(prCopy.Number),
				"repo", prCopy.NameWithOwn,
				"title", prCopy.Title,
				"url", prCopy.URL,
				"head", prCopy.HeadRef,
				"base", prCopy.BaseRef,
			)
			if prepared.Ref != "" {
				prompt += "\n\n" + fill(i18nP("issues.review.refHint"), "ref", prepared.Ref)
			}
			var created struct {
				TaskID string `json:"taskId"`
			}
			err = req(60*time.Second, "task.create", map[string]any{"repo": repo, "prompt": prompt, "title": "Review #" + strconv.Itoa(prCopy.Number) + " " + prCopy.Title}, &created)
			taskID = created.TaskID
		}
		m.post(func() {
			m.ReviewBusy.Set(0)
			m.ReviewNotice.Set("")
			if err != nil {
				m.toast("error", fillT("issues.review.failed", "number", strconv.Itoa(prCopy.Number), "error", errorText(err)))
				return
			}
			if taskID != "" {
				m.openTask(taskID)
			}
		})
		m.loadReviews(false)
	}()
}

func (m *IssuesModel) taskLabel(id string) (string, bool) {
	for _, t := range m.app.Tasks.Peek() {
		if t.ID == id {
			return t.Label, true
		}
	}
	return "", false
}

func (m *IssuesModel) toast(kind, text string) {
	if m.ctx != nil {
		m.ctx.AddToast(ui.Toast{Type: kind, Title: text, Timeout: 6 * time.Second})
	}
}

func IssuesView(app *state.App, reg *feature.Registry) {
	m := issuesModelFor(app)
	if c := ui.Current(); c != nil {
		m.ctx = c
		app.Attach(c)
	}
	if app.Page.Peek() == "issues" {
		go m.Enter()
	}
	ui.Dynamic(func() {
		_ = app.Palette.Get()
		_ = m.ModsKnown.Get()
		_ = m.ModsOn.Get()
		_ = m.Source.Get()
		_ = m.Repos.Get()
		_ = m.Repo.Get()
		_ = m.Mine.Get()
		_ = m.Cursor.Get()
		_ = m.Items.Get()
		_ = m.Links.Get()
		_ = m.Loaded.Get()
		_ = m.Err.Get()
		_ = m.Stale.Get()
		_ = m.Starting.Get()
		_ = m.Notice.Get()
		_ = m.Reviews.Get()
		_ = m.ReviewsLoaded.Get()
		_ = m.ReviewsErr.Get()
		_ = m.ReviewsStale.Get()
		_ = m.ReviewBusy.Get()
		_ = m.ReviewNotice.Get()
		_ = app.Tasks.Get()
		ui.Column().Style(
			s.Width(s.Fill), s.Height(s.Fill), s.Grow(1), s.MinHeight(0),
			s.Background(func() s.Color { return app.Palette.Get().Paper }),
		).Children(func() {
			issuesHeader(app, m)
			issuesBody(app, m)
		})
	})
	issuesShortcuts(app, m)
}

func issuesHeader(app *state.App, m *IssuesModel) {
	repo := m.Repo.Get()
	repos := m.Repos.Get()
	note := i18nP("issues.noRepo")
	if repo != "" {
		note = baseName(repo)
		if len(repos) > 1 {
			note = ""
		}
	}
	if m.Mine.Get() {
		if note != "" {
			note += " · "
		}
		note += i18nP("issues.assignedFilter")
	}
	source := m.Source.Get()
	ui.Row().Style(
		s.Width(s.Fill), s.MinHeight(54), s.Padding(10, 24), s.Gap(10), s.Align(s.Center),
		s.BorderWidth(0, 0, 1, 0), s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
	).Children(func() {
		ui.Text(func() string { return i18nT("issues.title") }).Style(
			s.FontSize(typeScale(app).Display), s.FontWeight(s.Bold), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		if note != "" {
			ui.Text(func() string { return note }).Style(
				s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		}
		ui.Box().Style(s.Grow(1))
		if repo != "" && len(repos) > 1 {
			issuesRepoPicker(app, m)
		}
		ui.Row().Style(
			s.Radius(8), s.Padding(2), s.Gap(2), s.Background(func() s.Color { return app.Palette.Get().Inset }),
		).Label(func() string { return i18nT("issues.sourceIssues") }).Children(func() {
			for _, src := range []string{"issues", "reviews"} {
				src := src
				active := source == src
				key := "issues-source:" + src
				labelKey := "issues.sourceIssues"
				if src == "reviews" {
					labelKey = "issues.sourceReviews"
				}
				ui.Box().Style(
					s.Padding(5, 12), s.Radius(6), s.Cursor(s.CursorPointer),
					s.Background(func() s.Color {
						if active {
							return app.Palette.Get().Accent
						}
						return s.Transparent
					}),
				).OnClick(func() { m.SetSource(src) }).Key(key).Role(ui.RoleButton).
					Label(func() string { return i18nT(labelKey) }).Children(func() {
					ui.Text(func() string { return i18nT(labelKey) }).Style(
						s.FontSize(typeScale(app).Meta), s.FontWeight(s.Medium), s.SingleLine(true),
						s.TextColor(func() s.Color {
							if active {
								return app.Palette.Get().Paper
							}
							return app.Palette.Get().Muted
						}),
					)
				})
			}
		})
	})
}

func issuesRepoPicker(app *state.App, m *IssuesModel) {
	repos := m.Repos.Get()
	repo := m.Repo.Get()
	open := ui.NewSignal(false)
	ui.Box().Style(
		s.Padding(5, 10), s.Radius(8), s.Cursor(s.CursorPointer),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
	).PopoverMenuButton(func(mu *ui.Menu) {
		for _, r := range repos {
			r := r
			item := mu.Item(baseName(r))
			if r == repo {
				item.Checked(true)
			}
			item.OnClick(func() { m.SetRepo(r) })
		}
	}, ui.PopoverMenuButtonOptions{Open: open}).Key("issues-repo").Role(ui.RoleButton).Label(func() string { return baseName(repo) }).
		Children(func() {
			ui.Text(func() string { return baseName(repo) }).Style(s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
			icons.Icon("chevron-down").Style(s.Width(12), s.Height(12), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
		})
}

func issuesBody(app *state.App, m *IssuesModel) {
	if m.ModsKnown.Get() && !m.ModsOn.Get() {
		issuesEmpty(app, fill("kanban.pageOff", "name", i18nP("issues.title")), "")
		return
	}
	if m.Source.Get() == "reviews" {
		issuesReviews(app, m)
		return
	}
	repo := m.Repo.Get()
	if !m.Loaded.Get() {
		issuesPending(app)
		return
	}
	if errText := m.Err.Get(); errText != "" && !m.Stale.Get() {
		issuesError(app, m, issuesErrorHint(errText), func() { m.Reload(true) })
		return
	}
	if repo == "" {
		issuesEmpty(app, i18nP("issues.noWorkspace"), "")
		return
	}
	items := m.Items.Get()
	if len(items) == 0 {
		if m.Mine.Get() {
			issuesEmpty(app, i18nP("issues.noneMine"), i18nP("issues.showAll"), m.ToggleMine)
		} else {
			issuesEmpty(app, i18nP("issues.empty"), "")
		}
		return
	}
	if errText := m.Err.Get(); errText != "" {
		issuesError(app, m, issuesErrorHint(errText), func() { m.Reload(true) })
	}
	links := m.Links.Get()
	cursor := m.Cursor.Get()
	ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
		ui.Column().Style(s.Width(s.Fill), s.Padding(12, 24, 24, 24), s.Gap(4)).Children(func() {
			for i, item := range items {
				it := item
				idx := i
				active := idx == cursor
				linked := links[it.Number]
				ui.Column().Style(
					s.Width(s.Fill), s.Padding(9, 12), s.Radius(8), s.Gap(2), s.Cursor(s.CursorPointer),
					s.Background(func() s.Color {
						p := app.Palette.Get()
						if active {
							return p.Hover
						}
						return s.Transparent
					}),
				).OnClick(func() {
					if m.Cursor.Peek() == idx {
						m.StartWork(it)
					} else {
						m.Cursor.Set(idx)
					}
				}).Key("issues-row:" + strconv.Itoa(it.Number)).Role(ui.RoleButton).Label(func() string { return it.Title }).
					Children(func() {
						ui.Row().Style(s.Width(s.Fill), s.Gap(10), s.Align(s.Center)).Children(func() {
							ui.Text(func() string { return it.Title }).Style(
								s.FontSize(typeScale(app).Body), s.FontWeight(s.Medium), s.Grow(1), s.SingleLine(true),
								s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
							)
							if age := updatedAge(it.UpdatedAt); age != "" {
								ui.Text(age).Style(
									s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
								)
							}
						})
						ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
							bits := []string{"#" + strconv.Itoa(it.Number)}
							if it.Author != "" {
								bits = append(bits, it.Author)
							}
							if len(it.Labels) > 0 {
								n := len(it.Labels)
								if n > 2 {
									n = 2
								}
								bits = append(bits, it.Labels[:n]...)
							}
							ui.Text(strings.Join(bits, " · ")).Style(
								s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.Grow(1),
								s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
							)
							if linked != "" {
								title, ok := m.taskLabel(linked)
								if !ok {
									title = linked
								}
								ui.Text(fill("issues.linkedChip", "title", title)).Style(
									s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
								)
							}
						})
					})
			}
			if notice := m.Notice.Get(); notice != "" {
				ui.Text(func() string { return notice }).Style(
					s.FontSize(typeScale(app).Meta), s.Padding(8, 4), s.Wrap(true), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			}
		})
	})
}

func issuesReviews(app *state.App, m *IssuesModel) {
	if !m.ReviewsLoaded.Get() {
		issuesPending(app)
		return
	}
	if errText := m.ReviewsErr.Get(); errText != "" && !m.ReviewsStale.Get() {
		issuesError(app, m, reviewErrorHint(errText), func() { m.Reload(true) })
		return
	}
	reply := m.Reviews.Get()
	if reply == nil {
		issuesPending(app)
		return
	}
	if errText := m.ReviewsErr.Get(); errText != "" && m.ReviewsStale.Get() {
		issuesError(app, m, reviewErrorHint(errText), func() { m.Reload(true) })
	}
	if len(reply.Prs) == 0 {
		issuesEmpty(app, i18nP("issues.review.empty"), "")
		if reply.Other > 0 {
			ui.Text(func() string { return fill("issues.review.other", "count", strconv.Itoa(reply.Other)) }).Style(
				s.FontSize(typeScale(app).Meta), s.Padding(0, 24), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		}
		return
	}
	cursor := m.Cursor.Get()
	busy := m.ReviewBusy.Get()
	ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
		ui.Column().Style(s.Width(s.Fill), s.Padding(12, 24, 24, 24), s.Gap(4)).Children(func() {
			for i, pr := range reply.Prs {
				it := pr
				idx := i
				active := idx == cursor
				ui.Column().Style(
					s.Width(s.Fill), s.Padding(9, 12), s.Radius(8), s.Gap(2), s.Cursor(s.CursorPointer),
					s.Background(func() s.Color {
						p := app.Palette.Get()
						if active {
							return p.Hover
						}
						return s.Transparent
					}),
				).OnClick(func() { m.Cursor.Set(idx) }).Key("issues-review-row:" + strconv.Itoa(it.Number)).
					Children(func() {
						ui.Row().Style(s.Width(s.Fill), s.Gap(10), s.Align(s.Center)).Children(func() {
							ui.Text(func() string { return it.Title }).Style(
								s.FontSize(typeScale(app).Body), s.FontWeight(s.Medium), s.Grow(1), s.SingleLine(true),
								s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
							)
							if age := updatedAge(it.CreatedAt); age != "" {
								ui.Text(age).Style(
									s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
								)
							}
							primaryButton(app, "issues-review:"+strconv.Itoa(it.Number), func() string { return i18nT("issues.review.start") }, func() bool {
								return busy != 0
							}, func() { m.StartReview(it) })
						})
						ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
							short := it.NameWithOwn
							if i := strings.Index(short, "/"); i >= 0 {
								short = short[i+1:]
							}
							bits := []string{short + "#" + strconv.Itoa(it.Number)}
							if it.Author != "" {
								bits = append(bits, it.Author)
							}
							if it.IsDraft {
								bits = append(bits, i18nP("issues.review.draft"))
							}
							if it.Fork {
								bits = append(bits, i18nP("issues.review.fork"))
							}
							switch it.Checks {
							case "passing":
								bits = append(bits, i18nP("issues.review.checksPassing"))
							case "failing":
								bits = append(bits, i18nP("issues.review.checksFailing"))
							case "pending":
								bits = append(bits, i18nP("issues.review.checksPending"))
							}
							ui.Text(strings.Join(bits, " · ")).Style(
								s.FontSize(typeScale(app).Meta), s.SingleLine(true), s.Grow(1),
								s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
							)
							ui.Text("+"+strconv.Itoa(it.Additions)+" −"+strconv.Itoa(it.Deletions)).Style(
								s.FontSize(typeScale(app).Meta), s.SingleLine(true),
								s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
							)
						})
					})
			}
			if reply.Other > 0 {
				ui.Text(func() string { return fill("issues.review.other", "count", strconv.Itoa(reply.Other)) }).Style(
					s.FontSize(typeScale(app).Meta), s.Padding(8, 4), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			}
			if notice := m.ReviewNotice.Get(); notice != "" {
				ui.Text(func() string { return notice }).Style(
					s.FontSize(typeScale(app).Meta), s.Padding(4), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			}
		})
	})
}

func issuesEmpty(app *state.App, text, action string, clicks ...func()) {
	var onClick func()
	if len(clicks) > 0 {
		onClick = clicks[0]
	}
	ui.Column().Style(s.Width(s.Fill), s.Grow(1), s.Align(s.Center), s.Justify(s.Center), s.Gap(10), s.Padding(32)).Children(func() {
		ui.Text(func() string { return text }).Style(
			s.FontSize(typeScale(app).Body), s.Wrap(true), s.Align(s.Center),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		if action != "" && onClick != nil {
			linkButton(app, "issues-empty-action", func() string { return action }, onClick, app.Palette.Get().Accent)
		}
	})
}

func issuesError(app *state.App, m *IssuesModel, text string, retry func()) {
	ui.Row().Style(s.Width(s.Fill), s.Padding(14, 24), s.Gap(10), s.Align(s.Center)).Children(func() {
		ui.Text(func() string { return text }).Style(
			s.FontSize(typeScale(app).Body), s.Grow(1), s.Wrap(true), s.TextColor(func() s.Color { return app.Palette.Get().Error }),
		)
		linkButton(app, "issues-retry", func() string { return i18nT("issues.reload") }, retry, app.Palette.Get().Accent)
	})
}

func issuesPending(app *state.App) {
	ui.Column().Style(s.Width(s.Fill), s.Padding(16, 24), s.Gap(10)).Children(func() {
		for i := range 6 {
			w := float32(1)
			if i%3 == 1 {
				w = 0.7
			} else if i%3 == 2 {
				w = 0.5
			}
			ui.Box().Style(s.Width(s.Percent(w*100)), s.Height(30), s.Radius(6),
				s.Background(func() s.Color { return app.Palette.Get().Inset }))
		}
	})
}

func issuesErrorHint(errText string) string {
	switch {
	case strings.HasPrefix(errText, "no-remote"):
		return i18nP("issues.errorHint.noRemote")
	case strings.HasPrefix(errText, "gh-missing"):
		return i18nP("issues.errorHint.ghMissing")
	case strings.HasPrefix(errText, "auth"):
		return i18nP("issues.errorHint.auth")
	}
	return fill("issues.errorHint.fallback", "message", errText)
}

func reviewErrorHint(reason string) string {
	switch reason {
	case "missing":
		return i18nP("issues.review.gh.missing")
	case "unauthenticated":
		return i18nP("issues.review.gh.unauthenticated")
	case "failed":
		return i18nP("issues.review.gh.failed")
	}
	if strings.HasPrefix(reason, "E_") || strings.Contains(reason, ": ") {
		return reason
	}
	if strings.HasPrefix(reason, "gh-") {
		return reviewErrorHint(strings.TrimPrefix(reason, "gh-"))
	}
	return reason
}

func issuesShortcuts(app *state.App, m *IssuesModel) {
	ui.Shortcut(0, ui.KeyEscape, func() {
		app.Page.Set("")
	})
	if app.Page.Peek() != "issues" {
		return
	}
	rowCount := func() int {
		if m.Source.Peek() == "reviews" {
			if r := m.Reviews.Peek(); r != nil {
				return len(r.Prs)
			}
			return 0
		}
		return len(m.Items.Peek())
	}
	move := func(delta int) {
		n := rowCount()
		if n == 0 {
			return
		}
		next := m.Cursor.Peek() + delta
		if next < 0 {
			next = 0
		}
		if next >= n {
			next = n - 1
		}
		m.Cursor.Set(next)
	}
	ui.Shortcut(0, ui.KeyDown, func() { move(1) })
	ui.Shortcut(0, ui.KeyUp, func() { move(-1) })
	ui.Shortcut(0, ui.KeyJ, func() { move(1) })
	ui.Shortcut(0, ui.KeyK, func() { move(-1) })
	ui.Shortcut(0, ui.KeyEnter, func() { m.StartSelected() })
	ui.Shortcut(0, ui.KeyR, func() { m.Reload(true) })
	ui.Shortcut(0, ui.KeyA, func() {
		if m.Source.Peek() == "issues" {
			m.ToggleMine()
		}
	})
	ui.Shortcut(0, ui.KeyTab, func() {
		repos := m.Repos.Peek()
		if len(repos) <= 1 {
			return
		}
		cur := 0
		repo := m.Repo.Peek()
		for i, r := range repos {
			if r == repo {
				cur = i
				break
			}
		}
		m.SetRepo(repos[(cur+1)%len(repos)])
	})
	ui.Shortcut(ui.Shift, ui.KeyTab, func() {
		repos := m.Repos.Peek()
		if len(repos) <= 1 {
			return
		}
		cur := 0
		repo := m.Repo.Peek()
		for i, r := range repos {
			if r == repo {
				cur = i
				break
			}
		}
		m.SetRepo(repos[(cur-1+len(repos))%len(repos)])
	})
}

func nowMillis() int64 { return time.Now().UnixMilli() }

func relativeAge(ms, now float64) string {
	delta := now - ms
	if delta < 0 {
		delta = 0
	}
	minutes := int(math.Floor(delta / 60000))
	hours := minutes / 60
	days := hours / 24
	switch {
	case minutes < 1:
		return strconv.Itoa(int(delta/1000)) + "s"
	case hours < 1:
		return strconv.Itoa(minutes) + "m"
	case days < 1:
		return strconv.Itoa(hours) + "h"
	}
	return strconv.Itoa(days) + "d"
}

func updatedAge(stamp string) string {
	t, err := time.Parse(time.RFC3339, stamp)
	if err != nil {
		return ""
	}
	return relativeAge(float64(t.UnixMilli()), float64(nowMillis()))
}
