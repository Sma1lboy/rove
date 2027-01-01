package main

import (
	"encoding/json"
	"errors"
	"log"

	"github.com/egoist/mygo"
)

type notice struct{ ID, Title, Body string }

var notices = map[string]*mygo.Notification{}

var showNotice = func(n notice) {
	if !bundled {
		return
	}
	shown := mygo.NewNotification(mygo.NotificationOptions{ID: n.ID, Title: n.Title, Body: n.Body})
	shown.OnClick(func() { noticeClicked(n.ID) })
	notices[n.ID] = shown
	go func() {
		if err := shown.Show(); errors.Is(err, mygo.ErrNotificationsDenied) {
			send(map[string]any{"t": "notice-denied"})
		} else if err != nil {
			log.Print("notification: ", err)
		}
	}()
}

var raiseWindow = func() {
	win.Show()
	win.Focus()
}

func noticeClicked(id string) {
	raiseWindow()
	send(map[string]any{"t": "notice-click", "id": id})
}

var notification = capability{
	name: "notification",
	host: map[string]func(string){
		"notify": func(arg string) {
			var n notice
			json.Unmarshal([]byte(arg), &n)
			showNotice(n)
		},
		"notify-close": func(id string) {
			if n := notices[id]; n != nil {
				n.Close()
				delete(notices, id)
			}
		},
		"window-focus": func(string) { raiseWindow() },
	},
}
