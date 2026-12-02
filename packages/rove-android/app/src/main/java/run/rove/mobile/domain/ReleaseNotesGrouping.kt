package run.rove.mobile.domain

enum class NoteScope { ANDROID, IOS, WEB, TUI, CLI, DAEMON, OTHER }

data class ScopeSection(val scope: NoteScope, val entries: List<String>) {
    val count: Int get() = entries.size
}

data class BumpGroup(val heading: String?, val sections: List<ScopeSection>)

data class GroupedReleaseNotes(
    val preface: String,
    val hasSignificantBump: Boolean,
    val own: List<BumpGroup>,
    val other: List<BumpGroup>,
    val ownCount: Int,
    val otherCount: Int,
    val hasScopedEntries: Boolean,
)

object ReleaseNotesGrouping {
    val ANDROID_NOTE_CLIENTS: List<NoteScope> = listOf(NoteScope.ANDROID, NoteScope.DAEMON)
    private val ALL_SCOPES_ORDER: List<NoteScope> = listOf(
        NoteScope.ANDROID,
        NoteScope.IOS,
        NoteScope.WEB,
        NoteScope.TUI,
        NoteScope.CLI,
        NoteScope.DAEMON,
    )

    private val CLIENT_BY_TAG = mapOf(
        "web" to NoteScope.WEB,
        "tui" to NoteScope.TUI,
        "ios" to NoteScope.IOS,
        "android" to NoteScope.ANDROID,
        "cli" to NoteScope.CLI,
        "daemon" to NoteScope.DAEMON,
    )

    private val CONVENTIONAL_SCOPE_MAP = mapOf(
        "web" to NoteScope.WEB,
        "rove-web" to NoteScope.WEB,
        "bridge" to NoteScope.WEB,
        "rove-bridge" to NoteScope.WEB,
        "ios" to NoteScope.IOS,
        "rove-ios" to NoteScope.IOS,
        "iphone" to NoteScope.IOS,
        "phone" to NoteScope.IOS,
        "mobile" to NoteScope.IOS,
        "android" to NoteScope.ANDROID,
        "rove-android" to NoteScope.ANDROID,
        "tui" to NoteScope.TUI,
        "tui-react" to NoteScope.TUI,
        "terminal" to NoteScope.TUI,
        "cli" to NoteScope.CLI,
        "api" to NoteScope.CLI,
        "daemon" to NoteScope.DAEMON,
        "rove-daemon" to NoteScope.DAEMON,
        "pty" to NoteScope.DAEMON,
        "pty-host" to NoteScope.DAEMON,
        "orchestrator" to NoteScope.DAEMON,
    )

    private val ENTRY_PREFIX = Regex("""^([-*]\s+(?:(?:\[[^\]]*\]\([^)]*\)|#\d+|`[0-9a-f]{7,40}`)\s+)*)""")
    private val BOLD_CLIENT_TAG = Regex("""^\*\*([a-z]+(?: · [a-z]+)*)\*\*([ \t]+|$)""")
    private val CONVENTIONAL_SCOPE =
        Regex("""^(?:feat|fix|refactor|perf|chore|docs|style|test|build|ci|revert)\(([a-z0-9_/-]+(?:\s*,\s*[a-z0-9_/-]+)*)\)!?:\s""")
    private val HEADING_LINE = Regex("""^#{1,6}\s+(.*)$""")
    private val BULLET_LINE = Regex("""^[-*]\s""")
    private val COMMIT_LINK = Regex("""\[`[0-9a-f]{7,40}`\]\([^)]*\)\s*""")
    private val AUTHOR_CREDIT = Regex("""\s+[—-]\s+\[@[^\]]+\]\([^)]*\)\s*$""")
    private val MARKDOWN_LINK = Regex("""\[([^\]]*)\]\([^)]*\)""")
    private val BOLD_SPAN = Regex("""\*\*([^*]+)\*\*""")

    private enum class BumpKind { MAJOR, MINOR, PATCH, CUSTOM }

    private data class ParsedEntry(val lines: MutableList<String>, val own: Boolean, val scope: NoteScope)
    private data class RawSection(
        val heading: String?,
        val kind: BumpKind?,
        val preface: MutableList<String>,
        val entries: MutableList<ParsedEntry>,
    )

    fun entryClients(line: String): List<NoteScope>? {
        val prefix = ENTRY_PREFIX.find(line) ?: return null
        val rest = line.substring(prefix.value.length)
        val bold = BOLD_CLIENT_TAG.find(rest)
        if (bold != null) {
            val names = bold.groupValues[1].split(" · ")
            val mapped = names.map { CLIENT_BY_TAG[it] ?: return null }
            return mapped.ifEmpty { null }
        }
        val conv = CONVENTIONAL_SCOPE.find(rest) ?: return null
        val matched = mutableListOf<NoteScope>()
        for (token in conv.groupValues[1].split(',', '/')) {
            val scope = CONVENTIONAL_SCOPE_MAP[token.trim().lowercase()]
            if (scope != null && scope !in matched) matched.add(scope)
        }
        return matched.ifEmpty { null }
    }

