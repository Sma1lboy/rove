package run.rove.mobile.shell

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import androidx.core.content.pm.PackageInfoCompat
import java.security.MessageDigest
import kotlin.math.hypot

internal const val FAIL_GRACE_MS = 8_000L
internal const val RETRY_DELAY_MS = 1_000L
private const val TWO_FINGER_HOLD_MS = 800L

/**
 * Injected at document start (bypassing CSP) so rove-web and relay-shell see the same shell and haptic
 * message channels they expect on iOS, plus a `<meta name="theme-color">` observer and viewport-fit=cover.
 */
internal val SHELL_SHIM_SCRIPT = """
(function() {
  if (window.__roveAndroidShell) return;
  window.__roveAndroidShell = true;
  var bridge = window._roveShell;
  if (bridge) {
    window.webkit = window.webkit || {};
    window.webkit.messageHandlers = window.webkit.messageHandlers || {};
    window.webkit.messageHandlers.shell = {
      postMessage: function(body) { bridge.postShell(String(body)); }
    };
    window.webkit.messageHandlers.haptic = {
      postMessage: function(kind) { bridge.postHaptic(String(kind)); }
    };
  }
  // A LAN http:// page is no secure context, so WebView leaves out navigator.clipboard and every Copy throws.
  // read (terminal paste) stays out.
  if (!navigator.clipboard && window.top === window) {
    Object.defineProperty(navigator, 'clipboard', { value: {
      writeText: function(text) {
        if (!window._roveClipboard) return Promise.reject(new Error('clipboard unavailable'));
        window._roveClipboard.postMessage(String(text));
        return Promise.resolve();
      }
    } });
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
      if (t && t.content && bridge) bridge.postThemeColor(t.content);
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

/**
 * Android Back, answered by the page: rove-web keeps no browser history, so the shell presses what the page itself
 * offers. Every back and close button of the phone layout is a rove-ui `NavButton` marked `data-nav`; the one on top
 * is pressed, else an open sheet gets the Escape it closes on. `false` means the page has nowhere to go back to.
 */
internal val SHELL_BACK_SCRIPT = """
(function () {
  var marks = document.querySelectorAll('[data-nav="back"],[data-nav="close"]');
  for (var i = marks.length - 1; i >= 0; i--) {
    var b = marks[i], r = b.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    var hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (hit && (hit === b || b.contains(hit))) { b.click(); return true; }
  }
  var open = document.querySelectorAll('dialog[open]');
  if (open.length) {
    open[open.length - 1].dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, cancelable: true }));
    return true;
  }
  return false;
})()
""".trimIndent()

internal class ShellWebState {
    val handler = Handler(Looper.getMainLooper())
    var failingSince: Long? = null
    var mainFrameFailed: Boolean = false
    var interceptRelayOnce: Boolean = false
    var lastLoadedUrl: String? = null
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

internal fun openExternalUrl(context: Context, uri: Uri) {
    val intent = Intent(Intent.ACTION_VIEW, uri).apply {
        if (context !is Activity) addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
    runCatching { context.startActivity(intent) }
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
