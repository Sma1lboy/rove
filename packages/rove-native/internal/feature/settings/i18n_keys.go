package settings

import "rove-native/internal/i18n"

func init() {
	i18n.Register("settings.keys", zhKeys, enKeys)
}

var zhKeys = map[string]string{
	"settings.keys.tapPresentation":       "点按 Prefix",
	"settings.keys.tapPresentationHint":   "完整指南是否同时标出屏幕上已有的入口。",
	"settings.keys.prefixTitle":           "命令层（{prefix}）",
	"settings.keys.prefixHint":            "{prefix} 打开 Rove 命令层，{timeout}ms 内按第二个键。",
	"settings.keys.prefixDisabled":        "已禁用",
	"settings.keys.prefixKey":             "Prefix 键",
	"settings.keys.recording":             "按下新的键…（esc 取消）",
	"settings.keys.recordingPrefix":       "{prefix}，然后…（esc 取消）",
	"settings.keys.recordingSlot":         "按下「{slot}」对应的键…（esc 取消）",
	"settings.keys.unbound":               "（已解绑）",
	"settings.keys.defaultKeys":           "默认：{keys}",
	"settings.keys.warnings":              "警告",
	"settings.keys.configFile":            "配置文件",
	"settings.keys.notCreated":            "（尚未创建）",
	"settings.keys.tapPresentation_local": "屏幕入口 + 完整指南（默认）",
	"settings.keys.tapPresentation_guide": "仅完整指南",
	"settings.keys.editHint":              "点一个键，再按新的键。要放到前缀键后面，就先按前缀键。",
	"settings.keys.reset":                 "恢复默认",
	"settings.keys.recordFor":             "为「{name}」录入按键",
	"settings.keys.removeFor":             "删掉「{name}」的按键",
	"settings.keys.modChords":             "模组快捷键",
	"settings.keys.agent":                 "让 agent 来改",
	"settings.keys.agentHint":             "会开一个 Scratch 会话。",
	"settings.keys.agentFailed":           "会话没打开，再试一次。",
	"settings.keys.agentPrompt":           "帮我改 Rove 的快捷键。先问我想改什么，除非我已经说过。编辑 {path}（不存在就新建；没让你改的条目和注释都保留）。格式、每个 binding id 及其默认按键见 https://github.com/sma1lboy/rove/blob/main/docs/KEYBINDINGS.md（Customizing 一节）。只用那里列出的 binding id；直接覆盖会替换该 binding 的整个按键列表，null 表示解绑。文件必须保持合法 YAML：确认它能解析（比如 `ruby -ryaml -e 'YAML.load_file(ARGV[0])' {path}`，或任何你有的 YAML 解析器）。Rove 会实时重新加载它，未知 id 或无效按键会被忽略并给出警告，所以改完后告诉我改了什么，并请我重新打开 设置 → 快捷键：那里会列出所有生效的覆盖和所有警告。",
	"settings.keys.fileNote":              "该文件在 Mac 上读取，改动会在你回到本页时生效。",
	"settings.keys.saveFailed":            "没有保存：{error}",
	"settings.keys.loadFailed":            "加载快捷键失败：{error}",
}

var enKeys = map[string]string{
	"settings.keys.tapPresentation":       "Prefix tap",
	"settings.keys.tapPresentationHint":   "Whether the full guide also marks controls already on screen.",
	"settings.keys.prefixTitle":           "Command layer ({prefix})",
	"settings.keys.prefixHint":            "{prefix} opens Rove's commands; press the second key within {timeout}ms.",
	"settings.keys.prefixDisabled":        "disabled",
	"settings.keys.prefixKey":             "Prefix key",
	"settings.keys.recording":             "press the new key… (esc cancels)",
	"settings.keys.recordingPrefix":       "{prefix}, then… (esc cancels)",
	"settings.keys.recordingSlot":         "press the key for {slot}… (esc cancels)",
	"settings.keys.unbound":               "(unbound)",
	"settings.keys.defaultKeys":           "default: {keys}",
	"settings.keys.warnings":              "Warnings",
	"settings.keys.configFile":            "Config file",
	"settings.keys.notCreated":            "(not created yet)",
	"settings.keys.tapPresentation_local": "On-screen entries + complete guide (default)",
	"settings.keys.tapPresentation_guide": "Complete guide only",
	"settings.keys.editHint":              "Click a key, then press the new one. Press the prefix first to put it behind the prefix.",
	"settings.keys.reset":                 "Reset",
	"settings.keys.recordFor":             "Record a key for {name}",
	"settings.keys.removeFor":             "Remove the key for {name}",
	"settings.keys.modChords":             "Mod chords",
	"settings.keys.agent":                 "Change them with an agent",
	"settings.keys.agentHint":             "Opens a Scratch session.",
	"settings.keys.agentFailed":           "Couldn't open the session; try again.",
	"settings.keys.agentPrompt":           "Change my Rove keybindings. Ask me first what I want changed, unless I already said. Edit {path} (create it if it is missing; keep existing entries and comments you were not asked to change). The format, every binding id and its default chord are in https://github.com/sma1lboy/rove/blob/main/docs/KEYBINDINGS.md (see Customizing). Only use binding ids listed there; a direct override replaces that binding's whole chord list, and null unbinds. The file must stay valid YAML: check it parses (for example with `ruby -ryaml -e 'YAML.load_file(ARGV[0])' {path}` or any YAML parser you have). Rove reloads it live, and unknown ids or invalid chords are ignored with a warning, so when you are done tell me what you changed and ask me to reopen Settings → Keybindings: it lists every applied override and every warning.",
	"settings.keys.fileNote":              "The file is read on the Mac; changes apply when you come back to this page.",
	"settings.keys.saveFailed":            "Not saved: {error}",
	"settings.keys.loadFailed":            "Couldn't load keybindings: {error}",
}
