package run.rove.mobile.shell

import android.content.Context
import androidx.webkit.WebViewAssetLoader

/**
 * The offline demo: rove-web built on canned answers (`scripts/build-demo-web.sh`),
 * served from APK assets under WebViewAssetLoader's HTTPS origin with network loads blocked.
 */
object DemoWeb {
    const val ORIGIN = "https://appassets.androidplatform.net"
    const val URL = "$ORIGIN/assets/demo-web/demo.html"
    val computer = ShellComputer(url = URL)

    fun isBundled(context: Context): Boolean = runCatching {
        context.assets.open("demo-web/demo.html").close()
        true
    }.getOrDefault(false)

    fun assetLoader(context: Context): WebViewAssetLoader = WebViewAssetLoader.Builder()
        .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(context))
        .build()
}

/** The relay's loader page (`rove-web/dist/relay/index.html`), copied into APK assets by `scripts/build-demo-web.sh`. */
object RelayShell {
    private const val ASSET_PATH = "demo-web/relay-shell.html"

    fun loadHtml(context: Context): String? = runCatching {
        context.assets.open(ASSET_PATH).bufferedReader(Charsets.UTF_8).use { it.readText() }
    }.getOrNull()
}
