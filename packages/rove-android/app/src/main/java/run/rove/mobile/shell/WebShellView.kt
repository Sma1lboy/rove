package run.rove.mobile.shell

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.os.Message
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.PredictiveBackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import run.rove.mobile.ui.Rove
import run.rove.mobile.ui.ShellTheme
import java.io.ByteArrayInputStream
import kotlin.math.abs

/**
 * rove-web, full screen. The page owns layout, safe areas, the soft keyboard (`viewport.ts`) and navigation;
 * this view keeps browser habits out of the way and wires native shell channels, hold-to-talk audio permission,
 * downloads, and Android back.
 */
@SuppressLint("SetJavaScriptEnabled", "ClickableViewAccessibility")
@Composable
fun WebShellView(
    computer: ShellComputer,
    reloadToken: Int,
    isDemo: Boolean = false,
    dark: Boolean = isSystemInDarkTheme(),
    modifier: Modifier = Modifier,
    onFail: (String?) -> Unit,
    onSwitch: () -> Unit,
    onPageColor: (Color) -> Unit = {},
    onEdges: (Pair<Color, Color>?) -> Unit = {},
    onLoaded: () -> Unit = {},
    onHost: (String) -> Unit = {},
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val paperArgb = Rove.c.paper.toArgb()

    val currentComputer by rememberUpdatedState(computer)
    val currentOnFail by rememberUpdatedState(onFail)
    val currentOnSwitch by rememberUpdatedState(onSwitch)
    val currentOnPageColor by rememberUpdatedState(onPageColor)
    val currentOnEdges by rememberUpdatedState(onEdges)
    val currentOnLoaded by rememberUpdatedState(onLoaded)
    val currentOnHost by rememberUpdatedState(onHost)

    var canGoBack by remember { mutableStateOf(false) }
    var pendingMic by remember { mutableStateOf<((Boolean) -> Unit)?>(null) }
    var pendingFileCallback by remember { mutableStateOf<ValueCallback<Array<Uri>>?>(null) }

    val micLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        val answer = pendingMic
        pendingMic = null
        answer?.invoke(granted)
    }
    var pendingNotices by remember { mutableStateOf<(() -> Unit)?>(null) }
    val noticesLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
        val answer = pendingNotices
        pendingNotices = null
        answer?.invoke()
    }
    fun askNotices(answer: () -> Unit) {
        if (Build.VERSION.SDK_INT < 33 || pendingNotices != null) return answer()
        pendingNotices = answer
        noticesLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
    }
    fun allowMic(answer: (Boolean) -> Unit) {
        pendingMic?.invoke(false)
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) return answer(true)
        pendingMic = answer
        micLauncher.launch(Manifest.permission.RECORD_AUDIO)
    }

    val fileChooserLauncher = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { res ->
        val cb = pendingFileCallback
        pendingFileCallback = null
        if (cb != null) {
            cb.onReceiveValue(pickedFiles(res.resultCode, res.data))
        }
    }

    // ponytail: the callback lives in composition; a process death while the camera is open drops that one photo.
    var pendingCapture by remember { mutableStateOf<Uri?>(null) }
    val captureLauncher = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { saved ->
        val cb = pendingFileCallback
        val photo = pendingCapture
        pendingFileCallback = null
        pendingCapture = null
        cb?.onReceiveValue(if (saved && photo != null) arrayOf(photo) else null)
    }
    fun capture() {
        val photo = runCatching { ShellDownloads.newCapture(context) }.getOrNull()
        pendingCapture = photo
        if (photo == null || runCatching { captureLauncher.launch(photo) }.isFailure) {
            pendingFileCallback?.onReceiveValue(null)
            pendingFileCallback = null
            pendingCapture = null
        }
    }
    var pendingPicker by remember { mutableStateOf<Intent?>(null) }
    fun pick(intent: Intent): Boolean = runCatching { fileChooserLauncher.launch(intent) }.isSuccess.also { launched ->
        if (!launched) {
            pendingFileCallback?.onReceiveValue(null)
            pendingFileCallback = null
        }
    }
    val cameraLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        val picker = pendingPicker
        pendingPicker = null
        if (granted) capture() else if (picker != null) pick(picker)
    }

    val relayHtml = remember(context) { RelayShell.loadHtml(context) }
    val demoLoader = remember(context) { DemoWeb.assetLoader(context) }
    val startScript = remember(context) { shellStartScript(context) }
    val state = remember(isDemo, computer.url) { ShellWebState() }
    var pageCanGoBack by remember { mutableStateOf(false) }
    val open = rememberPageOpen()
    val shownPage = remember { mutableStateOf<WebView?>(null) }
    val extras = remember(context) { PageExtras(context, scope) { shownPage.value } }
    var pageArgb by remember { mutableIntStateOf(paperArgb) }

    // A page per link, never one page sent from link to link: two computers on one relay differ only after the `#`, and
    // WebView takes that for a jump inside the page it already shows, so the old computer stayed on screen.
    // Not keyed on computer.name: learning the host name must not reload the page.
    val (webView, host) = remember(isDemo, computer.url, reloadToken) {
        if ((context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true)
        }
        val view = WebView(context)
        fun shellWord(ask: String, body: String) {
            when (ask) {
                "haptic" -> performShellHaptic(view, body)
                "theme" -> parseCssColor(body)?.let { argb ->
                    pageArgb = argb
                    view.setBackgroundColor(argb)
                    currentOnPageColor(Color(argb))
                }
                else -> if (body == "computers") currentOnSwitch() else if (body.startsWith("host:")) currentOnHost(body.removePrefix("host:"))
            }
        }
        val host = PageHost(view, scope, { currentComputer }, ::allowMic, ::askNotices, ::shellWord, onBack = { pageCanGoBack = it }, onEdges = { currentOnEdges(it?.run { Color(first) to Color(second) }) }, onReady = { open.ready(view) }, extras)
        host.attach()
        view.apply {
            layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            setBackgroundColor(paperArgb)
            overScrollMode = View.OVER_SCROLL_NEVER
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                mediaPlaybackRequiresUserGesture = false
                useWideViewPort = true
                loadWithOverviewMode = false
                setSupportZoom(false)
                builtInZoomControls = false
                displayZoomControls = false
                allowFileAccess = false
                allowContentAccess = false
                setSupportMultipleWindows(true)
                javaScriptCanOpenWindowsAutomatically = true
                blockNetworkLoads = isDemo
                mixedContentMode = if (isDemo) WebSettings.MIXED_CONTENT_NEVER_ALLOW else WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
                userAgentString = "$userAgentString ${roveAppUserAgent(context)}"
            }
            val wv = this
            CookieManager.getInstance().apply {
                setAcceptCookie(true)
                setAcceptThirdPartyCookies(wv, !isDemo)
            }
            if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
                WebViewCompat.addDocumentStartJavaScript(this, startScript, setOf("*"))
            }
            if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
                addJavascriptInterface(object {
                    @JavascriptInterface
                    fun post(ask: String, body: String) {
                        wv.post { shellWord(ask, body) }
                    }
                }, "_roveShell")
            }

            setDownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
                scope.launch {
                    val file = when {
                        url.startsWith("data:") -> extras.files.read(PageFile(url = url), "rove-export")
                        URLUtil.isNetworkUrl(url) ->
                            ShellDownloads.fetch(url, userAgent, CookieManager.getInstance().getCookie(url), contentDisposition, mimeType)
                        else -> null
                    }
                    file?.let { extras.saved(it, picture = false) }
                }
            }

            setOnTouchListener(TwoFingerHoldListener(context) {
                performShellHaptic(this, "medium")
                currentOnSwitch()
            })

            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                    if (isDemo) {
                        return demoLoader.shouldInterceptRequest(request.url)
                            ?: WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", emptyMap(), ByteArrayInputStream(byteArrayOf()))
                    }
                    if (request.isForMainFrame && state.interceptRelayOnce && relayHtml != null &&
                        ShellLink.sameOrigin(request.url.toString(), currentComputer.origin)
                    ) {
                        state.interceptRelayOnce = false
                        return WebResourceResponse(
                            "text/html",
                            "UTF-8",
                            200,
                            "OK",
                            mapOf("Cache-Control" to "no-store"),
                            ByteArrayInputStream(relayHtml.toByteArray(Charsets.UTF_8)),
                        )
                    }
                    return null
                }

                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    if (!request.isForMainFrame) return false
                    val url = request.url.toString()
                    val scheme = request.url.scheme?.lowercase().orEmpty()
                    if (scheme == "http" || scheme == "https") {
                        if (!ShellLink.sameOrigin(url, currentComputer.origin)) {
                            openExternalUrl(context, request.url, pageArgb)
                            return true
                        }
                        return false
                    }
                    if (scheme in setOf("blob", "data", "about", "javascript")) return false
                    openExternalUrl(context, request.url)
                    return true
                }

                override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
                    state.mainFrameFailed = false
                }

                override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                    if (!request.isForMainFrame || isDemo) return
                    state.mainFrameFailed = true
                    // WebView's own error page spells out the link with its token; TalkBack would read it under the shell's screen.
                    view.visibility = View.INVISIBLE
                    val now = System.currentTimeMillis()
                    val since = state.failingSince ?: now.also { state.failingSince = it }
                    val msg = error.description?.toString()?.takeIf { it.isNotBlank() } ?: "Unable to connect"
                    if (now - since >= FAIL_GRACE_MS) {
                        currentOnFail(msg)
                        return
                    }
                    val targetUrl = currentComputer.url
                    state.cancelRetry()
                    val retry = Runnable {
                        if (currentComputer.url == targetUrl) view.loadUrl(targetUrl)
                    }
                    state.pendingRetry = retry
                    state.handler.postDelayed(retry, RETRY_DELAY_MS)
                }

                override fun onPageFinished(view: WebView, url: String?) {
                    view.evaluateJavascript(startScript, null)
                    canGoBack = view.canGoBack()
                    CookieManager.getInstance().flush()
                    if (!state.mainFrameFailed) {
                        state.failingSince = null
                        view.visibility = View.VISIBLE
                        currentOnLoaded()
                    }
                }

                override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) {
                    canGoBack = view.canGoBack()
                }

                override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                    view.post { view.loadUrl(currentComputer.url) }
                    return true
                }
            }

            webChromeClient = object : WebChromeClient() {
                override fun onPermissionRequest(request: PermissionRequest) {
                    val audio = PermissionRequest.RESOURCE_AUDIO_CAPTURE
                    val wantsAudio = audio in request.resources
                    val sameHome = ShellLink.sameOrigin(request.origin.toString(), currentComputer.origin)
                    if (!wantsAudio || !sameHome) {
                        request.deny()
                        return
                    }
                    allowMic { granted -> if (granted) request.grant(arrayOf(audio)) else request.deny() }
                }

                override fun onPermissionRequestCanceled(request: PermissionRequest) {
                    pendingMic = null
                }

                override fun onCreateWindow(
                    view: WebView,
                    isDialog: Boolean,
                    isUserGesture: Boolean,
                    resultMsg: Message?,
                ): Boolean {
                    val transport = resultMsg?.obj as? WebView.WebViewTransport ?: return false
                    val popup = WebView(context)
                    popup.webViewClient = object : WebViewClient() {
                        override fun shouldOverrideUrlLoading(popupView: WebView, request: WebResourceRequest): Boolean {
                            val target = request.url.toString()
                            if (ShellLink.sameOrigin(target, currentComputer.origin)) view.loadUrl(target)
                            else openExternalUrl(context, request.url, pageArgb)
                            popupView.destroy()
                            return true
                        }
                    }
                    transport.webView = popup
                    resultMsg.sendToTarget()
                    return true
                }

                override fun onShowFileChooser(
                    webView: WebView,
                    filePathCallback: ValueCallback<Array<Uri>>,
                    fileChooserParams: FileChooserParams,
                ): Boolean {
                    pendingFileCallback?.onReceiveValue(null)
                    pendingFileCallback = filePathCallback
                    val many = fileChooserParams.mode == FileChooserParams.MODE_OPEN_MULTIPLE
                    val intent = fileIntent(context, fileChooserParams.acceptTypes.orEmpty().toList(), many)
                    // `<input capture>` is the page asking for the camera, not for a file it already has.
                    // Without the permission the picker is what is left.
                    if (fileChooserParams.isCaptureEnabled && context.packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)) {
                        if (ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                            capture()
                        } else {
                            pendingPicker = intent
                            cameraLauncher.launch(Manifest.permission.CAMERA)
                        }
                        return true
                    }
                    pick(intent)
                    return true
                }
            }
        }
        view to host
    }

    LaunchedEffect(webView) {
        shownPage.value = webView
        open.loading()
        currentOnEdges(null)
        // Until the page says otherwise; one that cannot (an old WebView) keeps Back inside the app.
        pageCanGoBack = !WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)
        state.cancelRetry()
        state.mainFrameFailed = false
        state.interceptRelayOnce = !isDemo && computer.isRelay && reloadToken == 0 && relayHtml != null
        currentOnFail(null)
        webView.loadUrl(computer.url)
    }

    DisposableEffect(webView) {
        onDispose {
            state.cancelRetry()
            pendingMic?.invoke(false)
            pendingMic = null
            host.stop()
            pendingFileCallback?.onReceiveValue(null)
            pendingFileCallback = null
            webView.removeJavascriptInterface("_roveShell")
            webView.stopLoading()
            webView.destroy()
        }
    }

    LifecycleResumeEffect(host) {
        host.clearNotices()
        onPauseOrDispose {}
    }

    // Off while the page has nowhere to go back to: the gesture is then the system's, with its preview of the Home screen.
    PredictiveBackHandler(enabled = pageCanGoBack || canGoBack) { gesture ->
        val density = context.resources.displayMetrics.density
        try {
            var from = Float.NaN
            gesture.collect { at ->
                if (from.isNaN()) from = at.touchX
                webView.evaluateJavascript("window.__roveBack?.move(${abs(at.touchX - from) / density})", null)
            }
            webView.evaluateJavascript("window.__roveBack?.go() ?? false") { handled ->
                if (handled == "true") return@evaluateJavascript
                if (webView.canGoBack()) webView.goBack() else (context as? Activity)?.moveTaskToBack(true)
            }
        } catch (stopped: CancellationException) {
            webView.evaluateJavascript("window.__roveBack?.cancel()", null)
            throw stopped
        }
    }

    // WebView < 139 reports 0 for system-bar env(safe-area-inset-*); consuming safeDrawing here keeps
    // content clear of status/nav bars, cutouts and IME across all WebView versions while the parent fills
    // edge-to-edge with the page's theme-color. Demo mode omits Top because ShellDemoStrip already owns it.
    val insets = if (isDemo) {
        WindowInsets.safeDrawing.only(WindowInsetsSides.Horizontal + WindowInsetsSides.Bottom)
    } else {
        WindowInsets.safeDrawing
    }
    Box(modifier.fillMaxSize()) {
        key(webView) { AndroidView(factory = { webView }, modifier = Modifier.fillMaxSize().windowInsetsPadding(insets)) }
        ShellTheme(dark) { PageExtrasOverlay(extras) }
    }
}
