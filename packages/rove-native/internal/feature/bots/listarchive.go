package bots

import (
	"slices"
	"strings"
	"time"

	"rove-native/internal/kit"
	"rove-native/internal/state"
)

const listNamed = 8

type listPreflight struct {
	TaskID            string `json:"taskId"`
	Live              int    `json:"live"`
	Blocked           string `json:"blocked"`
	Lost              bool   `json:"lost"`
	BackgroundUnknown bool   `json:"backgroundUnknown"`
}

type listArchiveReply struct {
	Changed  []string `json:"changed"`
	Promoted []string `json:"promoted"`
}

func listNames(names []string) string {
	text := strings.Join(names[:min(len(names), listNamed)], "\n")
	if more := len(names) - listNamed; more > 0 {
		text += "\n+" + itoa(more)
	}
	return text
}

func listSubtree(rows []Task, root string) map[string]bool {
	reach := map[string]bool{root: true}
	for grew := true; grew; {
		grew = false
		for _, t := range rows {
			if !reach[t.ID] && reach[t.ParentTaskID] {
				reach[t.ID], grew = true, true
			}
		}
	}
	return reach
}

func listAlive(t Task) bool {
	for _, tab := range t.TabStatus {
		if tab.Alive {
			return true
		}
	}
	return false
}

func listStopNotes(going []Task, checked []listPreflight) []string {
	rows := map[string]listPreflight{}
	for _, row := range checked {
		rows[row.TaskID] = row
	}
	live := 0
	var lost, unsure []string
	for _, t := range going {
		row := rows[t.ID]
		if row.Live > 0 {
			live++
		}
		if row.Lost {
			lost = append(lost, t.Name())
		}
		if row.BackgroundUnknown {
			unsure = append(unsure, t.Name())
		}
	}
	var notes []string
	switch {
	case live == 1:
		notes = append(notes, listPeek("stopsOne"))
	case live > 1:
		notes = append(notes, listPeek("stops", "count", itoa(live)))
	}
	if len(lost) > 0 {
		notes = append(notes, listPeek("lost")+"\n"+listNames(lost))
	}
	if len(unsure) > 0 {
		notes = append(notes, listPeek("bgUnknown")+"\n"+listNames(unsure))
	}
	return notes
}

func listShowBot(app *state.App, m *Model, task Task) {
	title := task.Name()
	if !m.claim("botlist-archive-" + task.ID) {
		return
	}
	m.setBusy(task.ID, true)
	kit.Go(app, 30*time.Second, "task.archive", map[string]any{"taskId": task.ID, "archived": false}, func(_ listArchiveReply, err error) {
		m.release("botlist-archive-" + task.ID)
		m.setBusy(task.ID, false)
		if err != nil {
			listArchiveError(m, "archiveRestoreFailed", err)
			return
		}
		kit.Toast(m.ctx, "success", listPeek("archiveRestored", "title", title))
		go m.refresh()
	})
}

func listArchiveError(m *Model, key string, err error) {
	text := kit.ErrorText(err)
	if kit.ErrorCode(err) != "MACHINE_NO_ANSWER" {
		text = listPeek(key, "error", text)
	}
	kit.Toast(m.ctx, "error", text)
}

func listArchive(app *state.App, m *Model, task Task, promote, force bool) {
	title := task.Name()
	if !m.claim("botlist-archive-" + task.ID) {
		return
	}
	args := map[string]any{"taskId": task.ID, "archived": true}
	if force {
		args["force"] = true
	}
	if promote {
		args["promote"] = true
	}
	kit.Go(app, 60*time.Second, "task.archive", args, func(reply listArchiveReply, err error) {
		m.release("botlist-archive-" + task.ID)
		if err != nil {
			if kit.ErrorCode(err) == "TASK_BUSY" && !force {
				listAskBusy(app, m, task, promote, nil)
				return
			}
			listArchiveError(m, "archiveFailed", err)
			return
		}
		go m.refresh()
		text := listPeek("archiveHidden", "title", title)
		if promote && len(reply.Promoted) == 0 {
			kit.Toast(m.ctx, "", text)
			return
		}
		kit.ToastAction(m.ctx, "", text, listPeek("archiveUndo"), func() {
			undo := map[string]any{"taskId": task.ID, "archived": false}
			if reply.Changed != nil {
				undo["only"] = reply.Changed
			}
			if reply.Promoted != nil {
				undo["adopt"] = reply.Promoted
			}
			kit.Go(app, 60*time.Second, "task.archive", undo, func(_ listArchiveReply, err error) {
				if err != nil {
					listArchiveError(m, "archiveRestoreFailed", err)
				}
				go m.refresh()
			})
		})
	})
}

func listAskBusy(app *state.App, m *Model, task Task, promote bool, notes []string) {
	body := append([]string{listPeek("archiveBusyBody", "title", task.Name())}, notes...)
	listShowAsk(m, &listAsk{title: listPeek("archiveBusyTitle"), body: strings.Join(body, "\n\n"), buttons: []listAskButton{
		{label: listPeek("archiveBusyConfirm"), tone: kit.Primary, run: func() { listArchive(app, m, task, promote, true) }},
	}})
}

