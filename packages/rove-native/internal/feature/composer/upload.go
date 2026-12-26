package composer

import (
	"context"
	"encoding/base64"
	"errors"
	"maps"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
)

const (
	partBytes       = 1 << 20
	maxUploadBytes  = 500 << 20
	maxOtherRetries = 2
)

var (
	errTooLarge    = errors.New("file too large")
	uploadBackoff  = []time.Duration{500 * time.Millisecond, time.Second, 2 * time.Second, 4 * time.Second, 8 * time.Second, 15 * time.Second}
	fullDiskRe     = regexp.MustCompile(`(?i)ENOSPC|no space left|disk full|quota exceeded`)
	noWriteRe      = regexp.MustCompile(`(?i)EACCES|EPERM|permission denied|EROFS|read-only file system`)
	wrongTypeRe    = regexp.MustCompile(`(?i)not a |not an |data is empty`)
	networkErrorRe = regexp.MustCompile(`(?i)ECONN|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|network|offline|timed out|timeout|socket`)
)

type upload struct {
	id, session, task, tab string
	name, source, mime     string
	data                   []byte
	h                      feature.ComposerHandle
	cancel                 context.CancelFunc
	timer                  *time.Timer
	networkTries           int
	otherTries             int
}

type captured struct {
	text   string
	queued bool
}

func (sc *composerState) newUpload(h feature.ComposerHandle, name, source string, data []byte) *upload {
	u := &upload{
		id: sc.nextKey("pending-"), session: sessionKey(h.TaskID(), h.TabID()),
		task: h.TaskID(), tab: h.TabID(), name: name, source: source, data: data, h: h,
	}
	var thumb ui.ImageSource
	if data != nil {
		if bm, err := ui.DecodeBitmapScaled(data, 128); err == nil {
			thumb = bm
		}
	}
	sc.uploads[u.id] = u
	sc.pending[u.session] = append(sc.pending[u.session], pendingAttachment{Key: u.id, Name: name, Bitmap: thumb})
	sc.publishPending(u.session)
	return u
}

func (sc *composerState) attachPaths(h feature.ComposerHandle, paths []string) {
	for _, p := range paths {
		sc.startUpload(sc.newUpload(h, filepath.Base(p), p, nil))
	}
}

func (sc *composerState) attachImage(h feature.ComposerHandle, name string, data []byte) {
	sc.startUpload(sc.newUpload(h, name, "", data))
}

func (sc *composerState) startUpload(u *upload) {
	if sc.uploads[u.id] != u {
		return
	}
	if u.timer != nil {
		u.timer.Stop()
		u.timer = nil
	}
	if u.cancel != nil {
		u.cancel()
	}
	ctx, cancel := context.WithCancel(context.Background())
	u.cancel = cancel
	sc.editPending(u, func(p *pendingAttachment) { p.Failed, p.Waiting, p.Percent = "", false, 0 })
	source, data, kind := u.source, u.data, u.mime
	go func() {
		if data == nil {
			info, err := os.Stat(source)
			if err == nil && info.Size() > maxUploadBytes {
				err = errTooLarge
			}
			if err == nil {
				data, err = os.ReadFile(source)
			}
			if err != nil {
				sc.dispatch(func() { sc.failUpload(u, ctx, err) })
				return
			}
		}
		if kind == "" {
			kind = attachmentMime(u.name, data)
		}
		var thumb ui.ImageSource
		if strings.HasPrefix(kind, "image/") {
			if bm, err := ui.DecodeBitmapScaled(data, 128); err == nil {
				thumb = bm
			}
		}
		sc.dispatch(func() {
			u.data, u.mime = data, kind
			if thumb != nil {
				sc.editPending(u, func(p *pendingAttachment) { p.Bitmap = thumb })
			}
		})
		path, stored, err := sc.putAttachment(ctx, u.task, u.name, kind, data, func(percent int) {
			sc.dispatch(func() {
				if ctx.Err() == nil {
					sc.editPending(u, func(p *pendingAttachment) { p.Percent = percent })
				}
			})
		})
		sc.dispatch(func() {
			if ctx.Err() != nil {
				return
			}
			if err != nil {
				sc.failUpload(u, ctx, err)
				return
			}
			sc.setThumb(path, thumb)
			sc.dropUpload(u)
			u.h.AddAttachmentForTab(u.task, u.tab, feature.Attachment{Name: u.name, Path: path, Kind: stored})
			sc.sendAfterUpload(u.h, u.session)
		})
	}()
}

