package sessions

import (
	"context"
	"encoding/json"
	"log"
	"maps"
	"slices"
	"sync"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/avatar"
	"rove-native/internal/icons"
	"rove-native/internal/state"
)

type botFace struct {
	images map[string]ui.ImageSource
	look   avatar.Look
}

type botFaces map[string]botFace

type rawBotFace struct {
	Images map[string]string `json:"images"`
	Look   json.RawMessage   `json:"look"`
}

func sameLook(a, b avatar.Look) bool {
	return a.Shape == b.Shape && a.Color == b.Color && a.Face == b.Face &&
		a.Character == b.Character && a.Hair == b.Hair && slices.Equal(a.Acc, b.Acc)
}

func watchBotAvatars(app *state.App) *ui.Signal[botFaces] {
	sig := ui.NewSignalFunc(botFaces{}, func(a, b botFaces) bool {
		if len(a) != len(b) {
			return false
		}
		for id, fa := range a {
			fb, ok := b[id]
			if !ok || len(fa.images) != len(fb.images) || !sameLook(fa.look, fb.look) {
				return false
			}
			for k, va := range fa.images {
				if vb, ok := fb.images[k]; !ok || va != vb {
					return false
				}
			}
		}
		return true
	})
	var mu sync.Mutex
	loaded := map[string]bool{}
	load := func(id string) {
		mu.Lock()
		if loaded[id] {
			mu.Unlock()
			return
		}
		loaded[id] = true
		mu.Unlock()
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
			defer cancel()
			var reply rawBotFace
			if err := app.Client.Request(ctx, "bots.avatar", map[string]any{"taskId": id}, &reply); err != nil {
				log.Printf("[rove-native] bots.avatar %s: %v", id, err)
				return
			}
			face := botFace{images: map[string]ui.ImageSource{}}
			for action, data := range reply.Images {
				if img, err := icons.DecodeDataURL(data); err == nil {
					face.images[action] = img
				}
			}
			if len(reply.Look) > 0 && string(reply.Look) != "null" {
				_ = json.Unmarshal(reply.Look, &face.look)
			}
			app.Post(func() {
				sig.Update(func(m botFaces) botFaces {
					next := maps.Clone(m)
					if next == nil {
						next = botFaces{}
					}
					next[id] = face
					return next
				})
			})
		}()
	}
	app.Client.OnOpen(func() {
		app.Post(func() {
			mu.Lock()
			loaded = map[string]bool{}
			mu.Unlock()
			for _, t := range app.Tasks.Peek() {
				if isBotRow(t) {
					load(t.ID)
				}
			}
		})
	})
	ui.WatchFunc(func() []string {
		var ids []string
		for _, t := range app.Tasks.Get() {
			if isBotRow(t) || isConversationRow(t) {
				ids = append(ids, t.ID)
				if isConversationRow(t) && t.ParentTaskID != "" {
					ids = append(ids, t.ParentTaskID)
				}
			}
		}
		return ids
	}, func(ids, _ []string) {
		for _, id := range ids {
			load(id)
		}
	}, func(a, b []string) bool {
		if len(a) != len(b) {
			return false
		}
		for i := range a {
			if a[i] != b[i] {
				return false
			}
		}
		return true
	})
	return sig
}

func avatarImage(faces botFaces, id string, pose BotPose) (ui.ImageSource, bool) {
	face, ok := faces[id]
	if !ok {
		return nil, false
	}
	if img, ok := face.images[string(pose)]; ok {
		return img, true
	}
	if img, ok := face.images["idle"]; ok {
		return img, false
	}
	return nil, false
}
