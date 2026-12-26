package bots

import (
	"context"
	"fmt"
	"strings"
	"time"

	"rove-native/internal/avatar"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
)

func (m *Model) SelectBot(id string) {
	if m.Selected.Peek() == id {
		return
	}
	m.Selected.Set(id)
	m.RenameOpen.Set(false)
	m.RenameErr.Set("")
	m.LookOpen.Set(false)
	m.FilesOpen.Set(false)
	m.FileEdit.Set("")
	m.FileErr.Set("")
	m.SessionsOpen.Set(false)
	m.DeleteOpen.Set(false)
	m.NewConvOpen.Set(false)
	m.NewConvErr.Set("")
	m.GroupErr.Set("")
	if id != "" {
		m.LoadFiles(id)
	}
}

func (m *Model) OpenNewForm() {
	p := m.Payload.Peek()
	var worn []avatar.Look
	for _, t := range p.Tasks {
		if isBot(t) && !t.Archived {
			worn = append(worn, m.Look(t.ID))
		}
	}
	m.NewName.Set("")
	m.NewPurpose.Set("")
	m.NewLook.Set(avatar.FreeLook(worn))
	eng := m.Engines.Peek()
	if eng.DefaultEngine != "" {
		m.NewEngine.Set(eng.DefaultEngine)
	} else if len(eng.Engines) > 0 {
		m.NewEngine.Set(eng.Engines[0])
	} else {
		m.NewEngine.Set("")
	}
	m.NewCheckins.Set(true)
	m.NewAsks.Set(false)
	m.NewErr.Set("")
	m.NewLookOpen.Set(false)
	m.NewForm.Set(true)
	go m.ensureEngines()
}

func (m *Model) CloseNewForm() {
	m.NewForm.Set(false)
	m.NewErr.Set("")
}

func (m *Model) nameTaken(name string) bool {
	low := strings.ToLower(strings.TrimSpace(name))
	p := m.Payload.Peek()
	for _, t := range p.Tasks {
		if isBot(t) && strings.ToLower(t.Name()) == low {
			return true
		}
	}
	for _, t := range p.Archived {
		if isBot(t) && strings.ToLower(t.Name()) == low {
			return true
		}
	}
	return false
}

func (m *Model) CreateBotSync(ctx context.Context) (string, error) {
	name := strings.TrimSpace(m.NewName.Peek())
	if name == "" {
		return "", fmt.Errorf("%s", i18n.Peek("bots.nameRequired"))
	}
	if m.nameTaken(name) {
		return "", fmt.Errorf(i18n.Peek("bots.nameTaken"), name)
	}
	purpose := strings.TrimSpace(m.NewPurpose.Peek())
	engine := m.NewEngine.Peek()
	args := map[string]any{
		"name": name,
		"look": m.NewLook.Peek(),
	}
	if engine != "" {
		args["engine"] = engine
	}
	if purpose != "" {
		args["prompt"] = purpose
	}
	wake := i18n.Peek("bots.wake")
	if purpose != "" {
		wake = i18n.Peek("bots.wakeBriefed")
	}
	args["hello"] = "[wake] " + wake
	if !m.NewCheckins.Peek() {
		args["checkins"] = false
	}
	op := "bots.create"
	if m.NewAsks.Peek() {
		op = "bots.createAsking"
	}
	var reply struct {
		TaskID   string `json:"taskId"`
		Checkins *bool  `json:"checkins"`
		Mode     string `json:"mode"`
	}
	if err := m.do(ctx, op, args, &reply); err != nil {
		return "", err
	}
	return reply.TaskID, nil
}

func (m *Model) CreateBot() {
	key := "create-bot"
	if !m.claim(key) {
		return
	}
	m.setBusy(key, true)
	m.NewErr.Set("")
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
		defer cancel()
		id, err := m.CreateBotSync(ctx)
		m.post(func() {
			m.release(key)
			m.setBusy(key, false)
			if err != nil {
				m.NewErr.Set(kit.ErrorText(err))
				return
			}
			m.NewForm.Set(false)
			if id != "" {
				m.app.Select(id)
			}
		})
	}()
}

func (m *Model) StartRename(bot Task) {
	m.RenameText.Set(bot.Name())
	m.RenameErr.Set("")
	m.RenameOpen.Set(true)
}

