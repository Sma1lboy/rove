package run.rove.mobile.shell

import android.app.Activity
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.core.graphics.ColorUtils
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import run.rove.mobile.ui.Rove
import run.rove.mobile.ui.ShellTheme
import java.net.HttpURLConnection
import java.net.URL

private const val ASK_AGAIN_MS = 3_000L
private const val ASK_TIMEOUT_MS = 5_000

/**
 * Top-level shell container mirroring iOS `ShellRoot.swift`:
 * shows the paired computer's `rove --web` page full screen, a native retry screen when unreachable,
 * an offline bundled demo mode, or the native pairing screen.
 */
@Composable
fun ShellRoot(
    model: ShellModel,
    pairingText: String,
    pairingError: ShellLinkError?,
    onPairingText: (String) -> Unit,
    onPairingError: (ShellLinkError?) -> Unit,
    onScan: () -> Unit,
    onNativeDemoFallback: () -> Unit,
    initialDemo: Boolean = false,
) {
    val context = LocalContext.current
    val computers by model.computers.collectAsStateWithLifecycle()
    val current = computers.firstOrNull()

    var failure by remember { mutableStateOf<String?>(null) }
    var reloadToken by remember { mutableIntStateOf(0) }
    var switching by remember { mutableStateOf(false) }
    var demo by remember { mutableStateOf(initialDemo) }
    var pageColor by remember { mutableStateOf<Color?>(null) }
    var lastLoadedMs by remember { mutableStateOf<Long?>(null) }
    var loaded by remember(current?.url, reloadToken) { mutableStateOf(false) }
    var failedAtMs by remember { mutableStateOf<Long?>(null) }

    val demoBundled = remember(context) { DemoWeb.isBundled(context) }

    LaunchedEffect(current?.url) {
        if (current != null) demo = false else switching = false
        failure = null
        failedAtMs = null
        pageColor = null
    }
    LaunchedEffect(initialDemo) { if (initialDemo && current == null) demo = true }

    val lifecycle = LocalLifecycleOwner.current
    LaunchedEffect(lifecycle, failure != null, current?.origin) {
        if (failure == null || current == null) return@LaunchedEffect
        lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            do delay(ASK_AGAIN_MS) while (!answers(current.origin))
            reloadToken += 1
        }
    }

    val effectiveBg = when {
        current != null && failure == null && loaded -> pageColor ?: Rove.c.paper
        demo -> pageColor ?: Rove.c.paper
        else -> Rove.c.paper
    }

    val view = LocalView.current
    SideEffect {
        val window = (view.context as? Activity)?.window ?: return@SideEffect
        val light = ColorUtils.calculateLuminance(effectiveBg.toArgb()) > 0.5
        WindowInsetsControllerCompat(window, view).apply {
            isAppearanceLightStatusBars = light
            isAppearanceLightNavigationBars = light
        }
    }

    val errorMessage = pairingError?.let { shellLinkErrorText(it) }
    val relay = PairCode.relay(current)
    val pageDark = pageColor?.let { ColorUtils.calculateLuminance(it.toArgb()) <= 0.5 } ?: isSystemInDarkTheme()

    fun tryPair(link: String): Boolean = try {
        model.pair(link)
        onPairingText("")
        onPairingError(null)
        true
    } catch (e: ShellLinkException) {
        onPairingError(e.error)
        false
    }

    fun paired(link: String, name: String?) {
        if (tryPair(link) && name != null) model.name(name)
    }

    Box(Modifier.fillMaxSize().background(effectiveBg)) {
        when {
            current != null -> {
                WebShellView(
                    computer = current,
                    reloadToken = reloadToken,
                    isDemo = false,
                    onFail = { msg ->
                        if (failure == null && msg != null) failedAtMs = System.currentTimeMillis()
                        failure = msg
                    },
                    onSwitch = { switching = true },
                    onPageColor = { pageColor = it },
                    onLoaded = {
                        loaded = true
                        lastLoadedMs = System.currentTimeMillis()
                    },
                    onHost = { model.name(it) },
                )
                AnimatedVisibility(!loaded && failure == null, enter = EnterTransition.None, exit = fadeOut()) {
                    ShellConnectingScreen(current) { switching = true }
                }
                ShellTheme(dark = if (failure == null && loaded) pageDark else isSystemInDarkTheme()) {
                    failure?.let { msg ->
                        ShellFailedScreen(
                            computer = current,
                            message = msg,
                            failedAtMs = failedAtMs,
                            lastLoadedMs = lastLoadedMs,
                            onRetry = { reloadToken += 1 },
                            onComputers = { switching = true },
                        )
                    }
                    if (switching) {
                        ComputersSheet(
                            computers = computers,
                            current = current,
                            relay = relay,
                            addingText = pairingText,
                            addingError = errorMessage,
                            onAddingText = {
                                onPairingText(it)
                                onPairingError(null)
                            },
                            onSelect = { model.use(it) },
                            onForget = { model.forget(it) },
                            onPair = ::tryPair,
                            onPaired = ::paired,
                            onScan = onScan,
                            onDismiss = { switching = false },
                        )
                    }
                }
            }
            demo && demoBundled -> {
                Column(Modifier.fillMaxSize()) {
                    ShellDemoStrip(fill = pageColor) {
                        demo = false
                        pageColor = null
                    }
                    WebShellView(
                        computer = DemoWeb.computer,
                        reloadToken = 0,
                        isDemo = true,
                        modifier = Modifier.weight(1f),
                        onFail = {},
                        onSwitch = {},
                        onPageColor = { pageColor = it },
                    )
                }
            }
            else -> {
                ShellPairingScreen(
                    text = pairingText,
                    error = errorMessage,
                    relay = relay,
                    onPaired = ::paired,
                    onText = {
                        onPairingText(it)
                        onPairingError(null)
                    },
                    onScan = onScan,
                    onConnect = { tryPair(it) },
                    onDemo = {
                        if (demoBundled) demo = true else onNativeDemoFallback()
                    },
                )
            }
        }
    }
}

/** Any answer will do, an error page too: the page itself says what is wrong from there. The address only, no token. */
internal suspend fun answers(origin: String): Boolean = withContext(Dispatchers.IO) {
    runCatching {
        val ask = URL(origin).openConnection() as HttpURLConnection
        ask.requestMethod = "HEAD"
        ask.connectTimeout = ASK_TIMEOUT_MS
        ask.readTimeout = ASK_TIMEOUT_MS
        ask.useCaches = false
        try { ask.responseCode > 0 } finally { ask.disconnect() }
    }.getOrDefault(false)
}
