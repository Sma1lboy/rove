package state

// ContinuePage is the page continuechat registers: one shell for carrying a
// conversation on (rove-web's new-session seeds forkOf, runAgain and handoff).
const ContinuePage = "continue"

type ContinueKind uint8

const (
	ContinueFork ContinueKind = iota + 1
	ContinueRunAgain
	ContinueHandoff
	ContinueRetry
)

// Continue is what the page was opened on. TabID is set for a handoff.
type Continue struct {
	Kind   ContinueKind
	TaskID string
	TabID  string
}

// OpenFork, OpenRunAgain and OpenHandoff show the page from any feature. UI thread.
func (a *App) OpenFork(taskID string) { a.openContinue(Continue{Kind: ContinueFork, TaskID: taskID}) }

func (a *App) OpenRunAgain(taskID string) {
	a.openContinue(Continue{Kind: ContinueRunAgain, TaskID: taskID})
}

func (a *App) OpenHandoff(taskID, tabID string) {
	a.openContinue(Continue{Kind: ContinueHandoff, TaskID: taskID, TabID: tabID})
}

// OpenRetry edits a session's brief and starts it again. UI thread.
func (a *App) OpenRetry(taskID string) {
	a.openContinue(Continue{Kind: ContinueRetry, TaskID: taskID})
}

func (a *App) openContinue(c Continue) {
	a.Continue.Set(c)
	a.Page.Set(ContinuePage)
}
