package mods

import (
	"context"
	"net/url"
	"strings"
)

type RequestFunc func(ctx context.Context, op string, args any, out any) error

func fetch[T any](ctx context.Context, req RequestFunc, op string, args any) (T, error) {
	var out T
	if args == nil {
		args = map[string]any{}
	}
	err := req(ctx, op, args, &out)
	return out, err
}

func FetchPlugins(ctx context.Context, req RequestFunc) (PluginsReply, error) {
	return fetch[PluginsReply](ctx, req, OpPluginsList, nil)
}

func FetchBuiltins(ctx context.Context, req RequestFunc) (BuiltinsReply, error) {
	return fetch[BuiltinsReply](ctx, req, OpBuiltinsList, nil)
}

func FetchMarket(ctx context.Context, req RequestFunc) (MarketReply, error) {
	return fetch[MarketReply](ctx, req, OpPluginsMarket, nil)
}

func SetEnabled(ctx context.Context, req RequestFunc, id string, enabled bool) error {
	return req(ctx, OpSetEnabled, map[string]any{"id": id, "enabled": enabled}, nil)
}

func Install(ctx context.Context, req RequestFunc, spec string) error {
	return req(ctx, OpInstall, map[string]any{"spec": spec}, nil)
}

func Remove(ctx context.Context, req RequestFunc, id string) error {
	return req(ctx, OpRemove, map[string]any{"id": id}, nil)
}

func SetBuiltinInstalled(ctx context.Context, req RequestFunc, id string, installed bool) error {
	return req(ctx, OpSetBuiltinInstalled, map[string]any{"id": id, "installed": installed}, nil)
}

func ManifestURL(spec string) string {
	parts := strings.Split(strings.TrimSpace(spec), "/")
	if len(parts) < 2 {
		return ""
	}
	for _, part := range parts {
		if part == "" {
			return ""
		}
	}
	owner, repo := parts[0], parts[1]
	folder := parts[2:]
	segments := []string{"https://github.com", owner, repo, "blob", "HEAD"}
	segments = append(segments, folder...)
	segments = append(segments, "rove-mod.toml")
	for i := 1; i < len(segments); i++ {
		segments[i] = url.PathEscape(segments[i])
	}
	return strings.Join(segments, "/")
}
