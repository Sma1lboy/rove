package files

import (
	"time"

	"github.com/egoist/mygo/ui"
)

const (
	wantNothing = iota
	wantSearch
	wantQuickOpen
)

type findState struct {
	want      int
	dir       string
	typed     string
	token     string
	again     bool
	quiet     bool
	stale     bool
	enter     bool
	cursor    int
	at        time.Time
	took      time.Duration
	list      *ui.ListElement[contentRow, string]
	focusTree func()
	quick     *quickState
	ports     []pagePort
	portsAt   time.Time
	portsBusy bool
}
