export const en = {
  cancel: "cancel",
  forgetProjectTitle: 'Remove workspace "{title}"?',
  forgetProjectBody:
    "Forgets it from the workspaces list. The repo, its branches, worktrees and the sessions under it stay — re-add it with `rove add`.",
  forgetProjectConfirm: "remove",
  deleteTitle: 'Remove session "{title}"?',
  deleteTitleDir: 'Remove session "{title}"?',
  deleteBodyDir:
    "Ends this session and closes all its tabs. Your files stay where they are. A folder Rove made for it goes only if it is empty.",
  deleteBodyTask: "Ends this session, closes all its tabs and removes its worktree folder. The git branch stays.",
  deleteBodyRemote: "Ends this session, closes all its tabs and removes its worktree folder on {machine}.",
  deleteBodySandbox:
    "Ends this session, closes all its tabs and removes its worktree folder in the sandbox {machine}. The sandbox stays open for its other sessions.",
  deleteBodySandboxOwner:
    "Ends this session and closes all its tabs. The sandbox {machine} belongs to this session, so it closes too: everything in it is gone, including commits that were not pushed, and any other session working in it loses its workspace.",
  archiveSandboxTitle: 'Archive "{title}" and close its sandbox?',
  archiveSandboxBody:
    "The conversation stays and can be read after you unarchive it. The sandbox {machine} belongs to this session, so it closes now: everything in it is gone, including commits that were not pushed, and any other session working in it loses its workspace.",
  archiveSandboxConfirm: "Archive and close sandbox",
  deleteBodySandboxLast:
    "Ends this session and closes all its tabs. It is the last session in the sandbox {machine}, so the sandbox closes too: everything in it is gone, including commits that were not pushed.",
  deleteBodyTaskBranch:
    "Ends this session, closes all its tabs and removes its worktree folder, and its git branch if it is merged. An unmerged branch stays.",
  deleteConfirm: "remove",
  deleteBotTitle: 'Delete bot "{title}"?',
  deleteBotBody:
    "Ends its session, its check-in and every routine that writes to it, and moves its home folder (its soul, its memory and every file it saved there) to ~/.rove/bots/.trash, where you can get it back by hand. Sessions it started stay.",
  deleteBotConfirm: "delete bot",
  childrenTitle: '"{title}" has {count} child sessions',
  childrenBody:
    "Promote moves them up one level and keeps their worktrees and sessions. Remove with children removes them too.",
  childrenPromote: "promote children",
  childrenCascade: "remove with children",
  archiveChildrenBody:
    "Promote moves them up one level and keeps them running. Archive with children hides them too and ends their sessions.",
  archiveChildrenAll: "archive with children",
  forceDeleteTitle: '"{title}" has uncommitted changes',
  forceDeleteConfirm: "force remove",
  legacyAdoptTitle: "Remove {count} sessions Rove added by itself?",
  legacyAdoptBody:
    "An older Rove added a session whenever a worktree was created outside it. It no longer does. These look like leftovers:\n{list}\n\nAn agent can list them, remove the ones you confirm, and take out any old Rove worktree hook still in your settings.",
  legacyAdoptMore: "… and {count} more",
  legacyAdoptClean: "ask an agent",
  legacyAdoptLater: "not now",
  legacyAdoptNever: "don't ask again",
  legacyAdoptSessionTitle: "Remove leftover sessions",
  legacyAdoptPrompt:
    "An older Rove version added sessions to the sidebar by itself whenever a git worktree was created outside Rove. These look like leftovers:\n\n{list}\n\nShow me this list and ask which ones to remove, then wait for my answer. For each one I confirm, first run `git -C <path> status --short`. If it has uncommitted changes, tell me and ask again. Otherwise run `rove api delete --task-id <id> --wait`. Remove nothing I did not confirm, and never pass --force.\n\nThen look for the hook that older version installed. Check my engine settings files, both the global ones and the ones in each repo above, for any hook whose command runs `rove hook worktree-created`. Show me each entry you find and its file, and remove it only after I confirm. Leave every other hook as it is.",
  legacyAdoptFailed: "Couldn't start the cleanup session: {message}",
}

