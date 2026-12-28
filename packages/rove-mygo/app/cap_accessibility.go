package main

/*
#include "accessibility.h"
*/
import "C"

import (
	"encoding/json"
	"log"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"
)

var unaskedFor = 60 * time.Second

var accessibility = capability{
	name:  "accessibility",
	host:  map[string]func(string){"access": accessTold},
	frame: ownAccess,
}

type accessNode struct {
	ID          uint64            `json:"i"`
	Role        string            `json:"r"`
	Name        string            `json:"n"`
	Value       string            `json:"v"`
	About       string            `json:"d"`
	States      string            `json:"s"`
	Actions     string            `json:"a"`
	Boxes       []any             `json:"b"`
	Host        int               `json:"u"`
	Placeholder string            `json:"ph"`
	Selection   [2]int            `json:"sel"`
	Range       *[3]float64       `json:"range"`
	At          map[string]int    `json:"at"`
	Words       map[string]string `json:"x"`
	Controls    []uint64          `json:"c"`
	Kids        []uint64          `json:"k"`
	up          uint64
}

type accessSpoken struct {
	Text string `json:"text"`
	Now  bool   `json:"now"`
}

type accessPart struct {
	Nodes  []*accessNode  `json:"nodes"`
	Done   bool           `json:"done"`
	Focus  uint64         `json:"focus"`
	Top    []uint64       `json:"top"`
	Spoken []accessSpoken `json:"spoken"`
}

type accessPage struct {
	nodes   map[uint64]*accessNode
	waiting []*accessNode
	top     []uint64
	focus   uint64
}

var (
	accessTell  func(ui.AccessNews)
	accessOwned bool
	accessOn    bool
	accessAsked time.Time
	accessCount int
	accessNow   accessPage
)

func ownAccess() {
	if !accessOwned {
		accessOwned = true
		accessTell = ctx.OwnAccess(&accessNow)
	}
}

func (p *accessPage) Asked() {
	accessAsked = time.Now()
	accessCount++
	if !accessOn {
		accessOn = true
		p.nodes = map[uint64]*accessNode{}
		send(map[string]any{"t": "access", "on": true})
		time.AfterFunc(unaskedFor, accessWatch)
	}
}

func accessWatch() {
	onWindow(func() {
		if !accessOn {
			return
		}
		if left := unaskedFor - time.Since(accessAsked); left > 0 || bool(C.screenReaderRuns()) {
			time.AfterFunc(max(left, time.Second), accessWatch)
			return
		}
		accessOn = false
		send(map[string]any{"t": "access", "on": false})
		var gone []uint64
		for id := range accessNow.nodes {
			gone = append(gone, id)
		}
		accessNow = accessPage{}
		accessTell(ui.AccessNews{Gone: gone})
	})
}

func accessTold(arg string) {
	began := upMS()
	var part accessPart
	if err := json.Unmarshal([]byte(arg), &part); err != nil {
		log.Print("accessibility: ", err)
		return
	}
	latSince("access decode", began, strconv.Itoa(len(arg)))
	onWindow(func() {
		if !accessOn || accessTell == nil {
			return
		}
		began := upMS()
		accessNow.waiting = append(accessNow.waiting, part.Nodes...)
		if part.Done {
			accessTell(accessNow.take(&part))
		}
		latSince("access tell", began, strconv.Itoa(len(part.Nodes)))
	})
}