func (m *Model) RenameSync(ctx context.Context, taskID, title string) error {
	title = strings.TrimSpace(title)
	if title == "" {
		return fmt.Errorf("%s", i18n.Peek("bots.nameRequired"))
	}
	return m.do(ctx, "task.rename", map[string]any{"taskId": taskID, "title": title}, nil)
}

func (m *Model) RenameBot(taskID string) {
	key := "rename:" + taskID
	if !m.claim(key) {
		return
	}
	title := m.RenameText.Peek()
	m.setBusy(key, true)
	m.RenameErr.Set("")
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		err := m.RenameSync(ctx, taskID, title)
		m.post(func() {
			m.release(key)
			m.setBusy(key, false)
			if err != nil {
				m.RenameErr.Set(kit.ErrorText(err))
				return
			}
			m.RenameOpen.Set(false)
		})
	}()
}

func (m *Model) SetLook(taskID string, look avatar.Look) {
	key := "look:" + taskID
	if !m.claim(key) {
		return
	}
	var prev avatar.Look
	var had bool
	m.mu.Lock()
	prev, had = m.looks[taskID]
	m.looks[taskID] = look
	m.mu.Unlock()
	m.LookRev.Update(func(v int) int { return v + 1 })
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		err := m.do(ctx, "bots.lookSet", map[string]any{"taskId": taskID, "look": look}, nil)
		m.post(func() {
			m.release(key)
			if err != nil {
				m.mu.Lock()
				if had {
					m.looks[taskID] = prev
				} else {
					delete(m.looks, taskID)
				}
				m.mu.Unlock()
				m.LookRev.Update(func(v int) int { return v + 1 })
				kit.Toast(m.ctx, "error", kit.ErrorText(err))
			}
		})
	}()
}

func (m *Model) SetEngine(taskID, engine string) {
	if engine == "" {
		return
	}
	key := "engine:" + taskID
	if !m.claim(key) {
		return
	}
	m.setBusy(key, true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
		defer cancel()
		err := m.do(ctx, "bots.setEngine", map[string]any{"taskId": taskID, "tabId": "tab-1", "engine": engine}, nil)
		m.post(func() {
			m.release(key)
			m.setBusy(key, false)
			if err != nil {
				kit.Toast(m.ctx, "error", kit.ErrorText(err))
				return
			}
			kit.Toast(m.ctx, "success", i18n.Peek("bots.engineDone"))
		})
	}()
}

func (m *Model) UnarchiveBot(taskID string) {
	key := "unarchive:" + taskID
	if !m.claim(key) {
		return
	}
	m.setBusy(key, true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		err := m.do(ctx, "task.archive", map[string]any{"taskId": taskID, "archived": false}, nil)
		m.post(func() {
			m.release(key)
			m.setBusy(key, false)
			if err != nil {
				kit.Toast(m.ctx, "error", kit.ErrorText(err))
			}
		})
	}()
}

func (m *Model) DeleteBot(taskID string) {
	key := "delete-bot:" + taskID
	if !m.claim(key) {
		return
	}
	m.setBusy(key, true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		err := m.do(ctx, "bots.delete", map[string]any{"taskId": taskID}, nil)
		m.post(func() {
			m.release(key)
			m.setBusy(key, false)
			if err != nil {
				kit.Toast(m.ctx, "error", kit.ErrorText(err))
				return
			}
			m.DeleteOpen.Set(false)
			if m.Selected.Peek() == taskID {
				m.SelectBot("")
			}
		})
	}()
}

func fileKey(taskID, name string) string { return taskID + "/" + name }

func (m *Model) LoadFiles(taskID string) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply struct {
			Files map[string]string `json:"files"`
		}
		err := m.do(ctx, "bots.files", map[string]any{"taskId": taskID}, &reply)
		m.post(func() {
			if err != nil || m.Selected.Peek() != taskID {
				return
			}
			for name, text := range reply.Files {
				key := fileKey(taskID, name)
				if _, editing := m.fileBase[key]; !editing || m.FileEdit.Peek() != name {
					m.files[key] = text
					m.fileBase[key] = text
				}
			}
			m.EditRev.Update(func(v int) int { return v + 1 })
		})
	}()
}

func (m *Model) FileText(taskID, name string) string {
	return m.files[fileKey(taskID, name)]
}

func (m *Model) FileBase(taskID, name string) string {
	return m.fileBase[fileKey(taskID, name)]
}