type listSandbox struct {
	Alias        string `json:"alias"`
	Sandbox      bool   `json:"sandbox"`
	SandboxOwner string `json:"sandboxOwner"`
}

func listHideBot(app *state.App, m *Model, task Task) {
	listBind(app, m)
	kit.Go(app, 15*time.Second, "machines.list", map[string]any{}, func(reply struct {
		Machines []listSandbox `json:"machines"`
	}, _ error) {
		i := slices.IndexFunc(reply.Machines, func(box listSandbox) bool { return box.Sandbox && box.SandboxOwner == task.ID })
		if i < 0 {
			listCheckHide(app, m, task)
			return
		}
		listShowAsk(m, &listAsk{title: listPeek("sandboxTitle", "title", task.Name()), body: listPeek("sandboxBody", "machine", reply.Machines[i].Alias), buttons: []listAskButton{
			{label: listPeek("sandboxConfirm"), tone: kit.Primary, run: func() { listArchive(app, m, task, false, false) }},
		}})
	})
}

func listCheckHide(app *state.App, m *Model, task Task) {
	p := m.Payload.Peek()
	rows := slices.Concat(p.Tasks, p.Archived)
	reach := listSubtree(rows, task.ID)
	var going []Task
	var ids []string
	for _, t := range rows {
		if reach[t.ID] {
			going = append(going, t)
			ids = append(ids, t.ID)
		}
	}
	if !slices.ContainsFunc(going, listAlive) {
		listPlanHide(app, m, task, rows, going, nil)
		return
	}
	kit.Go(app, 30*time.Second, "task.archivePreflight", map[string]any{"taskIds": ids}, func(reply struct {
		Tasks []listPreflight `json:"tasks"`
	}, _ error) {
		checked := reply.Tasks
		for _, t := range going {
			read := slices.ContainsFunc(reply.Tasks, func(row listPreflight) bool { return row.TaskID == t.ID })
			if !read && listAlive(t) {
				checked = append(checked, listPreflight{TaskID: t.ID, Live: 1, Blocked: "unknown"})
			}
		}
		listPlanHide(app, m, task, rows, going, checked)
	})
}

func listPlanHide(app *state.App, m *Model, task Task, rows, going []Task, checked []listPreflight) {
	title := task.Name()
	notes := listStopNotes(going, checked)
	var own listPreflight
	var busy []string
	for _, row := range checked {
		if row.TaskID == task.ID {
			own = row
		}
		i := slices.IndexFunc(going, func(t Task) bool { return t.ID == row.TaskID })
		if row.Blocked != "" && i >= 0 {
			busy = append(busy, going[i].Name()+" · "+listPeek("why_"+row.Blocked))
		}
	}
	var children []Task
	for _, t := range rows {
		if t.ParentTaskID == task.ID && !isConversation(t) {
			children = append(children, t)
		}
	}
	if len(children) == 0 {
		unknown := own.Blocked == "unknown"
		switch {
		case own.Blocked != "" && !unknown:
			listAskBusy(app, m, task, false, append([]string{title + " · " + listPeek("why_"+own.Blocked)}, notes...))
		case !own.Lost && !unknown:
			listArchive(app, m, task, false, false)
		default:
			head := title
			if unknown {
				head += " · " + listPeek("why_unknown")
			}
			tone := kit.Primary
			if own.Lost || unknown {
				tone = kit.Danger
			}
			listShowAsk(m, &listAsk{title: listPeek("askOne"), body: strings.Join(append([]string{head}, notes...), "\n\n"), buttons: []listAskButton{
				{label: listPeek("archiveVerb"), tone: tone, run: func() { listArchive(app, m, task, false, false) }},
			}})
		}
		return
	}
	all := listPeek("archiveAll", "count", itoa(len(going)))
	var mine []Task
	for _, t := range going {
		if t.ID == task.ID || t.ParentTaskID == task.ID && isConversation(t) {
			mine = append(mine, t)
		}
	}
	body := append([]string{listPeek("childrenBody")}, listStopNotes(mine, checked)...)
	if len(notes) > 0 {
		body = append(body, all+"\n"+strings.Join(notes, "\n"))
	}
	if len(busy) > 0 {
		body = append(body, listPeek("stillBusy")+"\n"+listNames(busy))
	}
	listShowAsk(m, &listAsk{title: listPeek("childrenTitle", "title", title, "count", itoa(len(children))), body: strings.Join(body, "\n\n"), buttons: []listAskButton{
		{label: listPeek("childrenPromote"), tone: kit.Primary, run: func() { listArchive(app, m, task, true, false) }},
		{label: all, tone: kit.DangerQuiet, run: func() { listArchive(app, m, task, false, false) }},
	}})
}
