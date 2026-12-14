package run.rove.mobile.shell

import android.annotation.SuppressLint
import android.graphics.Bitmap
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import kotlinx.serialization.Serializable
import run.rove.mobile.R
import run.rove.mobile.data.wireJson
import run.rove.mobile.ui.Rove
import java.io.ByteArrayInputStream
import java.net.URI
import java.net.URLEncoder

/** What the relay's loader page says while it claims a code: its status line, the code to compare, or the paired computer. */
@Serializable
data class PairPage(
    val text: String = "",
    val error: Boolean = false,
    val verify: String = "",
    val form: Boolean = false,
    val busy: Boolean = false,
    val server: String? = null,
    val code: String? = null,
    val token: String? = null,
    val name: String? = null,
)

/**
 * Pairing by the 8-character code a computer shows (Connectors › Show code), approved on that computer.
 * The claim runs over the relay's encrypted tunnel, which the relay's loader page already speaks, so the
 * native form drives that page's own form in an unseen WebView and mirrors what it reports.
 */
object PairCode {
    const val HOSTED_RELAY = "https://relay.sma1lboy.me"
    const val LENGTH = 8

    /** What [SCRIPT] depends on in the loader page; a test holds rove-web's source to it. */
    val PAGE_CONTRACT = listOf(
        "rove.bridge.token", "rove.relay", "rove.relay.computers",
        "relay-pair", "relay-code", "relay-pair-go", "relay-status", "relay-verify",
    )

    /** The relay the open computer came through, else the hosted one, as rove-web's Computers dialog picks. */
    fun relay(current: ShellComputer?): String =
        current?.takeIf { it.isRelay }?.origin?.takeIf { it.startsWith("http") } ?: HOSTED_RELAY

    fun typed(raw: String): String = raw.uppercase().filter { it in '0'..'9' || it in 'A'..'Z' }.take(LENGTH)

    fun shown(raw: String): String = typed(raw).let { if (it.length > 4) "${it.take(4)}-${it.drop(4)}" else it }

    /** The relay link [ShellLink] parses, from the computer the loader page was approved for. */
    fun link(page: PairPage): String? {
        val server = page.server ?: return null
        val code = page.code?.takeIf { it.isNotEmpty() } ?: return null
        val token = page.token?.takeIf { it.isNotEmpty() } ?: return null
        val uri = runCatching { URI(server) }.getOrNull() ?: return null
        val scheme = uri.scheme?.lowercase()
        val host = uri.host
        if (scheme !in setOf("http", "https") || host.isNullOrEmpty()) return null
        val port = if (uri.port >= 0) ":${uri.port}" else ""
        fun enc(s: String) = URLEncoder.encode(s, "UTF-8")
        return "$scheme://$host$port/#code=${enc(code)}&relay=${enc(server)}&token=${enc(token)}"
    }

    fun submit(code: String): String =
        "(function(c){var i=document.getElementById('relay-code'),f=document.getElementById('relay-pair');" +
            "if(!i||!f)return;i.value=c;f.dispatchEvent(new Event('submit',{cancelable:true}));})('${typed(code)}')"

    val SCRIPT = """
(function () {
  var port = window._rovePair;
  if (!port || window.top !== window) return;
  var set = Storage.prototype.setItem;
  Storage.prototype.setItem = function (key, value) {
    set.call(this, key, value);
    if (key !== 'rove.bridge.token') return;
    try {
      var at = JSON.parse(localStorage.getItem('rove.relay'));
      var all = JSON.parse(localStorage.getItem('rove.relay.computers') || '[]');
      var hit = all.find(function (c) { return c.server === at.server && c.code === at.code; });
      port.postMessage(JSON.stringify({ server: at.server, code: at.code, token: String(value), name: (hit && hit.name) || '' }));
    } catch (e) {}
  };
  function report() {
    var s = document.getElementById('relay-status'), v = document.getElementById('relay-verify');
    var f = document.getElementById('relay-pair'), g = document.getElementById('relay-pair-go');
    var verify = v && !v.hidden ? v.textContent : '';
    port.postMessage(JSON.stringify({
      text: s ? s.textContent : '', error: !!s && s.dataset.tone === 'error', verify: verify,
      form: !!f && (!f.hidden || !!verify), busy: !!g && g.disabled
    }));
  }
  document.addEventListener('DOMContentLoaded', function () {
    new MutationObserver(report).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    report();
  });
})();
""".trimIndent()
}

