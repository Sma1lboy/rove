const OPENING = "Commit the uncommitted changes in this worktree. Review them with `git status` and `git diff`"

export const COMMIT_ASK = `${OPENING}, split them into logical commits when they are unrelated, write each message in the style of this repo's recent \`git log\`, and do not push. If something stops a commit, start your reply with one short sentence that says what stopped it and the error it gave, without repeating that nothing was committed.`

export const isCommitAsk = (text: string): boolean => text.trimStart().startsWith(OPENING)
