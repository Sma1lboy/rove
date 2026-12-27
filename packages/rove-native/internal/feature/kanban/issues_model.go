package kanban

import (
	"slices"
	"strconv"
	"sync"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/mods"
	"rove-native/internal/state"
)

const itemsFresh = 15 * time.Second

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

type cachedItems struct {
	items []WorkItem
	links map[int]string
	at    time.Time
}

type IssuesModel struct {
	app     *state.App
	ctx     *ui.Context
	loading map[string]bool
	cache   map[string]cachedItems
	rows    map[int]ui.Element

	Source *ui.Signal[string]
	Repos  *ui.Signal[[]string]
	Repo   *ui.Signal[string]
	Mine   *ui.Signal[bool]
	Cursor *ui.Signal[int]

	Items    *ui.Signal[[]WorkItem]
	Links    *ui.Signal[map[int]string]
	Loaded   *ui.Signal[bool]
	Err      *ui.Signal[string]
	Stale    *ui.Signal[bool]
	Starting *ui.Signal[bool]
	Notice   *ui.Signal[string]

	Reviews      *ui.Signal[*ReviewReply]
	ReviewsErr   *ui.Signal[string]
	ReviewBusy   *ui.Signal[int]
	ReviewNotice *ui.Signal[string]
}

var (
	issuesMu     sync.Mutex
	issuesModels = map[*state.App]*IssuesModel{}
)

func RegisterIssues(r *feature.Registry) {
	r.AddPage(feature.Page{
		ID: "issues", Title: func() string { return i18n.Peek("issues.title") }, Icon: "circle-dot", View: IssuesView,
		Visible: func(app *state.App) bool { return mods.Installed(app, "issues") },
	})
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
		app:          app,
		loading:      map[string]bool{},
		cache:        map[string]cachedItems{},
		rows:         map[int]ui.Element{},
		Source:       ui.NewSignal("issues"),
		Repos:        ui.NewSignalFunc([]string(nil), slices.Equal[[]string]),
		Repo:         ui.NewSignal(""),
		Mine:         ui.NewSignal(false),
		Cursor:       ui.NewSignal(0),
		Items:        ui.NewSignalFunc([]WorkItem(nil), nil),
		Links:        ui.NewSignalFunc(map[int]string{}, nil),
		Loaded:       ui.NewSignal(false),
		Err:          ui.NewSignal(""),
		Stale:        ui.NewSignal(false),
		Starting:     ui.NewSignal(false),
		Notice:       ui.NewSignal(""),
		Reviews:      ui.NewSignal[*ReviewReply](nil),
		ReviewsErr:   ui.NewSignal(""),
		ReviewBusy:   ui.NewSignal(0),
		ReviewNotice: ui.NewSignal(""),
	}
	app.Client.OnOpen(func() {
		app.Post(func() {
			if app.Page.Peek() == "issues" {
				m.loadRepos()
			}
		})
	})
	return m
}

func (m *IssuesModel) begin(key string) bool {
	if m.loading[key] {
		return false
	}
	m.loading[key] = true
	return true
}

func (m *IssuesModel) end(key string) { delete(m.loading, key) }

func (m *IssuesModel) reset() {
	m.Repo.Set("")
	m.Mine.Set(false)
	m.Cursor.Set(0)
	m.Notice.Set("")
	m.ReviewNotice.Set("")
}

func (m *IssuesModel) loadRepos() {
	repos := taskRepos(m.app)
	m.Repos.Set(repos)
	if repo := m.Repo.Peek(); repoIndex(repos, repo) < 0 {
		repo = ""
		if len(repos) > 0 {
			repo = repos[max(0, repoIndex(repos, selectedRepo(m.app)))]
		}
		m.Repo.Set(repo)
		m.Cursor.Set(0)
	}
	m.Reload(false)
}

func (m *IssuesModel) switched() {
	m.Cursor.Set(0)
	m.Notice.Set("")
	m.Reload(false)
}

func (m *IssuesModel) SetRepo(repo string) {
	m.Repo.Set(repo)
	m.switched()
}

func (m *IssuesModel) SetSource(source string) {
	if m.Source.Peek() != source {
		m.Source.Set(source)
		m.switched()
	}
}

func (m *IssuesModel) ToggleMine() {
	m.Mine.Update(func(old bool) bool { return !old })
	m.switched()
}

func (m *IssuesModel) Reload(force bool) {
	if m.Source.Peek() == "reviews" {
		m.loadReviews(force)
	} else {
		m.loadIssues(force)
	}
}

func (m *IssuesModel) show(c cachedItems) {
	m.Items.Set(c.items)
	m.Links.Set(c.links)
	m.Loaded.Set(true)
	if m.Cursor.Peek() >= len(c.items) {
		m.Cursor.Set(0)
	}
}

