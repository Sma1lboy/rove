package docs

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"rove-native/internal/bridge"
	"rove-native/internal/state"
	"rove-native/internal/textdoc"
)

const callTimeout = 20 * time.Second

type DocRow struct {
	Name       string `json:"name"`
	Path       string `json:"path"`
	Size       int64  `json:"size"`
	ModifiedAt string `json:"modifiedAt"`
}

type DocList struct {
	Dir  string   `json:"dir"`
	Docs []DocRow `json:"docs"`
}

type DocAuthor struct {
	Kind   string `json:"kind"`
	TaskID string `json:"taskId"`
	TabID  string `json:"tabId"`
	Title  string `json:"title"`
}

type DocSourceRef struct {
	Path   string `json:"path"`
	Branch string `json:"branch"`
	Commit string `json:"commit"`
}

type DocVersion struct {
	ID      int           `json:"id"`
	At      string        `json:"at"`
	Name    string        `json:"name"`
	Action  string        `json:"action"`
	By      DocAuthor     `json:"by"`
	Rev     *string       `json:"rev"`
	Size    int64         `json:"size"`
	From    *int          `json:"from"`
	Source  *DocSourceRef `json:"source"`
	Unsaved bool          `json:"unsaved"`
}

type DocChanges struct {
	From  *int    `json:"from"`
	To    int     `json:"to"`
	Patch *string `json:"patch"`
}

type DocVersions struct {
	Name     string       `json:"name"`
	Deleted  bool         `json:"deleted"`
	Versions []DocVersion `json:"versions"`
}

type ListedHistory struct {
	Name    string     `json:"name"`
	Deleted bool       `json:"deleted"`
	Was     []string   `json:"was"`
	Latest  DocVersion `json:"latest"`
	Text    *int       `json:"text"`
}

type DocExportPreview struct {
	Path  string  `json:"path"`
	Rev   string  `json:"rev"`
	Base  *string `json:"base"`
	Patch *string `json:"patch"`
}

type DocSharedPage struct {
	URL         string `json:"url"`
	Round       int    `json:"round"`
	PublishedAt string `json:"publishedAt"`
}

type DocSharePreview struct {
	Rev     string         `json:"rev"`
	Title   string         `json:"title"`
	HTML    string         `json:"html"`
	Missing []string       `json:"missing"`
	Server  *string        `json:"server"`
	Page    *DocSharedPage `json:"page"`
}

type DocFollower struct {
	Why    string `json:"why"`
	On     bool   `json:"on"`
	Behind bool   `json:"behind"`
}

type DocSession struct {
	TaskID string       `json:"taskId"`
	TabID  string       `json:"tabId"`
	Title  string       `json:"title"`
	Tab    *string      `json:"tab"`
	Follow *DocFollower `json:"follow"`
}

type RestoredText struct {
	Name     string          `json:"name"`
	Replaced *int            `json:"replaced"`
	Trash    string          `json:"trash"`
	Rev      string          `json:"rev"`
	Locked   bool            `json:"locked"`
	Conflict json.RawMessage `json:"conflict"`
	Kept     string          `json:"kept"`
}

type ToldReply struct {
	Delivered bool   `json:"delivered"`
	Queued    bool   `json:"queued"`
	Nothing   bool   `json:"nothing"`
	Reason    string `json:"reason"`
}

func call(app *state.App, op string, args any, out any) error {
	ctx, cancel := context.WithTimeout(context.Background(), callTimeout)
	defer cancel()
	return app.Client.Request(ctx, op, args, out)
}

func docErrorText(err error) string {
	if err == nil {
		return ""
	}
	var api *bridge.APIError
	if errors.As(err, &api) {
		switch api.Code {
		case "DOC_EXISTS":
			return trPeek("docs.exists")
		case "DOC_BAD_NAME":
			return trPeek("docs.badName")
		case "DOC_NOT_FOUND":
			return trPeek("docs.gone")
		case "DOC_VERSION_GONE":
			return trPeek("docs.versionGone")
		case "DOC_CHANGED":
			return trPeek("docs.changedSince")
		case "DOC_FILE_MISSING":
			return trPeek("docs.fileMissing")
		case "DOC_FILE_NOT_TEXT":
			return trPeek("docs.fileNotText")
		}
		if api.Message != "" {
			return strings.TrimPrefix(api.Message, api.Code+": ")
		}
		return api.Code
	}
	return err.Error()
}

type docSource struct {
	app    *state.App
	taskID string
	name   string
}

func (s docSource) Key() string  { return "doc:" + s.taskID + "\x00" + s.name }
func (s docSource) Name() string { return s.name }

type docReadReply struct {
	Doc json.RawMessage `json:"doc"`
}

type docWriteReply struct {
	Path     string          `json:"path"`
	Rev      string          `json:"rev"`
	Locked   bool            `json:"locked"`
	Conflict json.RawMessage `json:"conflict"`
	Kept     string          `json:"kept"`
}