func (p *accessPage) take(part *accessPart) ui.AccessNews {
	var news ui.AccessNews
	var loose []uint64
	for _, n := range p.waiting {
		if old := p.nodes[n.ID]; old != nil {
			n.up = old.up
			loose = append(loose, old.Kids...)
		}
		p.nodes[n.ID] = n
		news.Changed = append(news.Changed, n.ID)
	}
	for _, n := range p.waiting {
		for _, kid := range n.Kids {
			if k := p.nodes[kid]; k != nil {
				k.up = n.ID
			}
		}
	}
	p.waiting = nil
	loose = append(loose, p.top...)
	p.top, p.focus = part.Top, part.Focus
	for _, id := range p.top {
		if n := p.nodes[id]; n != nil {
			n.up = 0
		}
	}
	for _, id := range loose {
		n := p.nodes[id]
		if n == nil || slices.Contains(p.Children(n.up), id) {
			continue
		}
		p.remove(n, &news.Gone)
	}
	for _, s := range part.Spoken {
		if s.Now {
			news.Alerts = append(news.Alerts, s.Text)
		} else {
			news.Announcements = append(news.Announcements, s.Text)
		}
	}
	return news
}

func (p *accessPage) remove(n *accessNode, gone *[]uint64) {
	delete(p.nodes, n.ID)
	*gone = append(*gone, n.ID)
	for _, id := range n.Kids {
		if k := p.nodes[id]; k != nil && k.up == n.ID {
			p.remove(k, gone)
		}
	}
}

func (p *accessPage) Top() []uint64 { return p.top }

func (p *accessPage) Focus() uint64 { return p.focus }

func (p *accessPage) Children(id uint64) []uint64 {
	if id == 0 {
		return p.top
	}
	if n := p.nodes[id]; n != nil {
		return n.Kids
	}
	return nil
}

func (p *accessPage) Parent(id uint64) uint64 {
	if n := p.nodes[id]; n != nil {
		return n.up
	}
	return 0
}

func (p *accessPage) Node(id uint64) (ui.AccessNode, bool) {
	n := p.nodes[id]
	if n == nil {
		return ui.AccessNode{}, false
	}
	return n.told(), true
}

func (p *accessPage) Bounds(id uint64) (r ui.AccessRect) {
	if n := p.nodes[id]; n != nil {
		s, _ := p.shown(n)
		r.X, r.Y, r.W, r.H = float64(s.X), float64(s.Y), float64(s.W), float64(s.H)
	}
	return r
}

func (p *accessPage) At(x, y float64) uint64 {
	at := ui.Point{X: float32(x), Y: float32(y)}
	var find func(ids []uint64) uint64
	find = func(ids []uint64) uint64 {
		for i := len(ids) - 1; i >= 0; i-- {
			n := p.nodes[ids[i]]
			if n == nil {
				continue
			}
			r, hidden := p.shown(n)
			if hidden {
				continue
			}
			if inside := find(n.Kids); inside != 0 {
				return inside
			}
			if r.Contains(at) {
				return n.ID
			}
		}
		return 0
	}
	return find(p.top)
}

func (p *accessPage) box(n *accessNode) ui.Rect {
	if len(n.Boxes) > 0 {
		return accessBounds(n.Boxes)
	}
	var all ui.Rect
	for _, id := range n.Kids {
		if k := p.nodes[id]; k != nil {
			all = around(all, p.box(k))
		}
	}
	return all
}

