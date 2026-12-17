package run.rove.mobile.shell

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.encodeToString
import run.rove.mobile.data.CredentialStore
import run.rove.mobile.data.wireJson
import run.rove.mobile.widget.KeptModWidget
import run.rove.mobile.widget.RoveWidgets

private const val SHELL_COMPUTERS_KEY = "shell_computers"

/**
 * Paired computers, newest first; the first is on screen. Stored encrypted in Android Keystore only,
 * because every paired link carries a bearer token.
 */
class ShellModel(application: Application) : AndroidViewModel(application) {
    private val store = CredentialStore(application)
    private val _computers = MutableStateFlow<List<ShellComputer>>(emptyList())
    val computers: StateFlow<List<ShellComputer>> = _computers.asStateFlow()

    val current: ShellComputer? get() = _computers.value.firstOrNull()

    init {
        val loaded = runCatching {
            store.loadSecret(SHELL_COMPUTERS_KEY)?.let { wireJson.decodeFromString<List<ShellComputer>>(it) }
        }.getOrNull().orEmpty()
        if (loaded.isNotEmpty()) {
            _computers.value = loaded
        } else {
            // A phone paired with the earlier native app keeps its computer.
            val legacy = runCatching { store.load() }.getOrNull()
            if (legacy != null) {
                val sep = if ('?' in legacy.endpoint) '&' else '?'
                runCatching { ShellLink.parse("${legacy.endpoint}${sep}token=${legacy.token}") }
                    .getOrNull()?.let { use(it) }
            }
        }
    }

    fun pair(text: String): ShellComputer {
        val computer = ShellLink.parse(text)
        use(computer)
        return computer
    }

    /** Pairing the same computer again replaces its link (e.g. a rotated token) and brings it to the front. */
    fun use(computer: ShellComputer) {
        val next = listOf(computer) + _computers.value.filter { it.id != computer.id }
        _computers.value = next
        save(next)
    }

    /** Brings the computer a widget came from on screen (`KeptModWidget.key`); true when that changes the page. */
    fun show(computerKey: String?): Boolean {
        val owner = _computers.value.firstOrNull { KeptModWidget.key(it) == computerKey }
        if (owner == null || owner == current) return false
        use(owner)
        return true
    }

    /** The page on screen named its computer: kept for the list without reloading the page. */
    fun name(hostName: String) {
        val trimmed = hostName.trim()
        val list = _computers.value
        val first = list.firstOrNull() ?: return
        if (trimmed.isEmpty() || first.name == trimmed) return
        val next = listOf(first.copy(name = trimmed)) + list.drop(1)
        _computers.value = next
        save(next)
    }

    fun forget(computer: ShellComputer) {
        val next = _computers.value.filter { it.id != computer.id }
        _computers.value = next
        save(next)
        RoveWidgets.forget(getApplication(), computer)
    }

    fun resetAll() {
        _computers.value.forEach { RoveWidgets.forget(getApplication(), it) }
        _computers.value = emptyList()
        runCatching { store.removeSecret(SHELL_COMPUTERS_KEY) }
    }

    private fun save(list: List<ShellComputer>) {
        if (list.isEmpty()) runCatching { store.removeSecret(SHELL_COMPUTERS_KEY) }
        else runCatching { store.saveSecret(SHELL_COMPUTERS_KEY, wireJson.encodeToString(list)) }
    }
}
