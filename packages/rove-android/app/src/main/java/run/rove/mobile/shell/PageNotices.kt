package run.rove.mobile.shell

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.PendingIntent
import android.content.Context
import android.os.Build
import androidx.core.app.ActivityCompat
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import kotlinx.serialization.Serializable
import run.rove.mobile.R
import run.rove.mobile.data.NotificationPrefs
import run.rove.mobile.data.wireJson
import run.rove.mobile.widget.KeptModWidget
import run.rove.mobile.widget.RoveWidgets

/** What rove-web hands `new Notification(…)` (`web-push.ts` `showTaskNotice`), as `assets/shell/notify.js` sends it. */
@Serializable
data class PageNotice(val title: String = "", val body: String = "", val tag: String = "", val task: String = "") {
    /** The tag is `task:<id>:<kind>`; a session that waits or failed is the kind that should interrupt. */
    val urgent: Boolean get() = tag.substringAfterLast(':') in URGENT

    /** Android already heads a notification with the app's name. */
    val session: String get() = title.removePrefix(PREFIX).ifBlank { title }

    companion object {
        const val PREFIX = "Rove — "
        val URGENT = setOf("needs_input", "error")
        fun parse(body: String): PageNotice? = runCatching { wireJson.decodeFromString<PageNotice>(body) }.getOrNull()?.takeIf { it.title.isNotBlank() }
    }
}

/** The page's notices as Android notifications. The page decides when: its own settings, and only while nobody looks at it. */
class PageNotices(private val context: Context) {
    private val manager = NotificationManagerCompat.from(context)

    /** Nobody has been asked yet, so the app may ask without being told to. */
    val unasked: Boolean get() = Build.VERSION.SDK_INT >= 33 && !manager.areNotificationsEnabled() && !NotificationPrefs.asked(context)

    /**
     * `Notification.permission` for the page. Android cannot tell "never asked" from "refused", so the app remembers
     * asking; after one refusal Android still lets the app ask once more, which is what the page's own switch does.
     */
    fun state(): String = when {
        manager.areNotificationsEnabled() -> "granted"
        unasked || (context as? Activity)?.let { ActivityCompat.shouldShowRequestPermissionRationale(it, Manifest.permission.POST_NOTIFICATIONS) } == true -> "default"
        else -> "denied"
    }

    @SuppressLint("MissingPermission")
    fun post(body: String, computer: ShellComputer) {
        val notice = PageNotice.parse(body) ?: return
        if (!manager.areNotificationsEnabled()) return
        channels()
        val open = RoveWidgets.openIntent(context, PageOpen.EXTRA_TASK, notice.task).putExtra(PageOpen.EXTRA_COMPUTER, KeptModWidget.key(computer))
        val tap = PendingIntent.getActivity(context, notice.tag.hashCode(), open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        manager.notify(
            notice.tag, ID,
            NotificationCompat.Builder(context, if (notice.urgent) NEEDS else DONE)
                .setSmallIcon(R.drawable.ic_notification)
                .setColor(ACCENT)
                .setContentTitle(notice.session)
                .setContentText(notice.body)
                .setSubText(computer.display)
                .setCategory(if (notice.urgent) NotificationCompat.CATEGORY_MESSAGE else NotificationCompat.CATEGORY_STATUS)
                .setPriority(if (notice.urgent) NotificationCompat.PRIORITY_HIGH else NotificationCompat.PRIORITY_DEFAULT)
                .setWhen(System.currentTimeMillis())
                .setShowWhen(true)
                .setContentIntent(tap)
                .setAutoCancel(true)
                .build(),
        )
    }

    fun close(tag: String) = manager.cancel(tag, ID)

    /** The person is back in the app, where the Inbox says the same. */
    fun clear() = manager.activeNotifications.filter { it.id == ID }.forEach { manager.cancel(it.tag, ID) }

    private fun channels() = manager.createNotificationChannelsCompat(
        listOf(
            NotificationChannelCompat.Builder(NEEDS, NotificationManagerCompat.IMPORTANCE_HIGH).setName(context.getString(R.string.shell_notices_needs))
                .setDescription(context.getString(R.string.shell_notices_needs_about)).build(),
            NotificationChannelCompat.Builder(DONE, NotificationManagerCompat.IMPORTANCE_DEFAULT).setName(context.getString(R.string.shell_notices_done))
                .setDescription(context.getString(R.string.shell_notices_done_about)).build(),
        ),
    )

    private companion object {
        const val ID = 0x726f7665
        const val NEEDS = "needs_you"
        const val DONE = "finished"
        const val ACCENT = 0xFFC46B48.toInt()
    }
}