export const zh: typeof en = {
  cancel: "取消",
  forgetProjectTitle: "从列表中移除工作区「{title}」？",
  forgetProjectBody:
    "把它从工作区列表里移除。仓库、分支、worktree 以及它下面的会话都会保留，之后可以用 `rove add` 重新加回来。",
  forgetProjectConfirm: "移除",
  deleteTitle: "移除会话「{title}」？",
  deleteTitleDir: "移除会话「{title}」？",
  deleteBodyDir: "结束这个会话，关闭它的所有标签页。文件都会保留。Rove 为它建的文件夹，只有空着才会删掉。",
  deleteBodyTask: "结束这个会话，关闭它的所有标签页，并删除它的 worktree 文件夹。git 分支会保留。",
  deleteBodyRemote: "结束这个会话，关闭它的所有标签页，并删除它在 {machine} 上的 worktree 文件夹。",
  deleteBodySandbox:
    "结束这个会话，关闭它的所有标签页，并删除它在沙箱 {machine} 里的 worktree 文件夹。沙箱留着给其他会话用。",
  deleteBodySandboxOwner:
    "结束这个会话，关闭它的所有标签页。沙箱 {machine} 属于这个会话，所以也会关掉：里面的东西全部没了，包括还没推送的提交；还在这个沙箱里工作的其他会话也会失去工作区。",
  archiveSandboxTitle: "归档「{title}」并关闭它的沙箱？",
  archiveSandboxBody:
    "对话会保留，取消归档后还能看。沙箱 {machine} 属于这个会话，所以现在就会关掉：里面的东西全部没了，包括还没推送的提交；还在这个沙箱里工作的其他会话也会失去工作区。",
  archiveSandboxConfirm: "归档并关闭沙箱",
  deleteBodySandboxLast:
    "结束这个会话，关闭它的所有标签页。它是沙箱 {machine} 里最后一个会话，所以沙箱也会关掉：里面的东西全部没了，包括还没推送的提交。",
  deleteBodyTaskBranch:
    "结束这个会话，关闭它的所有标签页，删除它的 worktree 文件夹，以及已合并的 git 分支。未合并的分支会保留。",
  deleteConfirm: "移除",
  deleteBotTitle: "删除 Bot「{title}」？",
  deleteBotBody:
    "结束它的会话、定时触发和所有发给它的例行任务，把它的家目录（人设、记忆和它存在里面的所有文件）移到 ~/.rove/bots/.trash，可以手动找回。它派出去的会话会保留。",
  deleteBotConfirm: "删除 Bot",
  childrenTitle: "「{title}」有 {count} 个子会话",
  childrenBody: "提升会把它们上移一级，并保留它们的 worktree 和会话。连同子会话移除会把它们一并移除。",
  childrenPromote: "提升子会话",
  childrenCascade: "连同子会话移除",
  archiveChildrenBody: "提升会把它们上移一级，并让它们继续运行。连同子会话归档会把它们一并隐藏，并结束它们的会话。",
  archiveChildrenAll: "连同子会话归档",
  forceDeleteTitle: "「{title}」有未提交的改动",
  forceDeleteConfirm: "强制移除",
  legacyAdoptTitle: "移除 {count} 个 Rove 自己加进来的会话？",
  legacyAdoptBody:
    "旧版 Rove 会在别处创建 worktree 时自动加一个会话，现在已经不会了。下面这些看起来是当时留下的：\n{list}\n\n可以交给 agent：它先列出来，你确认哪些就删哪些，并把设置里还留着的旧版 Rove worktree hook 一起清掉。",
  legacyAdoptMore: "……还有 {count} 个",
  legacyAdoptClean: "交给 agent",
  legacyAdoptLater: "以后再说",
  legacyAdoptNever: "不再提示",
  legacyAdoptSessionTitle: "移除残留会话",
  legacyAdoptPrompt:
    "旧版 Rove 会在 Rove 之外创建 git worktree 时自动往侧栏加会话。下面这些看起来是当时留下的：\n\n{list}\n\n先把这份清单给我看，问我要删哪些，然后等我回答。对我确认的每一个，先运行 `git -C <path> status --short`；有未提交的改动就告诉我并再问一次，没有就运行 `rove api delete --task-id <id> --wait`。我没确认的一个都不要删，也不要加 --force。\n\n然后找一下那个旧版本装的 hook。检查我的引擎设置文件，包括全局的和上面每个仓库里的，找命令里运行 `rove hook worktree-created` 的 hook。把找到的每一条连同所在文件给我看，我确认后再删。其他 hook 一律不动。",
  legacyAdoptFailed: "清理会话没能启动：{message}",
}
