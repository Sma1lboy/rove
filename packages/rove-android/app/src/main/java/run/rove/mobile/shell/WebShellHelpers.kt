package run.rove.mobile.shell

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.webkit.MimeTypeMap
import android.widget.Toast
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts.PickMultipleVisualMedia
import androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia
import androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia.ImageAndVideo
import androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia.ImageOnly
import androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia.VideoOnly
import androidx.core.content.pm.PackageInfoCompat
import androidx.core.graphics.ColorUtils
import run.rove.mobile.R
import java.security.MessageDigest
import kotlin.math.hypot

internal const val FAIL_GRACE_MS = 8_000L
internal const val RETRY_DELAY_MS = 1_000L
private const val TWO_FINGER_HOLD_MS = 800L

/**
 * Injected at document start (bypassing CSP) so rove-web and relay-shell see the same shell and haptic
 * message channels they expect on iOS, plus a `<meta name="theme-color">` observer and viewport-fit=cover.
 * The top page only: the script also runs in frames, where a site open in the Browser panel would colour the system bars.
 * It speaks through `_roveHost`, which `PageHost` answers for the computer's own page alone; `_roveShell`, an object every
 * frame can call, let such a site rename the computer or open the Computers list, and is left to a WebView too old for the other.
 */
internal val SHELL_SHIM_SCRIPT = """
(function() {
  if (window.top !== window || window.__roveAndroidShell) return;
  window.__roveAndroidShell = true;
  var host = window._roveHost;
  var old = window._roveShell;
  var tell = host ? function(ask, body) { host.postMessage(JSON.stringify({ ask: ask, body: String(body) })); }
    : old ? function(ask, body) { old.post(ask, String(body)); } : null;
  if (tell) {
    window.webkit = window.webkit || {};
    window.webkit.messageHandlers = window.webkit.messageHandlers || {};
    window.webkit.messageHandlers.shell = {
      postMessage: function(body) { tell('shell', body); }
    };
    window.webkit.messageHandlers.haptic = {
      postMessage: function(kind) { tell('haptic', kind); }
    };
  }
  function initDom() {
    var m = document.querySelector('meta[name=viewport]');
    if (m) {
      if (m.content.indexOf('viewport-fit=cover') === -1) m.content += ', viewport-fit=cover';
      if (m.content.indexOf('maximum-scale=') === -1) m.content += ', maximum-scale=1';
      if (m.content.indexOf('user-scalable=') === -1) m.content += ', user-scalable=no';
    }
    function postTheme() {
      var t = document.querySelector('meta[name=theme-color]');
      // The sign-in page names no colour: its own background then, or the bars stay light around a dark page.
      var color = t && t.content || document.body && getComputedStyle(document.body).backgroundColor;
      if (color && tell) tell('theme', color);
    }
    if (document.head) {
      new MutationObserver(postTheme).observe(document.head, { subtree: true, childList: true, attributes: true });
      postTheme();
    }
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initDom, { once: true });
  } else {
    initDom();
  }
})();
""".trimIndent()

private val PAGE_SCRIPTS = listOf("page", "notify", "back", "edges", "files", "held", "pdf")

/**
 * The shim above, then `assets/shell/page.js`, which adds what a WebView leaves out (`PageHost` answers it):
 * - the `sessions:` and `widgets` channels that rove-web opens for a phone app (`ios-widget.ts`, `widget-feed.ts`);
 * - Escape to every open sheet when a widget's tap opens a session, which would otherwise open behind Settings. Escape
 *   goes up one page of Settings at a time, and the count stops a sheet that will not close;
 * - whether the page has anywhere to go back to, shown ways only: its first screen keeps a hidden close button;
 * - pasting a picture: no clipboard at all on a LAN `http://` page, and `read` refused on `https`;
 * - the microphone and audio worklets on a LAN `http://` page. The worklet runs behind a ScriptProcessorNode.
 *
 * Then `back.js` (Android Back, and the page following the gesture), `edges.js` (dims the system bars with the page), `files.js` (files the page made: its content policy
 * keeps `fetch` from reading a `blob:` address), `held.js` (the menu of a held picture or link) and `pdf.js` (draws a
 * PDF inside the iframe the page gives it).
 */
internal fun shellStartScript(context: Context): String =
    (listOf(SHELL_SHIM_SCRIPT) + PAGE_SCRIPTS.map { name -> context.assets.open("shell/$name.js").bufferedReader().use { it.readText() } }).joinToString("\n")

/**
 * What `<input type=file>` asks for, as one intent. `FileChooserParams.createIntent()` drops every type after the first,
 * so Photos offered no videos by name; photos and videos go to the system photo picker, anything else to the file picker.
 */
internal fun fileIntent(context: Context, accept: List<String>, multiple: Boolean): Intent {
    val types = accept.flatMap { it.split(",") }.map { it.trim().lowercase() }.filter { it.isNotEmpty() }
        .map { if (it.startsWith(".")) MimeTypeMap.getSingleton().getMimeTypeFromExtension(it.drop(1)) ?: "*/*" else it }
    val image = types.any { it.startsWith("image/") }
    val video = types.any { it.startsWith("video/") }
    if (types.isNotEmpty() && types.all { it.startsWith("image/") || it.startsWith("video/") }) {
        val kind = if (image && video) ImageAndVideo else if (video) VideoOnly else ImageOnly
        val request = PickVisualMediaRequest(kind)
        return if (multiple) PickMultipleVisualMedia().createIntent(context, request) else PickVisualMedia().createIntent(context, request)
    }
    return Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
        .setType(types.singleOrNull() ?: "*/*")
        .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multiple)
        .apply { if (types.size > 1) putExtra(Intent.EXTRA_MIME_TYPES, types.toTypedArray()) }
}