func (m *IssuesModel) loadIssues(force bool) {
	repo, mine := m.Repo.Peek(), m.Mine.Peek()
	key := repo + ":" + strconv.FormatBool(mine)
	m.Err.Set("")
	cached, ok := m.cache[key]
	if ok {
		m.show(cached)
	} else {
		m.Items.Set(nil)
		m.Loaded.Set(repo == "")
	}
	m.Stale.Set(ok && time.Since(cached.at) > itemsFresh)
	if repo == "" || !m.begin(key) {
		return
	}
	args := map[string]any{"repo": repo, "limit": 30}
	if mine {
		args["assignee"] = "@me"
	}
	if force {
		args["refresh"] = true
	}
	go func() {
		var reply WorkItemList
		err := kit.Call(m.app, 20*time.Second, "workitem.list", args, &reply)
		var links WorkItemLinks
		_ = kit.Call(m.app, 20*time.Second, "workitem.links", map[string]any{"repo": repo}, &links)
		m.app.Post(func() {
			m.end(key)
			current := repo == m.Repo.Peek() && mine == m.Mine.Peek()
			if err != nil {
				if current {
					m.Err.Set(kit.ErrorText(err))
					m.Loaded.Set(true)
				}
				return
			}
			next := cachedItems{items: reply.Items, links: map[int]string{}, at: time.Now()}
			for _, l := range links.Links {
				next.links[l.Number] = l.TaskID
			}
			m.cache[key] = next
			if current {
				m.Stale.Set(false)
				m.show(next)
			}
		})
	}()
}

func (m *IssuesModel) loadReviews(force bool) {
	if !m.begin("reviews") {
		return
	}
	args := map[string]any{}
	if force {
		args["refresh"] = true
	}
	kit.Go(m.app, 25*time.Second, "review.queue", args, func(reply ReviewReply, err error) {
		m.end("reviews")
		if err != nil {
			m.ReviewsErr.Set(kit.ErrorText(err))
			return
		}
		m.ReviewsErr.Set("")
		m.Reviews.Set(&reply)
		if m.Source.Peek() == "reviews" && m.Cursor.Peek() >= len(reply.Prs) {
			m.Cursor.Set(0)
		}
	})
}

func (m *IssuesModel) openTask(id string) {
	m.app.Page.Set("")
	m.app.Selected.Set(id)
}

func (m *IssuesModel) rowCount() int {
	if m.Source.Peek() != "reviews" {
		return len(m.Items.Peek())
	}
	if r := m.Reviews.Peek(); r != nil {
		return len(r.Prs)
	}
	return 0
}

func (m *IssuesModel) StartSelected() {
	idx := m.Cursor.Peek()
	if idx < 0 || idx >= m.rowCount() {
		return
	}
	if m.Source.Peek() == "reviews" {
		m.StartReview(m.Reviews.Peek().Prs[idx])
		return
	}
	m.StartWork(m.Items.Peek()[idx])
}

func (m *IssuesModel) StartWork(item WorkItem) {
	repo := m.Repo.Peek()
	if repo == "" || m.Starting.Peek() {
		return
	}
	if linked := m.Links.Peek()[item.Number]; linked != "" {
		m.Notice.Set(fill("issues.openingLinked", "title", m.sessionTitle(linked)))
		m.openTask(linked)
		return
	}
	number := strconv.Itoa(item.Number)
	m.Starting.Set(true)
	m.Notice.Set(fill("issues.starting", "number", number))
	args := map[string]any{"repo": repo, "number": item.Number}
	kit.Go(m.app, 60*time.Second, "workitem.start", args, func(res WorkItemStart, err error) {
		m.Starting.Set(false)
		m.Notice.Set("")
		switch {
		case err != nil:
			kit.Toast(m.ctx, "error", fill("issues.startFailed", "number", number, "error", kit.ErrorText(err)))
		case res.Started && res.TaskID != "":
			m.openTask(res.TaskID)
		default:
			title := res.Title
			if title == "" {
				title = item.Title
			}
			m.Notice.Set(fill("issues.startedNoEngine", "title", title))
		}
		m.loadIssues(false)
	})
}

func (m *IssuesModel) StartReview(pr ReviewPr) {
	if m.ReviewBusy.Peek() != 0 {
		return
	}
	number := strconv.Itoa(pr.Number)
	m.ReviewBusy.Set(pr.Number)
	m.ReviewNotice.Set(fill("issues.review.preparing", "number", number))
	args := map[string]any{"repo": pr.Repo, "number": pr.Number}
	kit.Go(m.app, 60*time.Second, "review.prepare", args, func(prepared struct {
		Ref string `json:"ref"`
	}, err error) {
		m.ReviewBusy.Set(0)
		m.ReviewNotice.Set("")
		if err != nil {
			kit.Toast(m.ctx, "error", fill("issues.review.failed", "number", number, "error", kit.ErrorText(err)))
			return
		}
		worktree := true
		feature.OpenNewSession(m.app, state.NewSessionSeed{
			Repo:       pr.Repo,
			BaseBranch: prepared.Ref,
			Prompt: fill("issues.review.prompt", "number", number, "repo", pr.NameWithOwn,
				"title", pr.Title, "url", pr.URL, "head", pr.HeadRef, "base", pr.BaseRef),
			Worktree: &worktree,
		})
	})
}

func (m *IssuesModel) sessionTitle(id string) string {
	for _, t := range m.app.Tasks.Peek() {
		if t.ID == id {
			return t.Label
		}
	}
	return id
}