func (s docSource) Read(known string) (*textdoc.Disk, bool, error) {
	args := map[string]any{"taskId": s.taskID, "name": s.name}
	if known != "" {
		args["known"] = known
	}
	var reply docReadReply
	if err := call(s.app, "doc.read", args, &reply); err != nil {
		return nil, false, errors.New(docErrorText(err))
	}
	raw := strings.TrimSpace(string(reply.Doc))
	if raw == "" || raw == "null" {
		return nil, false, nil
	}
	var probe struct {
		Unchanged bool `json:"unchanged"`
	}
	if json.Unmarshal(reply.Doc, &probe) == nil && probe.Unchanged {
		return nil, true, nil
	}
	var disk textdoc.Disk
	if err := json.Unmarshal(reply.Doc, &disk); err != nil {
		return nil, false, err
	}
	return &disk, false, nil
}

func (s docSource) Write(text, base string) (textdoc.WriteReply, error) {
	args := map[string]any{"taskId": s.taskID, "name": s.name, "text": text}
	if base != "" {
		args["base"] = base
	}
	var reply docWriteReply
	if err := call(s.app, "doc.write", args, &reply); err != nil {
		return textdoc.WriteReply{}, errors.New(docErrorText(err))
	}
	out := textdoc.WriteReply{Rev: reply.Rev, Locked: reply.Locked, Kept: reply.Kept}
	if reply.Rev != "" {
		return out, nil
	}
	out.HasConflict = true
	raw := strings.TrimSpace(string(reply.Conflict))
	if raw != "" && raw != "null" {
		var disk textdoc.Disk
		if json.Unmarshal(reply.Conflict, &disk) == nil {
			out.Conflict = &disk
		}
	}
	return out, nil
}

func fetchList(app *state.App, taskID string) (DocList, error) {
	var out DocList
	err := call(app, "doc.list", map[string]any{"taskId": taskID}, &out)
	return out, err
}

func fetchHistoryAll(app *state.App, taskID string) ([]ListedHistory, error) {
	var out struct {
		Docs []ListedHistory `json:"docs"`
	}
	err := call(app, "doc.history", map[string]any{"taskId": taskID}, &out)
	return out.Docs, err
}

func fetchHistory(app *state.App, taskID, name string) (DocVersions, error) {
	var out struct {
		Doc DocVersions `json:"doc"`
	}
	err := call(app, "doc.history", map[string]any{"taskId": taskID, "name": name}, &out)
	return out.Doc, err
}

func fetchChanges(app *state.App, taskID, name string, from *int, to int) (DocChanges, error) {
	args := map[string]any{"taskId": taskID, "name": name, "to": to}
	if from == nil {
		args["from"] = nil
	} else {
		args["from"] = *from
	}
	var out DocChanges
	err := call(app, "doc.changes", args, &out)
	return out, err
}

func fetchFollows(app *state.App, taskID, name string) ([]DocSession, error) {
	var out struct {
		Sessions []DocSession `json:"sessions"`
	}
	err := call(app, "doc.follows", map[string]any{"taskId": taskID, "name": name}, &out)
	return out.Sessions, err
}

func followDoc(app *state.App, taskID, tabID, name string, on bool, why string, act func(error)) error {
	args := map[string]any{"taskId": taskID, "tabId": tabID, "name": name, "on": on}
	if why != "" {
		args["why"] = why
	}
	go func() {
		err := call(app, "doc.follow", args, nil)
		if act != nil {
			app.Post(func() { act(err) })
		}
	}()
	return nil
}

func tellDoc(app *state.App, taskID, tabID, name string, done func(ToldReply, error)) {
	go func() {
		var reply ToldReply
		err := call(app, "doc.tell", map[string]any{"taskId": taskID, "tabId": tabID, "name": name}, &reply)
		app.Post(func() { done(reply, err) })
	}()
}

func fetchSharePreview(app *state.App, taskID, name string) (DocSharePreview, error) {
	var out DocSharePreview
	err := call(app, "doc.sharePreview", map[string]any{"taskId": taskID, "name": name}, &out)
	return out, err
}

func fetchExportPreview(app *state.App, taskID, name, path string) (DocExportPreview, error) {
	args := map[string]any{"taskId": taskID, "name": name}
	if path != "" {
		args["path"] = path
	}
	var out DocExportPreview
	err := call(app, "doc.exportPreview", args, &out)
	return out, err
}

func fetchFilesList(app *state.App, taskID string) ([]string, error) {
	var out struct {
		Files []string `json:"files"`
	}
	err := call(app, "files.list", map[string]any{"taskId": taskID}, &out)
	return out.Files, err
}

func firstEngineTab(app *state.App, taskID string) string {
	for _, tab := range app.Tabs.Peek()[taskID] {
		if tab.Kind == "engine" {
			return tab.ID
		}
	}
	for _, tab := range app.Tabs.Peek()[taskID] {
		if tab.ID != "" {
			return tab.ID
		}
	}
	return "tab-1"
}
