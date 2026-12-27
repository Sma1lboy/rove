package chat

import (
	"context"
	"encoding/json"
	"rove-native/internal/kit"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/state"
)

type welcomeEngine struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Login  string `json:"login"`
	SignIn string `json:"signIn"`
}

type welcomeStart struct {
	Repo string `json:"repo"`
}

type welcomeEnv struct {
	Engines   []welcomeEngine `json:"engines"`
	SignedOut []welcomeEngine `json:"signedOut"`
	Git       bool            `json:"git"`
	Start     *welcomeStart   `json:"start"`
}

type welcomeConnectors struct {
	Github *bool
	Phone  *bool
	Chat   *bool
	E2b    *bool
}

func welcomeCall(app *state.App, op string, args any, out any) error {
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	return app.Client.Request(ctx, op, args, out)
}

func welcomeProbe[R any](app *state.App, op string, read func(R) (bool, bool)) <-chan *bool {
	out := make(chan *bool, 1)
	go func() {
		var reply R
		if welcomeCall(app, op, nil, &reply) == nil {
			if connected, known := read(reply); known {
				out <- &connected
				return
			}
		}
		out <- nil
	}()
	return out
}

func readWelcomeConnectors(app *state.App) welcomeConnectors {
	github := welcomeProbe(app, "github.status", func(r struct {
		Status *struct {
			Account *string `json:"account"`
		} `json:"status"`
	}) (bool, bool) {
		if r.Status == nil {
			return false, false
		}
		return r.Status.Account != nil, true
	})
	phone := welcomeProbe(app, "phone.list", func(r struct {
		Phones []json.RawMessage `json:"phones"`
	}) (bool, bool) {
		return len(r.Phones) > 0, true
	})
	chat := welcomeProbe(app, "connectors.chat", func(r struct {
		Connectors []struct {
			Connected bool `json:"connected"`
		} `json:"connectors"`
	}) (bool, bool) {
		for _, c := range r.Connectors {
			if c.Connected {
				return true, true
			}
		}
		return false, len(r.Connectors) > 0
	})
	e2b := welcomeProbe(app, "e2b.status", func(r struct {
		Key *string `json:"key"`
	}) (bool, bool) {
		return r.Key != nil, true
	})
	return welcomeConnectors{Github: <-github, Phone: <-phone, Chat: <-chat, E2b: <-e2b}
}

func welcomeStartLogin(app *state.App, c *ui.Context, login welcomeEngine) {
	command := strings.TrimSpace(login.SignIn)
	if command == "" {
		command = login.ID
	}
	go func() {
		var opened struct {
			TaskID string `json:"taskId"`
		}
		err := welcomeCall(app, "task.openScratch", map[string]any{}, &opened)
		if err == nil && opened.TaskID != "" {
			err = welcomeCall(app, "tab.new", map[string]any{
				"taskId": opened.TaskID, "kind": "shell", "own": true, "type": command,
			}, &struct{}{})
		}
		app.Post(func() {
			if err != nil {
				c.AddToast(ui.Toast{ID: "welcome-login", Type: "error", Title: kit.ErrorText(err)})
				return
			}
			if opened.TaskID != "" {
				app.Select(opened.TaskID)
				app.RefreshTasks()
			}
		})
	}()
}