func (m *Model) FileConflict(taskID, name string) (string, bool) {
	c, ok := m.fileConflict[fileKey(taskID, name)]
	return c, ok
}

func (m *Model) StartFileEdit(taskID, name string) {
	key := fileKey(taskID, name)
	base := m.fileBase[key]
	m.draft("file/" + key).Set(base)
	m.FileErr.Set("")
	m.FileEdit.Set(name)
}

func (m *Model) CloseFileEdit() {
	m.FileEdit.Set("")
	m.FileErr.Set("")
	if bot := m.Selected.Peek(); bot != "" {
		for name := range m.fileConflict {
			if strings.HasPrefix(name, bot+"/") {
				delete(m.fileConflict, name)
			}
		}
	}
}

func (m *Model) fileExpected(taskID, name string) string {
	key := fileKey(taskID, name)
	if c, ok := m.fileConflict[key]; ok {
		return c
	}
	return m.fileBase[key]
}

func (m *Model) SaveFileSync(ctx context.Context, taskID, name, text string) (*string, error) {
	return m.saveFileSync(ctx, taskID, name, text, m.fileExpected(taskID, name))
}

func (m *Model) saveFileSync(ctx context.Context, taskID, name, text, expected string) (*string, error) {
	var reply struct {
		Conflict *string `json:"conflict"`
	}
	if err := m.do(ctx, "bots.fileSave", map[string]any{
		"taskId":   taskID,
		"file":     name,
		"text":     text,
		"expected": expected,
	}, &reply); err != nil {
		return nil, err
	}
	return reply.Conflict, nil
}

func (m *Model) SaveFile(taskID, name string) {
	key := "file:" + fileKey(taskID, name)
	if !m.claim(key) {
		return
	}
	draftKey := "file/" + fileKey(taskID, name)
	text := m.draft(draftKey).Peek()
	expected := m.fileExpected(taskID, name)
	m.setBusy(key, true)
	m.FileErr.Set("")
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		conflict, err := m.saveFileSync(ctx, taskID, name, text, expected)
		m.post(func() {
			m.release(key)
			m.setBusy(key, false)
			if err != nil {
				m.FileErr.Set(kit.ErrorText(err))
				return
			}
			fk := fileKey(taskID, name)
			if conflict != nil {
				m.fileConflict[fk] = *conflict
				m.EditRev.Update(func(v int) int { return v + 1 })
				return
			}
			delete(m.fileConflict, fk)
			m.files[fk] = text
			m.fileBase[fk] = text
			m.FileEdit.Set("")
			m.EditRev.Update(func(v int) int { return v + 1 })
		})
	}()
}

func (m *Model) MergeFileAdded(taskID, name string) {
	fk := fileKey(taskID, name)
	conflict, ok := m.fileConflict[fk]
	if !ok {
		return
	}
	base := m.fileBase[fk]
	added := ""
	if strings.HasPrefix(conflict, base) {
		added = conflict[len(base):]
	} else {
		added = conflict
	}
	draftKey := "file/" + fk
	sig := m.draft(draftKey)
	cur := sig.Peek()
	join := ""
	if cur != "" && !strings.HasSuffix(cur, "\n") && !strings.HasPrefix(added, "\n") {
		join = "\n"
	}
	sig.Set(cur + join + added)
	m.fileBase[fk] = conflict
	delete(m.fileConflict, fk)
	m.EditRev.Update(func(v int) int { return v + 1 })
}

func (m *Model) ReloadFileLatest(taskID, name string) {
	fk := fileKey(taskID, name)
	if conflict, ok := m.fileConflict[fk]; ok {
		m.fileBase[fk] = conflict
		m.files[fk] = conflict
		delete(m.fileConflict, fk)
		m.EditRev.Update(func(v int) int { return v + 1 })
	}
}

func (m *Model) SessionsOf(taskID string) []PastSession {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.sessions[taskID]
}

func (m *Model) LoadSessions(taskID string) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		var reply struct {
			Sessions []PastSession `json:"sessions"`
		}
		err := m.do(ctx, "bots.sessions", map[string]any{"taskId": taskID}, &reply)
		m.post(func() {
			if err != nil {
				if m.Selected.Peek() == taskID {
					kit.Toast(m.ctx, "error", kit.ErrorText(err))
				}
				return
			}
			m.mu.Lock()
			m.sessions[taskID] = reply.Sessions
			m.mu.Unlock()
			m.EditRev.Update(func(v int) int { return v + 1 })
		})
	}()
}