// ponytail: a retry starts from byte 0; resume by offset when hello advertises attachments.resume.
func (sc *composerState) putAttachment(ctx context.Context, taskID, name, mimeType string, data []byte, progress func(int)) (string, string, error) {
	upload := ""
	chunked := len(data) > partBytes
	for offset := 0; ; {
		end := min(offset+partBytes, len(data))
		args := map[string]any{"name": name, "mime": mimeType, "data": base64.StdEncoding.EncodeToString(data[offset:end])}
		if taskID != "" {
			args["task"] = taskID
		}
		op := "attachment.put"
		if chunked {
			op = "attachment.part"
			args["offset"] = offset
			args["done"] = end == len(data)
			if upload != "" {
				args["upload"] = upload
			}
		}
		var reply struct {
			Upload string `json:"upload"`
			Path   string `json:"path"`
			Kind   string `json:"kind"`
		}
		partCtx, done := context.WithTimeout(ctx, 60*time.Second)
		err := sc.do(partCtx, op, args, &reply)
		done()
		if err != nil {
			return "", "", err
		}
		if reply.Path != "" || !chunked {
			if reply.Kind == "" {
				reply.Kind = "file"
			}
			return reply.Path, reply.Kind, nil
		}
		if end == len(data) {
			return "", "", errors.New("upload did not finish")
		}
		upload, offset = reply.Upload, end
		progress(offset * 100 / len(data))
	}
}

func isNetworkUploadError(err error) bool {
	var api *bridge.APIError
	if errors.As(err, &api) {
		switch api.Code {
		case "NOT_CONNECTED", "NO_ANSWER", "CUT_SHORT", "TIMEOUT":
			return true
		}
		return false
	}
	return errors.Is(err, context.DeadlineExceeded) || networkErrorRe.MatchString(err.Error())
}

func uploadReason(err error) (string, bool) {
	if errors.Is(err, errTooLarge) {
		return i18n.T("composer.reasonTooLarge"), false
	}
	var api *bridge.APIError
	if errors.As(err, &api) {
		switch api.Code {
		case "TOO_LARGE":
			return i18n.T("composer.reasonTooLarge"), false
		case "SHA_MISMATCH":
			return i18n.T("composer.reasonChecksum"), true
		case "FORBIDDEN":
			return i18n.T("composer.reasonForbidden"), true
		case "TASK_NOT_FOUND":
			return i18n.T("composer.reasonTaskNotFound"), true
		case "INTERNAL":
			return i18n.T("composer.reasonInternal"), true
		case "MACHINE_UNREACHABLE", "MACHINE_NO_ANSWER":
			return i18n.T("composer.reasonRemote"), true
		}
	}
	msg := requestError(err)
	switch {
	case fullDiskRe.MatchString(msg):
		return i18n.T("composer.reasonDiskFull"), true
	case noWriteRe.MatchString(msg):
		return i18n.T("composer.reasonPermission"), true
	case wrongTypeRe.MatchString(msg):
		return i18n.T("composer.reasonType"), false
	}
	return strings.ReplaceAll(i18n.T("composer.reason"), "{reason}", msg), true
}

func (sc *composerState) failUpload(u *upload, ctx context.Context, err error) {
	if sc.uploads[u.id] != u || ctx.Err() != nil {
		return
	}
	reason, retryable := uploadReason(err)
	delay := time.Duration(-1)
	switch {
	case isNetworkUploadError(err):
		delay = uploadBackoff[min(u.networkTries, len(uploadBackoff)-1)]
		u.networkTries++
		sc.editPending(u, func(p *pendingAttachment) { p.Waiting = true })
	case retryable && u.otherTries < maxOtherRetries:
		delay = uploadBackoff[u.otherTries]
		u.otherTries++
	default:
		sc.editPending(u, func(p *pendingAttachment) { p.Failed = reason })
		delete(sc.afterUpload, u.session)
		sc.tick.Set(sc.tick.Peek() + 1)
		sc.toastError(strings.ReplaceAll(strings.ReplaceAll(i18n.T("composer.uploadError"), "{name}", u.name), "{reason}", reason))
		return
	}
	u.timer = time.AfterFunc(delay, func() {
		sc.dispatch(func() {
			if ctx.Err() == nil {
				sc.startUpload(u)
			}
		})
	})
}

