const OPENING = "Commit the uncommitted changes in this worktree. Review them with `git status` and `git diff`"

export const COMMIT_ASK = `${OPENING}, split them into logical commits when they are unrelated, write each message in the style of this repo's recent \`git log\`, and do not push. If something stops a commit, begin your reply with what stopped it, in one short sentence.`

export const isCommitAsk = (text: string): boolean => text.trimStart().startsWith(OPENING)
