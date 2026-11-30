package run.rove.mobile.domain

import kotlinx.serialization.Serializable

@Serializable data class OpenedTab(val tabId: String, val taskId: String? = null)

enum class RowMenuItem { NewConversation, NewShell, Rename, Pin, Unpin, SetStatus, FixChecks, Land, Copy, MoveToProject, ChangeEngine, SyncBase, RenameBranch, Archive, Unarchive, Remove }

/** The projects a header's `project.move` lands it beside: this machine's, in list order; null where that move is dead. */
data class ProjectMoves(val top: String?, val above: String?, val below: String?) {
    companion object {
        fun of(repo: String, sections: List<TaskSection>): ProjectMoves {
            val movable = sections.filter { s -> s.repo.startsWith("/") && s.rows.all { it.machine == null } }.map { it.repo }
            val at = movable.indexOf(repo)
            return ProjectMoves(movable.firstOrNull().takeIf { at > 0 }, movable.getOrNull(at - 1).takeIf { at > 0 }, movable.getOrNull(at + 1).takeIf { at >= 0 })
        }
    }
}

/** Where a task can regroup: a saved project (the label is the full path only when two share a name), or Ungrouped when [repo] is null. */
data class MoveTarget(val repo: String?, val label: String)

@Serializable data class FixChecksResult(val outcome: String = "", val detail: String? = null)
@Serializable data class SyncResult(val baseRef: String = "", val alreadyCurrent: Boolean = false)

sealed interface SyncRefusal {
    data class Conflict(val files: String) : SyncRefusal
    data class Dirty(val files: String) : SyncRefusal
}

object TaskRowMenuLogic {
    val STATUSES = listOf("backlog", "in_progress", "in_review", "done", "canceled", "error")

    /** A project's main row cannot be pinned or removed here; archiving it hides the project until it is unarchived or opened again. */
    fun items(row: TaskRow): List<RowMenuItem> = buildList {
        add(RowMenuItem.NewConversation)
        add(RowMenuItem.NewShell)
        add(RowMenuItem.Rename)
        if (row.kind != "main") add(if (row.pinned) RowMenuItem.Unpin else RowMenuItem.Pin)
        add(RowMenuItem.SetStatus)
        if (row.pr?.checkState == "failing") add(RowMenuItem.FixChecks)
        if (row.kind == "task" && row.branch.isNotEmpty()) add(RowMenuItem.Land)
        add(RowMenuItem.Copy)
        // Top-level, local, single-repo rows only; the daemon refuses the rest.
        if (row.machine == null && row.kind != "main" && !row.routine && row.parentTaskId == null && row.extraRepoCount == 0) add(RowMenuItem.MoveToProject)
        if (row.machine == null) add(RowMenuItem.ChangeEngine)
        // The merge runs on this Mac; another machine's worktree is not here.
        if (row.kind == "task" && row.branch.isNotEmpty() && row.machine == null) add(RowMenuItem.SyncBase)
        if (row.branch.isNotEmpty()) add(RowMenuItem.RenameBranch)
        add(if (row.archived) RowMenuItem.Unarchive else RowMenuItem.Archive)
        if (row.kind != "main") add(RowMenuItem.Remove)
    }

    /** Folded under More, as on the web's phone menu. */
    val RARE = setOf(RowMenuItem.MoveToProject, RowMenuItem.ChangeEngine, RowMenuItem.SyncBase, RowMenuItem.RenameBranch)

    /**
     * Ungrouped first for a directory session in a project, then this machine's saved projects (`repos.list`) other than
     * the task's own (an Ungrouped one can join its own folder's project). Moving only regroups, so the checkout stays.
     */
    fun moveTargets(row: TaskRow, saved: List<String>): List<MoveTarget> {
        val repos = saved.filter { !it.startsWith("ssh://") && (row.ungrouped || it != row.repo) }
        val projects = repos.map { repo ->
            val name = repo.substringAfterLast('/')
            MoveTarget(repo, if (repos.count { it.endsWith("/$name") } > 1) repo else name)
        }
        return if (row.kind == "dir" && !row.ungrouped) listOf(MoveTarget(null, "")) + projects else projects
    }

    /** What a failed sync's error names: the daemon spells the two recoverable refusals with a code before the files. */
    fun syncRefusal(detail: String): SyncRefusal? {
        fun files(code: String) = Regex("$code(?:: )?(.*)").find(detail)?.groupValues?.get(1)?.trim()?.ifEmpty { "?" }
        return files("SYNC_CONFLICT")?.let { SyncRefusal.Conflict(it) } ?: files("SYNC_WORKTREE_DIRTY")?.let { SyncRefusal.Dirty(it) }
    }

    /** Routine runs live on the Routines page, archived or not. */
    fun archivedFold(archived: List<TaskRow>) = archived.filterNot { it.routine }
}