func (m *Model) ResumeSession(taskID, sessionID string) {
	key := "resume:" + taskID
	if !m.claim(key) {
		return
	}
	m.setBusy(key, true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
		defer cancel()
		err := m.do(ctx, "bots.resumeSession", map[string]any{"taskId": taskID, "tabId": "tab-1", "sessionId": sessionID}, nil)
		m.post(func() {
			m.release(key)
			m.setBusy(key, false)
			if err != nil {
				kit.Toast(m.ctx, "error", kit.ErrorText(err))
				return
			}
			kit.Toast(m.ctx, "success", i18n.Peek("bots.resumed"))
			m.LoadSessions(taskID)
		})
	}()
}

func (m *Model) OpenNewConv(bot Task) {
	m.NewConvText.Set("")
	m.NewConvErr.Set("")
	m.mu.Lock()
	m.newConvID = ""
	m.mu.Unlock()
	engine := ""
	if bot.Engine != nil && bot.Engine.IDValue() != "" {
		engine = bot.Engine.IDValue()
	} else if info := m.Engines.Peek(); info.DefaultEngine != "" {
		engine = info.DefaultEngine
	}
	m.NewConvEngine.Set(engine)
	m.NewConvBring.Set(false)
	m.NewConvOpen.Set(true)
}

func conversationTitle(prompt string) string {
	const maxRunes = 48
	line := ""
	for _, l := range strings.Split(prompt, "\n") {
		if strings.TrimSpace(l) != "" {
			line = strings.TrimSpace(l)
			break
		}
	}
	runes := []rune(line)
	if len(runes) > maxRunes {
		return strings.TrimRight(string(runes[:maxRunes]), " ") + "…"
	}
	return line
}

func (m *Model) CreateChatSync(ctx context.Context, botTaskID string) (string, error) {
	first := strings.TrimSpace(m.NewConvText.Peek())
	if first == "" {
		return "", fmt.Errorf("%s", i18n.Peek("bots.conversationPromptRequired"))
	}
	newID := ""
	m.mu.Lock()
	newID = m.newConvID
	m.mu.Unlock()
	if newID == "" {
		args := map[string]any{"taskId": botTaskID, "title": conversationTitle(first)}
		if engine := m.NewConvEngine.Peek(); engine != "" {
			args["engine"] = engine
		}
		if m.NewConvBring.Peek() {
			args["bring"] = true
		}
		var reply struct {
			TaskID string `json:"taskId"`
		}
		if err := m.do(ctx, "bots.chatNew", args, &reply); err != nil {
			return "", err
		}
		if reply.TaskID == "" {
			return "", fmt.Errorf("%s", i18n.Peek("bots.conversationFailed"))
		}
		newID = reply.TaskID
		m.mu.Lock()
		m.newConvID = newID
		m.mu.Unlock()
	}
	once := m.onceToken("newconv/"+botTaskID, first)
	ctx2, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	err := m.do(ctx2, "tab.send", map[string]any{"taskId": newID, "tabId": "tab-1", "prompt": first, "once": once}, nil)
	cancel()
	if err != nil {
		return newID, err
	}
	m.clearOnce("newconv/"+botTaskID, first)
	m.mu.Lock()
	if m.newConvID == newID {
		m.newConvID = ""
	}
	m.mu.Unlock()
	return newID, nil
}

func (m *Model) CreateChat(botTaskID string) {
	key := "newconv:" + botTaskID
	if !m.claim(key) {
		return
	}
	m.setBusy(key, true)
	m.NewConvErr.Set("")
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
		defer cancel()
		id, err := m.CreateChatSync(ctx, botTaskID)
		m.post(func() {
			m.release(key)
			m.setBusy(key, false)
			if id == "" {
				m.NewConvErr.Set(kit.ErrorText(err))
				return
			}
			if err != nil {
				m.NewConvErr.Set(i18n.Peek("bots.conversationSendFailed") + kit.ErrorText(err))
				return
			}
			m.NewConvText.Set("")
			m.draft("newconv/" + botTaskID).Set("")
			m.NewConvOpen.Set(false)
			m.app.Select(id)
		})
	}()
}

func (m *Model) PatchDraftFile(taskID, name, text string) {
	m.draft("file/" + fileKey(taskID, name)).Set(text)
}