func (sc *composerState) retryWaitingUploads() {
	for _, u := range sc.uploads {
		if u.timer != nil {
			sc.startUpload(u)
		}
	}
}

func (sc *composerState) retryUpload(id string) {
	if u := sc.uploads[id]; u != nil {
		u.networkTries, u.otherTries = 0, 0
		sc.startUpload(u)
	}
}

func (sc *composerState) removeUpload(id string) {
	u := sc.uploads[id]
	if u == nil {
		return
	}
	sc.dropUpload(u)
	sc.sendAfterUpload(u.h, u.session)
}

func (sc *composerState) dropUpload(u *upload) {
	if u.timer != nil {
		u.timer.Stop()
		u.timer = nil
	}
	if u.cancel != nil {
		u.cancel()
	}
	delete(sc.uploads, u.id)
	kept := slices.DeleteFunc(slices.Clone(sc.pending[u.session]), func(p pendingAttachment) bool { return p.Key == u.id })
	if len(kept) == 0 {
		delete(sc.pending, u.session)
	} else {
		sc.pending[u.session] = kept
	}
	sc.publishPending(u.session)
}

func (sc *composerState) editPending(u *upload, edit func(*pendingAttachment)) {
	list := slices.Clone(sc.pending[u.session])
	for i := range list {
		if list[i].Key == u.id {
			edit(&list[i])
			sc.pending[u.session] = list
			sc.publishPending(u.session)
			return
		}
	}
}

func (sc *composerState) publishPending(session string) {
	if sc.key() == session {
		sc.pendingSig.Set(slices.Clone(sc.pending[session]))
	}
}

func (sc *composerState) sendAfterUpload(h feature.ComposerHandle, session string) {
	want, ok := sc.afterUpload[session]
	if !ok || len(sc.pending[session]) > 0 {
		return
	}
	delete(sc.afterUpload, session)
	sc.tick.Set(sc.tick.Peek() + 1)
	task := h.TaskID()
	if session != sessionKey(task, h.TabID()) || !h.SendCaptured(task, h.TabID(), want.text, want.queued) {
		sc.toastError(i18n.T("composer.uploadedNotSent"))
		return
	}
	if want.queued || turnRunning(sc.app) {
		sc.refreshQueueSoon(task)
	}
}

func attachmentMime(name string, data []byte) string {
	known := func(t string) string {
		if i := strings.IndexByte(t, ';'); i >= 0 {
			t = strings.TrimSpace(t[:i])
		}
		switch t {
		case "image/png", "image/jpeg", "image/gif", "image/webp", "application/pdf":
			return t
		}
		return ""
	}
	if t := known(mime.TypeByExtension(filepath.Ext(name))); t != "" {
		return t
	}
	if len(data) > 0 {
		return known(http.DetectContentType(data))
	}
	return ""
}

func (sc *composerState) setThumb(path string, bm ui.ImageSource) {
	if path == "" || bm == nil || sc.thumbs[path] == bm {
		return
	}
	next := maps.Clone(sc.thumbs)
	if next == nil {
		next = map[string]ui.ImageSource{}
	}
	next[path] = bm
	sc.thumbs = next
	sc.thumbsSig.Set(next)
}

func (sc *composerState) ensureThumb(taskID, path string) {
	if path == "" || sc.thumbReq[path] {
		return
	}
	if _, ok := sc.thumbs[path]; ok {
		return
	}
	sc.thumbReq[path] = true
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply struct {
			Base64 string `json:"base64"`
		}
		var bm ui.ImageSource
		err := sc.do(ctx, "attachment.get", map[string]any{"path": path, "taskId": taskID}, &reply)
		if err == nil {
			var data []byte
			if data, err = base64.StdEncoding.DecodeString(reply.Base64); err == nil {
				bm, err = ui.DecodeBitmapScaled(data, 128)
			}
		}
		sc.dispatch(func() {
			if err != nil {
				delete(sc.thumbReq, path)
				return
			}
			sc.setThumb(path, bm)
		})
	}()
}