var accessRoles = map[string]ui.AccessRole{
	"group": ui.RoleGroup, "text": ui.RoleText, "button": ui.RoleButton, "popupbutton": ui.RolePopUpButton,
	"togglebutton": ui.RoleToggleButton, "link": ui.RoleLink, "heading": ui.RoleHeading, "image": ui.RoleImage,
	"textbox": ui.RoleTextField, "searchbox": ui.RoleTextField, "spinbutton": ui.RoleStepper, "combobox": ui.RoleComboBox,
	"checkbox": ui.RoleCheckBox, "switch": ui.RoleSwitch, "radio": ui.RoleRadio, "radiogroup": ui.RoleRadioGroup,
	"list": ui.RoleList, "listitem": ui.RoleListItem, "listbox": ui.RoleList, "option": ui.RoleListItem,
	"tree": ui.RoleTree, "treeitem": ui.RoleTreeItem, "table": ui.RoleTable, "grid": ui.RoleGrid, "treegrid": ui.RoleTreeGrid,
	"row": ui.RoleRow, "cell": ui.RoleCell, "gridcell": ui.RoleCell, "columnheader": ui.RoleColumnHeader, "rowheader": ui.RoleRowHeader,
	"tablist": ui.RoleTabList, "tab": ui.RoleTab, "tabpanel": ui.RoleTabPanel, "toolbar": ui.RoleToolbar,
	"menu": ui.RoleMenu, "menubar": ui.RoleMenuBar, "menuitem": ui.RoleMenuItem, "menuitemcheckbox": ui.RoleMenuItemCheckBox, "menuitemradio": ui.RoleMenuItemRadio,
	"separator": ui.RoleSeparator, "slider": ui.RoleSlider, "progressbar": ui.RoleProgress, "meter": ui.RoleMeter,
	"status": ui.RoleStatus, "alert": ui.RoleAlert, "log": ui.RoleLog, "timer": ui.RoleTimer, "tooltip": ui.RoleTooltip,
	"dialog": ui.RoleDialog, "alertdialog": ui.RoleAlertDialog, "disclosure": ui.RoleDisclosure,
	"navigation": ui.RoleNavigation, "main": ui.RoleMain, "region": ui.RoleRegion, "search": ui.RoleSearch, "article": ui.RoleArticle,
	"banner": ui.RoleBanner, "contentinfo": ui.RoleContentInfo, "complementary": ui.RoleComplementary, "form": ui.RoleForm,
	"deletion": ui.RoleDeletion, "insertion": ui.RoleInsertion,
}

var accessStates = map[string]ui.AccessStates{
	"focusable": ui.AccessFocusable, "disabled": ui.AccessDisabled, "checked": ui.AccessChecked, "mixed": ui.AccessMixed,
	"selected": ui.AccessSelected, "selectable": ui.AccessSelectable, "multiselectable": ui.AccessMultiselectable,
	"expanded": ui.AccessExpanded, "expandable": ui.AccessExpandable, "busy": ui.AccessBusy, "readonly": ui.AccessReadOnly,
	"multiline": ui.AccessMultiline, "password": ui.AccessPassword, "invalid": ui.AccessInvalid,
	"vertical": ui.AccessVertical, "horizontal": ui.AccessHorizontal,
	"ascending": ui.AccessSortAscending, "descending": ui.AccessSortDescending, "other": ui.AccessSortOther,
}

var accessActions = map[string]ui.AccessActions{
	"press": ui.ActionPress, "focus": ui.ActionFocus, "set": ui.ActionSetValue, "scroll": ui.ActionScrollIntoView,
	"expand": ui.ActionExpand, "step": ui.ActionIncrement | ui.ActionDecrement,
}

var accessCurrents = map[string]ui.AccessCurrent{
	"page": ui.CurrentPage, "step": ui.CurrentStep, "location": ui.CurrentLocation, "date": ui.CurrentDate, "time": ui.CurrentTime,
}

var accessPopups = map[string]ui.Popup{"listbox": ui.PopupListBox, "tree": ui.PopupTree, "grid": ui.PopupGrid, "dialog": ui.PopupDialog}

var accessCompletes = map[string]ui.AutoComplete{"inline": ui.AutoCompleteInline, "list": ui.AutoCompleteList, "both": ui.AutoCompleteBoth}

