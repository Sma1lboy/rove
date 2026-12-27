package bridge

import (
	"context"
	"encoding/base64"
	"errors"
)

const attachmentPart = 512 << 10

func (c *Client) PutAttachment(ctx context.Context, taskID, name, mime string, data []byte) (path, kind string, err error) {
	var upload string
	for offset := 0; ; {
		end := min(offset+attachmentPart, len(data))
		args := map[string]any{"name": name, "mime": mime, "task": taskID, "data": base64.StdEncoding.EncodeToString(data[offset:end])}
		op := "attachment.put"
		if len(data) > attachmentPart {
			op = "attachment.part"
			args["offset"], args["done"] = offset, end == len(data)
			if upload != "" {
				args["upload"] = upload
			}
		}
		var reply struct {
			Upload string `json:"upload"`
			Path   string `json:"path"`
			Kind   string `json:"kind"`
		}
		if err := c.Request(ctx, op, args, &reply); err != nil {
			return "", "", err
		}
		if reply.Path != "" {
			if reply.Kind == "" {
				reply.Kind = "file"
			}
			return reply.Path, reply.Kind, nil
		}
		if upload, offset = reply.Upload, end; upload == "" || offset >= len(data) {
			return "", "", errors.New("bridge: " + op + " returned no path")
		}
	}
}
