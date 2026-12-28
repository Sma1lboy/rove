package main

/*
#include "accessibility.h"
*/
import "C"

import (
	"encoding/json"
	"log"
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
	Parent      int               `json:"p"`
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
}

type accessSpoken struct {
	Text string `json:"text"`
	Now  bool   `json:"now"`
}

type accessPage struct {
	Focus uint64       `json:"focus"`
	Nodes []accessNode `json:"nodes"`
}

var (
	accessOwned bool
	accessOn    bool
	accessAsked time.Time
	accessNow   accessPage
	accessSay   []accessSpoken
)

func ownAccess() {
	if accessOwned {
		return
	}
	accessOwned = true
	ctx.OwnAccess(accessTree, accessAct)
	ui.OnAccessAsked(func() {
		accessAsked = time.Now()
		if !accessOn {
			accessOn = true
			send(map[string]any{"t": "access", "on": true})
		}
	})
}

func accessTold(arg string) {
	d := json.NewDecoder(strings.NewReader(arg))
	var say []accessSpoken
	var page accessPage
	if err := d.Decode(&say); err != nil {
		log.Print("accessibility: ", err)
		return
	}
	if err := d.Decode(&page); err != nil {
		log.Print("accessibility: ", err)
		return
	}
	onWindow(func() {
		if time.Since(accessAsked) > unaskedFor && !bool(C.screenReaderRuns()) {
			accessOn = false
			send(map[string]any{"t": "access", "on": false})
			return
		}
		accessNow = page
		accessSay = append(accessSay, say...)
		ctx.AccessChanged()
	})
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

func accessTree(t *ui.AccessTree) {
	t.Focus = accessNow.Focus
	for _, s := range accessSay {
		if s.Now {
			t.Alerts = append(t.Alerts, s.Text)
		} else {
			t.Announcements = append(t.Announcements, s.Text)
		}
	}
	accessSay = nil
	rects := make([]ui.Rect, len(accessNow.Nodes))
	clips := map[int]ui.Rect{}
	for i := len(accessNow.Nodes) - 1; i >= 0; i-- {
		n := &accessNow.Nodes[i]
		if len(n.Boxes) > 0 {
			rects[i] = accessBounds(n.Boxes)
		}
		if n.Parent >= 0 && len(accessNow.Nodes[n.Parent].Boxes) == 0 {
			rects[n.Parent] = around(rects[n.Parent], rects[i])
		}
	}
	for i := range accessNow.Nodes {
		n := &accessNow.Nodes[i]
		shown, hidden := accessShown(n, rects[i], clips)
		an := n.told(shown)
		if hidden {
			an.States |= ui.AccessOffscreen
		}
		t.Nodes = append(t.Nodes, an)
	}
}

func (n *accessNode) told(r ui.Rect) ui.AccessNode {
	an := ui.AccessNode{
		ID: n.ID, Parent: n.Parent, Role: accessRoles[n.Role], Label: n.Name, Value: n.Value, Description: n.About,
		Placeholder: n.Placeholder, SelStart: n.Selection[0], SelEnd: n.Selection[1], Controls: n.Controls,
		Level: n.At["level"], PosInSet: n.At["posinset"], SetSize: n.At["setsize"],
		RowCount: n.At["rowcount"], ColCount: n.At["colcount"], RowIndex: n.At["rowindex"], ColIndex: n.At["colindex"],
		RowSpan: n.At["rowspan"], ColSpan: n.At["colspan"],
		RoleDescription: n.Words["role"], KeyShortcuts: n.Words["keys"], AutoComplete: accessCompletes[n.Words["complete"]],
	}
	an.Bounds.X, an.Bounds.Y, an.Bounds.W, an.Bounds.H = float64(r.X), float64(r.Y), float64(r.W), float64(r.H)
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

func accessShown(n *accessNode, r ui.Rect, clips map[int]ui.Rect) (shown ui.Rect, hidden bool) {
	box := accessBox(n)
	if box == nil {
		return r, false
	}
	up := box.up
	if n.Host != 0 {
		up = n.Host
	}
	v := r.Intersect(accessClip(up, clips))
	if v.Empty() && !r.Empty() {
		return r, true
	}
	return v, false
}

func accessClip(id int, clips map[int]ui.Rect) ui.Rect {
	n := nodes[id]
	if n == nil {
		z := ctx.Size().Peek()
		return ui.Rect{W: float32(z.Width), H: float32(z.Height)}
	}
	if c, ok := clips[id]; ok {
		return c
	}
	c := accessClip(n.up, clips)
	if n.raw["ov"] != nil && n.on && n.el.Valid() {
		c = c.Intersect(n.el.Bounds())
	}
	clips[id] = c
	return c
}

var accessDoes = map[ui.AccessActionKind]string{
	ui.AccessPress: "press", ui.AccessFocus: "focus", ui.AccessIncrement: "more", ui.AccessDecrement: "less",
	ui.AccessSetValue: "set", ui.AccessInsertText: "insert", ui.AccessSelectText: "select",
	ui.AccessScrollIntoView: "scroll", ui.AccessExpand: "expand", ui.AccessCollapse: "collapse",
}

func accessAct(r ui.AccessRequest) {
	if do := accessDoes[r.Action]; do != "" {
		sendWait(map[string]any{"t": "access-act", "id": r.ID, "do": do, "v": r.Text, "from": r.From, "to": r.To})
	}
}
