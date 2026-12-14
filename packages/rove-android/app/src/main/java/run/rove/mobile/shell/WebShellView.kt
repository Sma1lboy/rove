package run.rove.mobile.shell

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.Uri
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
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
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
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import run.rove.mobile.ui.Rove
import java.io.ByteArrayInputStream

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
    modifier: Modifier = Modifier,
    onFail: (String?) -> Unit,
    onSwitch: () -> Unit,
    onPageColor: (Color) -> Unit = {},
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
    val currentOnLoaded by rememberUpdatedState(onLoaded)
    val currentOnHost by rememberUpdatedState(onHost)

    var canGoBack by remember { mutableStateOf(false) }
    var pendingAudio by remember { mutableStateOf<PermissionRequest?>(null) }
    var pendingFileCallback by remember { mutableStateOf<ValueCallback<Array<Uri>>?>(null) }

    val micLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        val req = pendingAudio
        pendingAudio = null
        if (req != null) {
            if (granted) req.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) else req.deny()
        }
    }

    val fileChooserLauncher = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { res ->
        val cb = pendingFileCallback
        pendingFileCallback = null
        if (cb != null) {
            val uris = WebChromeClient.FileChooserParams.parseResult(res.resultCode, res.data)
            cb.onReceiveValue(uris)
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
    val state = remember { ShellWebState() }

    val webView = remember(isDemo) {
        if ((context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true)
        }
        WebView(context).apply {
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
            if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
                WebViewCompat.addWebMessageListener(this, "_roveClipboard", setOf("*")) { _, message, origin, isMainFrame, _ ->
                    // Only the page itself: the browser panel's frames are other people's sites.
                    if (!isMainFrame || message.type != WebMessageCompat.TYPE_STRING || !ShellLink.sameOrigin(origin.toString(), currentComputer.origin)) {
                        return@addWebMessageListener
                    }
                    val text = message.data ?: return@addWebMessageListener
                    runCatching {
                        context.getSystemService(ClipboardManager::class.java)?.setPrimaryClip(ClipData.newPlainText("Rove", text))
                    }
                }
            }
            if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
                WebViewCompat.addDocumentStartJavaScript(this, SHELL_SHIM_SCRIPT, setOf("*"))
            }
            addJavascriptInterface(object {
                @JavascriptInterface
                fun postShell(body: String) {
                    post {
                        if (body == "computers") currentOnSwitch()
                        else if (body.startsWith("host:")) currentOnHost(body.removePrefix("host:"))
                    }
                }

                @JavascriptInterface
                fun postHaptic(kind: String) {
                    post { performShellHaptic(wv, kind) }
                }

                @JavascriptInterface
                fun postThemeColor(cssColor: String) {
                    val argb = parseCssColor(cssColor) ?: return
                    post {
                        setBackgroundColor(argb)
                        currentOnPageColor(Color(argb))
                    }
                }

                @JavascriptInterface
                fun saveDownload(dataUrl: String, mimeType: String, filename: String) {
                    post { ShellDownloads.shareDataUrl(context, dataUrl, mimeType, filename) }
                }
            }, "_roveShell")

            setDownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
                val guessed = URLUtil.guessFileName(url, contentDisposition, mimeType)
                when {
                    url.startsWith("blob:") -> evaluateJavascript(ShellDownloads.blobFetchScript(url, mimeType, guessed), null)
                    url.startsWith("data:") -> ShellDownloads.shareDataUrl(context, url, mimeType.orEmpty(), guessed)
                    url.startsWith("http://") || url.startsWith("https://") -> {
                        val cookie = CookieManager.getInstance().getCookie(url)
                        ShellDownloads.downloadHttp(scope, context, url, userAgent, cookie, contentDisposition, mimeType)
                    }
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
                            openExternalUrl(context, request.url)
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
                    view.evaluateJavascript(SHELL_SHIM_SCRIPT, null)
                    canGoBack = view.canGoBack()
                    CookieManager.getInstance().flush()
                    if (!state.mainFrameFailed) {
                        state.failingSince = null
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
                    if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                        request.grant(arrayOf(audio))
                    } else {
                        pendingAudio?.deny()
                        pendingAudio = request
                        micLauncher.launch(Manifest.permission.RECORD_AUDIO)
                    }
                }

                override fun onPermissionRequestCanceled(request: PermissionRequest) {
                    if (pendingAudio == request) pendingAudio = null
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
                            when {
                                target.startsWith("blob:") -> {
                                    view.evaluateJavascript(ShellDownloads.blobFetchScript(target, "application/pdf", ""), null)
                                }
                                ShellLink.sameOrigin(target, currentComputer.origin) -> view.loadUrl(target)
                                else -> openExternalUrl(context, request.url)
                            }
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
                    val intent = runCatching { fileChooserParams.createIntent() }.getOrElse {
                        Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
                    }
                    // `<input capture>` is the page asking for the camera; WebView's own intent only ever picks a file.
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
    }

    // Keyed on link + reloadToken, never on computer.name: learning the host name must not reload the page.
    LaunchedEffect(webView, computer.url, reloadToken, isDemo) {
        if (state.lastLoadedUrl != computer.url) {
            state.failingSince = null
            state.lastLoadedUrl = computer.url
        }
        state.cancelRetry()
        state.mainFrameFailed = false
        state.interceptRelayOnce = !isDemo && computer.isRelay && reloadToken == 0 && relayHtml != null
        currentOnFail(null)
        webView.loadUrl(computer.url)
    }

    DisposableEffect(webView) {
        onDispose {
            state.cancelRetry()
            pendingAudio?.deny()
            pendingAudio = null
            pendingFileCallback?.onReceiveValue(null)
            pendingFileCallback = null
            webView.removeJavascriptInterface("_roveShell")
            webView.stopLoading()
            webView.destroy()
        }
    }

    // ponytail: always claims Back, so leaving from the first screen has no predictive preview; have the page report whether it can go back if that matters.
    BackHandler {
        webView.evaluateJavascript(SHELL_BACK_SCRIPT) { handled ->
            if (handled == "true") return@evaluateJavascript
            if (webView.canGoBack()) webView.goBack() else (context as? Activity)?.moveTaskToBack(true)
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
    AndroidView(
        factory = { webView },
        modifier = modifier.fillMaxSize().windowInsetsPadding(insets),
    )
}
