package contextview

import "rove-native/internal/i18n"

func init() {
	i18n.Register("context", zh, en)
}

var zh = map[string]string{
	"context.used":                       "已用 {percent}",
	"context.usedTokens":                 "已用 {tokens}",
	"context.loading":                    "正在读取上下文…",
	"context.none":                       "这个会话没有上下文读数：它的引擎不记录，或者还没回复过。",
	"context.failed":                     "读取上下文失败：{error}",
	"context.probing":                    "正在读取构成…",
	"context.more":                       "另有 {count} 项",
	"context.reported":                   "大小由 {engine} 报告。",
	"context.estimated":                  "大小由 Rove 估算，只有总数来自 {engine}。",
	"context.part.system":                "系统提示与工具",
	"context.part.system_prompt":         "系统提示",
	"context.part.system_tools":          "系统工具",
	"context.part.mcp_tools":             "MCP 工具",
	"context.part.mcp_instructions":      "MCP 服务器说明",
	"context.part.mcp_tools_deferred":    "MCP 工具（按需加载）",
	"context.part.system_tools_deferred": "系统工具（按需加载）",
	"context.part.custom_agents":         "自定义 agent",
	"context.part.memory_files":          "记忆文件",
	"context.part.skills":                "技能",
	"context.part.messages":              "消息",
	"context.part.used":                  "已用",
	"context.part.free":                  "剩余空间",
	"context.title":                      "上下文",
	"context.ring":                       "上下文已用 {percent}%",
}

var en = map[string]string{
	"context.used":                       "{percent} used",
	"context.usedTokens":                 "{tokens} used",
	"context.loading":                    "Reading context…",
	"context.none":                       "No context reading for this conversation: its engine records none, or it has not answered yet.",
	"context.failed":                     "Couldn't read context: {error}",
	"context.probing":                    "Reading what fills it…",
	"context.more":                       "+{count} more",
	"context.reported":                   "Sizes reported by {engine}.",
	"context.estimated":                  "Sizes estimated by Rove; only the total comes from {engine}.",
	"context.part.system":                "System prompt & tools",
	"context.part.system_prompt":         "System prompt",
	"context.part.system_tools":          "System tools",
	"context.part.mcp_tools":             "MCP tools",
	"context.part.mcp_instructions":      "MCP server instructions",
	"context.part.mcp_tools_deferred":    "MCP tools (deferred)",
	"context.part.system_tools_deferred": "System tools (deferred)",
	"context.part.custom_agents":         "Custom agents",
	"context.part.memory_files":          "Memory files",
	"context.part.skills":                "Skills",
	"context.part.messages":              "Messages",
	"context.part.used":                  "Used",
	"context.part.free":                  "Free space",
	"context.title":                      "Context",
	"context.ring":                       "{percent}% of context used",
}
