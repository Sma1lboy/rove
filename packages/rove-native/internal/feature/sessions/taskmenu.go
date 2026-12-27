package sessions

import (
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/archiveflow"
	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/feature/bots"
	"rove-native/internal/i18n"
	"rove-native/internal/keys"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

func label(m *ui.Menu, key string, run func()) {
	m.Item(i18n.T("sessions." + key)).OnClick(run)
}

func openTab(app *state.App, taskID, kind string) error {
	args := map[string]any{"taskId": taskID, "kind": kind}
	if kind == "engine" {
		args["latest"] = true
	}
	var reply struct {
		TabID  string `json:"tabId"`
		TaskID string `json:"taskId"`
	}
	if err := kit.Call(app, 30*time.Second, "tab.new", args, &reply); err != nil {
		return err
	}
	if reply.TaskID != "" {
		taskID = reply.TaskID
	}
	app.Post(func() {
		app.RefreshTasks()
		app.Select(taskID)
		app.SetBootTab(taskID, reply.TabID)
	})
	return nil
}

func background(app *state.App, run func() error) {
	go func() {
		if err := run(); err != nil {
			app.Post(func() { toast(app, "error", kit.ErrorText(err)) })
		}
	}()
}

func copyText(app *state.App, key, text string) {
	if v, ok := windows.Load(app); ok {
		v.(*ui.Context).WriteClipboard(text)
		toast(app, "", fill(key, "text", text))
	}
}

func copyPath(app *state.App, taskID string) {
	background(app, func() error {
		var reply struct {
			Task struct {
				WorktreePath string `json:"worktreePath"`
			} `json:"task"`
		}
		if err := kit.Call(app, 15*time.Second, "task.get", map[string]any{"taskId": taskID}, &reply); err != nil {
			return err
		}
		app.Post(func() { copyText(app, "sessions.copiedPath", reply.Task.WorktreePath) })
		return nil
	})
}

func openEditor(app *state.App, taskID string) {
	background(app, func() error {
		var reply struct {
			Outcome string `json:"outcome"`
			Label   string `json:"label"`
		}
		if err := kit.Call(app, 20*time.Second, "task.openEditor", map[string]any{"taskId": taskID}, &reply); err != nil {
			return err
		}
		app.Post(func() {
			switch reply.Outcome {
			case "noEditor":
				toast(app, "error", i18n.Peek("sessions.noEditor"))
			case "failed":
				toast(app, "error", fill("sessions.openWorktreeFailed", "label", reply.Label))
			}
		})
		return nil
	})
}

func syncBase(app *state.App, taskID string) {
	background(app, func() error {
		var reply struct {
			BaseRef        string `json:"baseRef"`
			AlreadyCurrent bool   `json:"alreadyCurrent"`
		}
		err := kit.Call(app, 120*time.Second, "task.syncBase", map[string]any{"taskId": taskID}, &reply)
		app.Post(func() {
			if err == nil {
				key := "sessions.syncDone"
				if reply.AlreadyCurrent {
					key = "sessions.syncCurrent"
				}
				toast(app, "", fill(key, "base", reply.BaseRef))
				return
			}
			msg := kit.ErrorText(err)
			for code, key := range map[string]string{"SYNC_CONFLICT": "sessions.syncConflict", "SYNC_WORKTREE_DIRTY": "sessions.syncDirty"} {
				if _, rest, ok := strings.Cut(msg, code); ok {
					files := strings.TrimSpace(strings.TrimPrefix(rest, ":"))
					if files == "" {
						files = "?"
					}
					toast(app, "error", fill(key, "files", files))
					return
				}
			}
			toast(app, "error", fill("sessions.syncFailed", "error", msg))
		})
		return nil
	})
}

func fixChecks(app *state.App, taskID string) {
	background(app, func() error {
		var reply struct {
			Outcome string `json:"outcome"`
			Detail  string `json:"detail"`
		}
		err := kit.Call(app, 30*time.Second, "task.fixChecks", map[string]any{"taskId": taskID}, &reply)
		app.Post(func() {
			switch {
			case kit.ErrorCode(err) == "INPUT_TYPED":
				toast(app, "error", i18n.Peek("sessions.inputTyped"))
			case err != nil:
				toast(app, "error", kit.ErrorText(err))
			case reply.Outcome == "sent":
				toast(app, "", i18n.Peek("sessions.fixSent"))
			case reply.Detail != "":
				toast(app, "error", firstLine(reply.Detail))
			}
		})
		return nil
	})
}

func renameTask(app *state.App, task state.Task) {
	askText(app, textReq{
		title: i18n.Peek("sessions.menuRename"), initial: task.Title, submit: i18n.Peek("sessions.save"), required: true,
		run: func(v string) error {
			return kit.Call(app, 20*time.Second, "task.rename", map[string]any{"taskId": task.ID, "title": v}, nil)
		},
	})
}

func renameBranch(app *state.App, task state.Task) {
	askText(app, textReq{
		title: i18n.Peek("sessions.renameBranch"), initial: task.Branch, submit: i18n.Peek("sessions.save"), required: true,
		run: func(v string) error {
			return kit.Call(app, 30*time.Second, "task.setBranch", map[string]any{"taskId": task.ID, "branch": v}, nil)
		},
	})
}

func moveToProject(app *state.App, task state.Task) {
	background(app, func() error {
		var reply struct {
			Repos []string `json:"repos"`
		}
		if err := kit.Call(app, 15*time.Second, "repos.list", nil, &reply); err != nil {
			return err
		}
		app.Post(func() {
			repos := slices.DeleteFunc(reply.Repos, func(r string) bool {
				return strings.HasPrefix(r, "ssh://") || (!task.NoProject && r == task.Repo)
			})
			var choices []choice
			if task.Kind == "dir" && !task.NoProject {
				choices = append(choices, choice{label: i18n.Peek("sessions.moveToProjectNone")})
			}
			names := map[string]int{}
			for _, r := range repos {
				names[filepath.Base(r)]++
			}
			for _, r := range repos {
				name := filepath.Base(r)
				if names[name] > 1 {
					name = r
				}
				choices = append(choices, choice{label: name, value: r})
			}
			if len(choices) == 0 {
				toast(app, "error", i18n.Peek("sessions.moveToProjectEmpty"))
				return
			}
			ask(app, confirmReq{
				title: i18n.Peek("sessions.moveToProjectTitle"), choices: choices,
				chosen: func(repo string) error {
					var target any
					name := i18n.Peek("sessions.moveToProjectNone")
					if repo != "" {
						target, name = repo, filepath.Base(repo)
					}
					if err := kit.Call(app, 30*time.Second, "task.moveToProject", map[string]any{"taskId": task.ID, "repo": target}, nil); err != nil {
						return err
					}
					app.Post(func() { toast(app, "", fill("sessions.movedToProject", "project", name)) })
					return nil
				},
			})
		})
		return nil
	})
}

func pinItem(app *state.App, m *ui.Menu, task state.Task) {
	key := "menuPin"
	if task.Pinned {
		key = "menuUnpin"
	}
	label(m, key, func() { send(app, "task.pin", map[string]any{"taskId": task.ID, "pinned": !task.Pinned}) })
}

func copyIDItem(app *state.App, m *ui.Menu, task state.Task) {
	label(m, "copyId", func() { copyText(app, "sessions.copiedId", task.ID) })
}

func endItems(app *state.App, m *ui.Menu, task state.Task) {
	key := "menuArchive"
	if task.Archived {
		key = "unarchive"
	}
	label(m, key, func() { archiveflow.Open(app, task.ID) })
	label(m, "menuDelete", func() { Remove(app, task.ID) })
}

func botMenu(app *state.App, m *ui.Menu, task state.Task) {
	if task.Machine == nil {
		label(m, "newChat", func() { bots.OpenNewConversation(app, task.ID) })
		m.Separator()
	}
	label(m, "menuRename", func() { renameTask(app, task) })
	pinItem(app, m, task)
	m.Separator()
	copyIDItem(app, m, task)
	m.Separator()
	hide := "hideBot"
	if task.Archived {
		hide = "showBot"
	}
	label(m, hide, func() { archiveflow.Open(app, task.ID) })
	if task.Machine == nil {
		label(m, "deleteBotMenu", func() { deleteBot(app, task.ID, task.Name()) })
	}
}

// canContinueFork is rove-web's canFork: the session owns its code and that code is reachable.
func canContinueFork(t bridge.TaskRow) bool {
	if t.Archived || t.Deleting || t.NoProject || t.NoWorktree || (t.Machine != nil && t.Machine.Stale) {
		return false
	}
	ownsBranch := t.OwnsBranch != nil && *t.OwnsBranch
	if t.WorkspaceOn != "" {
		return ownsBranch
	}
	return t.Kind == "task"
}

func canRunAgain(t bridge.TaskRow) bool {
	return !t.Archived && !t.Deleting && t.HasPrompt && !(t.Machine != nil && t.WorkspaceOn != "")
}

// Handoff continues a tab's conversation in another engine; the app wires it in.
var Handoff func(app *state.App, taskID, tabID string)

// taskMenu keeps rove-web's sections and order: open, edit, git, copy, then rare entries under More, then danger.
func taskMenu(app *state.App, reg *feature.Registry, a *actions, it Item) func(m *ui.Menu) {
	return func(m *ui.Menu) {
		task, ok := findTask(app, it.ID)
		if !ok {
			return
		}
		switch task.Connector {
		case "bot":
			botMenu(app, m, task)
			return
		case "bot-chat":
			label(m, "newChat", func() { bots.OpenNewConversation(app, task.ID) })
			label(m, "menuRename", func() { renameTask(app, task) })
			pinItem(app, m, task)
			copyIDItem(app, m, task)
			m.Separator()
			endItems(app, m, task)
			return
		}
		local := task.Machine == nil
		host := codeHost(task)
		ownsBranch := task.OwnsBranch != nil && *task.OwnsBranch
		ownsCode := task.Kind == "task" || (task.WorkspaceOn != "" && ownsBranch)
		var rare []func(*ui.Menu)
		tuck := func(add func(*ui.Menu)) { rare = append(rare, add) }
		entry := func(key string, run func()) func(*ui.Menu) {
			return func(m *ui.Menu) { label(m, key, run) }
		}

		label(m, "newChat", func() { background(app, func() error { return openTab(app, task.ID, "engine") }) })
		if Handoff != nil {
			label(m, "menuHandoff", func() {
				app.Select(task.ID)
				Handoff(app, task.ID, "tab-1")
			})
		}
		label(m, "newShell", func() { background(app, func() error { return openTab(app, task.ID, "shell") }) })
		if task.Kind == "task" && ownsBranch && task.Branch != "" && task.SharesWorkspace == "" && local && task.ExtraRepoCount == 0 {
			tuck(entry("newFromBranch", func() {
				worktree := true
				feature.OpenNewSession(app, state.NewSessionSeed{Repo: task.Repo, BaseBranch: task.Branch, Worktree: &worktree})
			}))
		}
		if task.StartsAt != "" {
			label(m, "menuStartNow", func() { send(app, "task.startScheduledNow", map[string]any{"taskId": task.ID}) })
			label(m, "menuCancelStart", func() { send(app, "task.cancelScheduledStart", map[string]any{"taskId": task.ID}) })
		}
		if canContinueFork(task.Row()) {
			label(m, "menuFork", func() { app.OpenFork(task.ID) })
		}
		if canRunAgain(task.Row()) {
			label(m, "menuRunAgain", func() { app.OpenRunAgain(task.ID) })
		}
		if group := compareGroup(app, task.ID); group != "" {
			m.Item(i18n.T("sessions.menuCompare")).OnClick(func() {
				app.PageArg.Set(group)
				app.Page.Set("compare")
			})
		}
		if host == "" {
			label(m, "openEditor", func() { openEditor(app, task.ID) })
		}
		if it.ChildCount > 0 {
			folded, set := a.collapsed.Peek()[FoldKey(it.ID)]
			if !set {
				folded = it.Collapsed
			}
			key := "menuCollapse"
			if folded {
				key = "menuExpand"
			}
			tuck(entry(key, func() { setFold(a.collapsed, it.ID, !folded) }))
		}
		m.Separator()

		if task.GroupTitle != "" {
			label(m, "ungroup", func() { send(app, "task.group", map[string]any{"taskId": task.ID}) })
		}
		label(m, "menuRename", func() { renameTask(app, task) })
		pinItem(app, m, task)
		if local {
			tuck(entry("menuReorder", func() {
				if r := railFor(app); r != nil {
					keys.FocusSurface(app, keys.SurfaceSidebar)
					r.setMove(!r.moving.Peek())
				}
			}))
		}
		if parent, ok := findTask(app, task.ParentTaskID); ok && local && parent.Repo != task.Repo {
			label(m, "moveOut", func() { send(app, "task.moveOut", map[string]any{"taskId": task.ID}) })
		}
		if local && !task.Routine && task.ParentTaskID == "" && task.ExtraRepoCount == 0 {
			tuck(entry("moveToProject", func() { moveToProject(app, task) }))
		}
		m.Separator()

		if task.PR != nil && task.PR.CheckState == "failing" {
			label(m, "fixChecks", func() { fixChecks(app, task.ID) })
		}
		if ownsCode && task.Branch != "" && (task.Machine == nil || !task.Machine.Stale) {
			tuck(entry("syncBase", func() { syncBase(app, task.ID) }))
		}
		if task.Branch != "" {
			tuck(entry("renameBranch", func() { renameBranch(app, task) }))
		}
		// ponytail: the web also hides Land once a merged PR has nothing newer; the Land preflight says so itself.
		if ownsCode && task.Branch != "" {
			key := "menuLand"
			if host != "" {
				key = "publishButton"
			}
			label(m, key, func() { Land(app, task.ID) })
		}
		m.Submenu(i18n.T("sessions.copy"), func(m *ui.Menu) {
			copyIDItem(app, m, task)
			if task.Branch != "" {
				label(m, "copyBranch", func() { copyText(app, "sessions.copiedBranch", task.Branch) })
			}
			label(m, "copyPath", func() { copyPath(app, task.ID) })
		})
		if len(rare) > 0 {
			m.Submenu(i18n.T("sessions.more"), func(m *ui.Menu) {
				for _, add := range rare {
					add(m)
				}
			})
		}
		m.Separator()
		endItems(app, m, task)
	}
}

// compareGroup is the attempt group a session shares with at least one other.
func compareGroup(app *state.App, id string) string {
	rows := app.Payload.Peek().Tasks
	group, count := "", 0
	for _, t := range rows {
		if t.ID == id {
			group = t.GroupID
		}
	}
	for _, t := range rows {
		if group != "" && t.GroupID == group {
			count++
		}
	}
	if count < 2 {
		return ""
	}
	return group
}