func (n *accessNode) told() ui.AccessNode {
	an := ui.AccessNode{
		ID: n.ID, Role: accessRoles[n.Role], Label: n.Name, Value: n.Value, Description: n.About,
		Placeholder: n.Placeholder, SelStart: n.Selection[0], SelEnd: n.Selection[1], Controls: n.Controls,
		Level: n.At["level"], PosInSet: n.At["posinset"], SetSize: n.At["setsize"],
		RowCount: n.At["rowcount"], ColCount: n.At["colcount"], RowIndex: n.At["rowindex"], ColIndex: n.At["colindex"],
		RowSpan: n.At["rowspan"], ColSpan: n.At["colspan"],
		RoleDescription: n.Words["role"], KeyShortcuts: n.Words["keys"], AutoComplete: accessCompletes[n.Words["complete"]],
	}
	for _, s := range strings.Fields(n.States) {
		an.States |= accessStates[s]
	}
	for _, a := range strings.Fields(n.Actions) {
		an.Actions |= accessActions[a]
	}
	switch n.Role {
	case "searchbox":
		an.States |= ui.AccessSearch
	case "listbox", "option":
		an.States |= ui.AccessSelectable
	}
	if v := n.Range; v != nil {
		an.Min, an.Max, an.Now = v[0], v[1], v[2]
	} else {
		an.Now = -1
	}
	if c := n.Words["current"]; c != "" {
		an.Current = accessCurrents[c]
		if an.Current == ui.CurrentNone {
			an.Current = ui.CurrentItem
		}
	}
	if p := n.Words["popup"]; p != "" {
		an.HasPopup = accessPopups[p]
		if an.HasPopup == ui.PopupNone {
			an.HasPopup = ui.PopupMenu
		}
	}
	return an
}

func around(a, b ui.Rect) ui.Rect {
	if a.W == 0 && a.H == 0 {
		return b
	}
	if b.W == 0 && b.H == 0 {
		return a
	}
	x, y := min(a.X, b.X), min(a.Y, b.Y)
	return ui.Rect{X: x, Y: y, W: max(a.X+a.W, b.X+b.W) - x, H: max(a.Y+a.H, b.Y+b.H) - y}
}

func accessBounds(boxes []any) ui.Rect {
	var all ui.Rect
	for _, b := range boxes {
		if id, ok := b.(float64); ok {
			if n := nodes[int(id)]; n != nil && n.on && n.el.Valid() {
				all = around(all, n.el.Bounds())
			}
			continue
		}
		id, part, _ := strings.Cut(b.(string), ":")
		r := textRects(whole(id), part)
		for i := 0; i+3 < len(r); i += 4 {
			all = around(all, ui.Rect{X: r[i], Y: r[i+1], W: r[i+2], H: r[i+3]})
		}
	}
	return all
}

func accessBox(n *accessNode) *node {
	if len(n.Boxes) == 0 {
		return nil
	}
	if id, ok := n.Boxes[0].(float64); ok {
		return nodes[int(id)]
	}
	id, _, _ := strings.Cut(n.Boxes[0].(string), ":")
	return nodes[whole(id)]
}

func (p *accessPage) shown(n *accessNode) (shown ui.Rect, hidden bool) {
	r := p.box(n)
	box := accessBox(n)
	if box == nil {
		return r, false
	}
	up := box.up
	if n.Host != 0 {
		up = n.Host
	}
	v := r.Intersect(accessClip(up))
	if v.Empty() && !r.Empty() {
		return r, true
	}
	return v, false
}

func accessClip(id int) ui.Rect {
	n := nodes[id]
	if n == nil {
		z := ctx.Size().Peek()
		return ui.Rect{W: float32(z.Width), H: float32(z.Height)}
	}
	c := accessClip(n.up)
	if n.raw["ov"] != nil && n.on && n.el.Valid() {
		c = c.Intersect(n.el.Bounds())
	}
	return c
}

var accessDoes = map[ui.AccessActionKind]string{
	ui.AccessPress: "press", ui.AccessFocus: "focus", ui.AccessIncrement: "more", ui.AccessDecrement: "less",
	ui.AccessSetValue: "set", ui.AccessInsertText: "insert", ui.AccessSelectText: "select",
	ui.AccessScrollIntoView: "scroll", ui.AccessExpand: "expand", ui.AccessCollapse: "collapse",
}

func (p *accessPage) Act(r ui.AccessRequest) {
	if do := accessDoes[r.Action]; do != "" {
		sendWait(map[string]any{"t": "access-act", "id": r.ID, "do": do, "v": r.Text, "from": r.From, "to": r.To})
	}
}