@SuppressLint("SetJavaScriptEnabled")
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PairCodeSheet(relay: String, onPaired: (link: String, name: String?) -> Unit, onDismiss: () -> Unit) {
    val context = LocalContext.current
    val currentOnPaired by rememberUpdatedState(onPaired)
    var field by remember { mutableStateOf(TextFieldValue("")) }
    var page by remember { mutableStateOf(PairPage()) }
    var unreachable by remember { mutableStateOf(false) }
    val supported = remember {
        WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER) &&
            WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)
    }
    val relayHtml = remember(context) { RelayShell.loadHtml(context) }
    val pageUrl = "$relay/#pair"

    val web = remember(relay) {
        WebView(context).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.userAgentString = "${settings.userAgentString} ${roveAppUserAgent(context)}"
            if (supported) {
                WebViewCompat.addWebMessageListener(this, "_rovePair", setOf(relay)) { view, message, _, isMainFrame, _ ->
                    if (!isMainFrame || message.type != WebMessageCompat.TYPE_STRING) return@addWebMessageListener
                    val said = runCatching { wireJson.decodeFromString<PairPage>(message.data.orEmpty()) }.getOrNull()
                        ?: return@addWebMessageListener
                    val link = PairCode.link(said)
                    if (link == null) {
                        page = said
                    } else {
                        view.stopLoading()
                        currentOnPaired(link, said.name?.takeIf { it.isNotBlank() })
                    }
                }
                WebViewCompat.addDocumentStartJavaScript(this, PairCode.SCRIPT, setOf(relay))
            }
            webViewClient = object : WebViewClient() {
                private var served = false

                override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                    if (served || relayHtml == null || !request.isForMainFrame) return null
                    served = true
                    return WebResourceResponse(
                        "text/html", "UTF-8", 200, "OK", mapOf("Cache-Control" to "no-store"),
                        ByteArrayInputStream(relayHtml.toByteArray(Charsets.UTF_8)),
                    )
                }

                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
                    !ShellLink.sameOrigin(request.url.toString(), relay)

                override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
                    served = relayHtml == null
                }

                override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                    if (request.isForMainFrame) unreachable = true
                }
            }
        }
    }
    LaunchedEffect(web) { web.loadUrl(pageUrl) }
    DisposableEffect(web) {
        onDispose {
            web.stopLoading()
            web.destroy()
        }
    }

    val typed = PairCode.typed(field.text)
    val failed = unreachable || !supported
    val waiting = page.verify.isNotBlank()
    val busy = page.busy || waiting
    val canSubmit = page.form && !busy && typed.length == PairCode.LENGTH
    fun submit() {
        if (canSubmit) web.evaluateJavascript(PairCode.submit(typed), null)
    }
    val focus = remember { FocusRequester() }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        containerColor = Rove.c.paper,
        scrimColor = Rove.scrim,
    ) {
        Column(
            Modifier.fillMaxWidth().imePadding().padding(start = 24.dp, end = 24.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Box {
                AndroidView(factory = { web }, modifier = Modifier.size(1.dp).alpha(0f))
                Text(
                    stringResource(R.string.shell_enter_code),
                    color = MaterialTheme.colorScheme.onSurface,
                    style = MaterialTheme.typography.headlineSmall,
                )
            }
            if (waiting) {
                Surface(
                    color = MaterialTheme.colorScheme.surfaceContainerHighest,
                    shape = MaterialTheme.shapes.large,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(
                        page.verify,
                        Modifier.padding(vertical = 28.dp),
                        color = MaterialTheme.colorScheme.onSurface,
                        style = Rove.mono(34, FontWeight.SemiBold),
                        textAlign = TextAlign.Center,
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
                    Text(page.text, color = MaterialTheme.colorScheme.onSurface, style = MaterialTheme.typography.bodyLarge)
                }
            } else {
                Text(
                    stringResource(R.string.shell_code_hint),
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    style = MaterialTheme.typography.bodyLarge,
                )
                val status = when {
                    failed -> stringResource(R.string.shell_code_unreachable)
                    !page.form -> stringResource(R.string.shell_code_opening)
                    page.busy || page.error -> page.text
                    else -> null
                }
                OutlinedTextField(
                    value = field,
                    onValueChange = {
                        val shown = PairCode.shown(it.text)
                        field = TextFieldValue(shown, TextRange(shown.length))
                    },
                    modifier = Modifier.fillMaxWidth().focusRequester(focus),
                    enabled = !busy,
                    label = { Text(stringResource(R.string.shell_code_label)) },
                    placeholder = { Text(stringResource(R.string.shell_code_placeholder)) },
                    isError = failed || page.error,
                    supportingText = status?.let { { Text(it) } },
                    singleLine = true,
                    textStyle = Rove.mono(22, FontWeight.Medium),
                    keyboardOptions = KeyboardOptions(
                        capitalization = KeyboardCapitalization.Characters,
                        autoCorrectEnabled = false,
                        keyboardType = KeyboardType.Ascii,
                        imeAction = ImeAction.Go,
                    ),
                    keyboardActions = KeyboardActions(onGo = { submit() }),
                )
                Button(
                    onClick = {
                        if (unreachable) {
                            unreachable = false
                            page = PairPage()
                            web.reload()
                        } else {
                            submit()
                        }
                    },
                    enabled = unreachable || canSubmit,
                    modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                ) {
                    Text(stringResource(if (unreachable) R.string.shell_retry else R.string.shell_connect))
                }
                LaunchedEffect(Unit) { focus.requestFocus() }
            }
        }
    }
}
