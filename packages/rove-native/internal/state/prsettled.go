package state

import "slices"

// PRSettled reports that the merged pull request already holds everything in the
// checkout.
func PRSettled(task *Task, all []Task) bool {
	pr, c := task.PR, task.Changes
	if task.ExtraRepoCount > 0 || pr == nil || pr.Lifecycle != "merged" || pr.HeadSHA == "" || c == nil || c.Added+c.Deleted > 0 || c.Head != pr.HeadSHA {
		return false
	}
	machine := func(t *Task) string {
		if t.Machine == nil {
			return ""
		}
		return t.Machine.ID
	}
	return !slices.ContainsFunc(all, func(row Task) bool {
		return machine(&row) == machine(task) && row.Kind == "task" && row.Repo == task.Repo && row.Branch == pr.BaseRef
	})
}
