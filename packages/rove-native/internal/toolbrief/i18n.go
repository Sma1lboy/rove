package toolbrief

import "rove-native/internal/i18n"

func init() { i18n.Register("step", zh, en) }

var zh = map[string]string{
	"step.read": "读", "step.edit": "改", "step.find": "搜", "step.list": "看目录", "step.run": "运行",
	"step.test": "跑测试", "step.install": "安装", "step.git": "Git", "step.web": "查网页", "step.look": "看图",
	"step.wait": "等", "step.plan": "计划", "step.agent": "子智能体", "step.skill": "技能",
	"step.more": "{first} 和另外 {n} 项", "step.script": "一段 %s 脚本", "step.someScript": "一段脚本",
	"step.command": "正在跑的命令", "step.packages": "依赖",

	"step.own.soul": "设定", "step.own.soulNow0": "正在写自己的设定", "step.own.soulNow1": "正在改自己的设定",
	"step.own.soulDone": "点开看它写了什么", "step.own.soulChanged": "改了一部分，点开看改了什么",
	"step.own.soulFailed":   "没有保存成功",
	"step.own.soulPart":     "这里只是这次改动写入的部分，不是整份文件。完整文件在 Bot 面板的 SOUL.md 里。",
	"step.own.soulClipped":  "这里只显示了前一部分。完整文件在 Bot 面板的 SOUL.md 里。",
	"step.own.memoryFailed": "没有保存成功", "step.own.memory": "记忆", "step.own.memoryNow0": "正在领悟你的偏好",
	"step.own.memoryNow1": "正在把这件事记下来", "step.own.memoryDone": "记住了",
}

var en = map[string]string{
	"step.read": "Read", "step.edit": "Edit", "step.find": "Search", "step.list": "List", "step.run": "Run",
	"step.test": "Run tests", "step.install": "Install", "step.git": "Git", "step.web": "Web", "step.look": "Look at",
	"step.wait": "Wait for", "step.plan": "Plan", "step.agent": "Subagent", "step.skill": "Skill",
	"step.more": "{first} and {n} more", "step.script": "a %s script", "step.someScript": "a script",
	"step.command": "a running command", "step.packages": "packages",

	"step.own.soul": "Purpose", "step.own.soulNow0": "Writing down what it is for",
	"step.own.soulNow1": "Rewriting what it is for", "step.own.soulDone": "open to read what it wrote",
	"step.own.soulChanged": "changed in part, open to read what changed", "step.own.soulFailed": "not saved",
	"step.own.soulPart":     "Only what this change wrote, not the whole file. The whole file is under SOUL.md in the Bot panel.",
	"step.own.soulClipped":  "Only the first part is shown. The whole file is under SOUL.md in the Bot panel.",
	"step.own.memoryFailed": "not saved", "step.own.memory": "Memory", "step.own.memoryNow0": "Taking in what you like",
	"step.own.memoryNow1": "Committing this to memory", "step.own.memoryDone": "Remembered",
}