/** Every file a picker handed back: several come as clip data, which `FileChooserParams.parseResult` does not read. */
internal fun pickedFiles(resultCode: Int, data: Intent?): Array<Uri>? {
    if (resultCode != Activity.RESULT_OK || data == null) return null
    val clip = data.clipData
    val many = if (clip == null) emptyList() else (0 until clip.itemCount).mapNotNull { clip.getItemAt(it).uri }
    return many.ifEmpty { listOfNotNull(data.data) }.toTypedArray().takeIf { it.isNotEmpty() }
}

internal class ShellWebState {
    val handler = Handler(Looper.getMainLooper())
    var failingSince: Long? = null
    var mainFrameFailed: Boolean = false
    var interceptRelayOnce: Boolean = false
    var pendingRetry: Runnable? = null

    fun cancelRetry() {
        pendingRetry?.let(handler::removeCallbacks)
        pendingRetry = null
    }
}

internal class TwoFingerHoldListener(
    context: Context,
    private val onTriggered: () -> Unit,
) : View.OnTouchListener {
    private val handler = Handler(Looper.getMainLooper())
    private val slop = ViewConfiguration.get(context).scaledTouchSlop.toFloat()
    private var armed = false
    private var startX0 = 0f
    private var startY0 = 0f
    private var startX1 = 0f
    private var startY1 = 0f
    private val trigger = Runnable {
        if (armed) {
            armed = false
            onTriggered()
        }
    }

    @SuppressLint("ClickableViewAccessibility")
    override fun onTouch(v: View, event: MotionEvent): Boolean {
        when (event.actionMasked) {
            MotionEvent.ACTION_POINTER_DOWN -> {
                if (event.pointerCount == 2) {
                    armed = true
                    startX0 = event.getX(0)
                    startY0 = event.getY(0)
                    startX1 = event.getX(1)
                    startY1 = event.getY(1)
                    handler.removeCallbacks(trigger)
                    handler.postDelayed(trigger, TWO_FINGER_HOLD_MS)
                } else {
                    cancel()
                }
            }
            MotionEvent.ACTION_MOVE -> {
                if (armed && event.pointerCount == 2) {
                    val d0 = hypot(event.getX(0) - startX0, event.getY(0) - startY0)
                    val d1 = hypot(event.getX(1) - startX1, event.getY(1) - startY1)
                    if (d0 > slop || d1 > slop) cancel()
                } else if (armed) {
                    cancel()
                }
            }
            MotionEvent.ACTION_POINTER_UP, MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> cancel()
        }
        return false
    }

    private fun cancel() {
        if (armed) {
            armed = false
            handler.removeCallbacks(trigger)
        }
    }
}

internal fun performShellHaptic(view: View, kind: String) {
    val constant = when (kind) {
        "medium" -> HapticFeedbackConstants.CONTEXT_CLICK
        "success" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) HapticFeedbackConstants.CONFIRM else HapticFeedbackConstants.VIRTUAL_KEY
        "warning" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) HapticFeedbackConstants.REJECT else HapticFeedbackConstants.LONG_PRESS
        else -> HapticFeedbackConstants.CLOCK_TICK
    }
    view.performHapticFeedback(constant)
}

/**
 * A link off the computer's page: the app that claims it (GitHub, Maps) when there is one, else the browser as a Custom
 * Tab over Rove in the page's colour, so closing it is back in Rove. A browser with no Custom Tabs ignores the extras.
 */
internal fun openExternalUrl(context: Context, uri: Uri, page: Int? = null) {
    val intent = Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE).apply {
        if (uri.scheme?.lowercase() in setOf("http", "https")) {
            putExtras(Bundle().apply { putBinder("android.support.customtabs.extra.SESSION", null) })
            putExtra("android.support.customtabs.extra.TITLE_VISIBILITY", 1)
            putExtra("androidx.browser.customtabs.extra.SHARE_STATE", 1)
            page?.let {
                putExtra("android.support.customtabs.extra.TOOLBAR_COLOR", it)
                putExtra("androidx.browser.customtabs.extra.COLOR_SCHEME", if (ColorUtils.calculateLuminance(it) > 0.5) 1 else 2)
            }
        }
        if (context !is Activity) addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
    runCatching { context.startActivity(intent) }.onFailure { Toast.makeText(context, R.string.shell_link_no_app, Toast.LENGTH_SHORT).show() }
}

@SuppressLint("HardwareIds")
internal fun roveAppUserAgent(context: Context): String {
    val build = runCatching {
        val info = context.packageManager.getPackageInfo(context.packageName, 0)
        PackageInfoCompat.getLongVersionCode(info).toString()
    }.getOrDefault("0")
    val androidId = runCatching {
        Settings.Secure.getString(context.contentResolver, Settings.Secure.ANDROID_ID)
    }.getOrNull().orEmpty().ifBlank { "unknown" }
    val digest = MessageDigest.getInstance("SHA-256").digest(androidId.toByteArray(Charsets.UTF_8))
    val deviceId = digest.take(4).joinToString("") { "%02x".format(it) }
    return formatRoveAppAgent(build, Build.MODEL.orEmpty(), deviceId, Build.VERSION.RELEASE.orEmpty())
}