    fun stripEntryClientTag(line: String): String {
        val prefix = ENTRY_PREFIX.find(line) ?: return line
        val rest = line.substring(prefix.value.length)
        val bold = BOLD_CLIENT_TAG.find(rest) ?: return line
        val names = bold.groupValues[1].split(" · ")
        if (names.isEmpty() || names.any { it !in CLIENT_BY_TAG }) return line
        return prefix.value + rest.substring(bold.value.length)
    }

    fun formatEntry(raw: String): String {
        val joined = raw.lines()
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .joinToString(" ")
            .removePrefix("- ")
            .removePrefix("* ")
        return joined
            .replace(COMMIT_LINK, "")
            .replace(AUTHOR_CREDIT, "")
            .replace(MARKDOWN_LINK, "$1")
            .replace(BOLD_SPAN, "$1")
            .replace("`", "")
            .trim()
    }

    private fun classifyHeading(heading: String): BumpKind = when (heading.trim().lowercase()) {
        "major changes", "重大更新" -> BumpKind.MAJOR
        "minor changes", "功能更新" -> BumpKind.MINOR
        "patch changes", "补丁更新" -> BumpKind.PATCH
        else -> BumpKind.CUSTOM
    }

    private fun buildScopeSections(entries: List<ParsedEntry>, order: List<NoteScope>): List<ScopeSection> {
        val buckets = LinkedHashMap<NoteScope, MutableList<String>>()
        for (entry in entries) {
            val text = formatEntry(entry.lines.joinToString("\n").trimEnd())
            if (text.isNotEmpty()) buckets.getOrPut(entry.scope) { mutableListOf() }.add(text)
        }
        return order.mapNotNull { scope ->
            buckets[scope]?.takeIf { it.isNotEmpty() }?.let { ScopeSection(scope, it) }
        }
    }

    fun group(body: String, shows: List<NoteScope> = ANDROID_NOTE_CLIENTS): GroupedReleaseNotes {
        val rawSections = mutableListOf(RawSection(null, null, mutableListOf(), mutableListOf()))
        val ownOrder = shows + NoteScope.OTHER
        val otherOrder = ALL_SCOPES_ORDER.filter { it !in shows }

        for (line in body.replace("\r\n", "\n").split("\n")) {
            var section = rawSections.last()
            val headingMatch = HEADING_LINE.find(line)
            if (headingMatch != null) {
                val heading = headingMatch.groupValues[1].trim()
                section = RawSection(heading, classifyHeading(heading), mutableListOf(), mutableListOf())
                rawSections.add(section)
            } else if (BULLET_LINE.containsMatchIn(line)) {
                val clients = entryClients(line)
                val (own, scope) = if (clients == null) {
                    true to NoteScope.OTHER
                } else {
                    val ownMatch = shows.firstOrNull { it in clients }
                    if (ownMatch != null) true to ownMatch
                    else false to (otherOrder.firstOrNull { it in clients } ?: clients.first())
                }
                section.entries.add(ParsedEntry(mutableListOf(stripEntryClientTag(line)), own, scope))
            } else {
                val entry = section.entries.lastOrNull()
                if (entry != null) entry.lines.add(line) else section.preface.add(line)
            }
        }

        val hasSignificantBump = rawSections.any { s ->
            s.heading != null && s.kind != BumpKind.PATCH && (s.entries.isNotEmpty() || s.preface.any { it.isNotBlank() })
        }

        val preface = rawSections
            .filter { it.heading == null || (!hasSignificantBump && it.kind == BumpKind.PATCH) }
            .map { it.preface.joinToString("\n").trim() }
            .filter { it.isNotEmpty() }
            .joinToString("\n\n")

        val own = mutableListOf<BumpGroup>()
        val other = mutableListOf<BumpGroup>()

        if (hasSignificantBump) {
            for (s in rawSections) {
                val ownSections = buildScopeSections(s.entries.filter { it.own }, ownOrder)
                val otherSections = buildScopeSections(s.entries.filter { !it.own }, otherOrder)
                if (ownSections.isNotEmpty()) own.add(BumpGroup(s.heading, ownSections))
                if (otherSections.isNotEmpty()) other.add(BumpGroup(s.heading, otherSections))
            }
        } else {
            val allEntries = rawSections.flatMap { it.entries }
            val ownSections = buildScopeSections(allEntries.filter { it.own }, ownOrder)
            val otherSections = buildScopeSections(allEntries.filter { !it.own }, otherOrder)
            if (ownSections.isNotEmpty()) own.add(BumpGroup(null, ownSections))
            if (otherSections.isNotEmpty()) other.add(BumpGroup(null, otherSections))
        }

        val ownCount = own.sumOf { g -> g.sections.sumOf { it.count } }
        val otherCount = other.sumOf { g -> g.sections.sumOf { it.count } }
        val hasScopedEntries = (own + other).any { g -> g.sections.any { it.scope != NoteScope.OTHER } }
        return GroupedReleaseNotes(preface, hasSignificantBump, own, other, ownCount, otherCount, hasScopedEntries)
    }
}
