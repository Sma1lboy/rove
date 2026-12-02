package run.rove.mobile

import android.content.Intent
import android.content.pm.ApplicationInfo
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import run.rove.mobile.shell.ShellLinkError
import run.rove.mobile.shell.ShellLinkException
import run.rove.mobile.shell.ShellModel
import run.rove.mobile.shell.ShellRoot
import run.rove.mobile.ui.AppModel
import run.rove.mobile.ui.RoveApp
import run.rove.mobile.ui.RoveTheme

class MainActivity : ComponentActivity() {
    companion object {
        /** Debug-only intent extras (equivalent to iOS `-nativeUI YES`, `-resetPairing`, `-pairLink`). */
        const val EXTRA_NATIVE_UI = "native_ui"
        const val EXTRA_RESET_PAIRING = "reset_pairing"
        const val EXTRA_PAIR_LINK = "pair_link"
        const val EXTRA_START_DEMO = "start_demo"
    }

    private val nativeModel: AppModel by viewModels()
    private val shellModel: ShellModel by viewModels()

    private var useNativeUi by mutableStateOf(false)
    private var startDemo by mutableStateOf(false)
    private var pairingUrl by mutableStateOf("")
    private var pairingError by mutableStateOf<ShellLinkError?>(null)

    private val scanner = registerForActivityResult(ScanContract()) { result ->
        val code = result.contents ?: return@registerForActivityResult
        if (useNativeUi) {
            pairingUrl = code
        } else {
            pairFromExternal(code)
        }
    }

    private val isDebuggable: Boolean
        get() = (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT),
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.isNavigationBarContrastEnforced = false
        }
        // Release builds hide terminal contents from screenshots and recents; debug builds stay capturable for emulator verification.
        if (!isDebuggable) window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        handleLaunchIntent(intent)
        setContent {
            RoveTheme {
                if (useNativeUi) {
                    RoveApp(nativeModel, pairingUrl, { pairingUrl = it }, ::launchScanner)
                } else {
                    ShellRoot(
                        model = shellModel,
                        pairingText = pairingUrl,
                        pairingError = pairingError,
                        onPairingText = { pairingUrl = it },
                        onPairingError = { pairingError = it },
                        onScan = ::launchScanner,
                        onNativeDemoFallback = {
                            nativeModel.startDemo()
                            useNativeUi = true
                        },
                        initialDemo = startDemo,
                    )
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleLaunchIntent(intent)
    }

    private fun handleLaunchIntent(intent: Intent?) {
        if (intent == null) return
        if (isDebuggable) {
            if (intent.hasExtra(EXTRA_NATIVE_UI)) useNativeUi = intent.getBooleanExtra(EXTRA_NATIVE_UI, false)
            if (intent.getBooleanExtra(EXTRA_RESET_PAIRING, false)) {
                shellModel.resetAll()
                startDemo = false
            }
            if (intent.hasExtra(EXTRA_START_DEMO)) startDemo = intent.getBooleanExtra(EXTRA_START_DEMO, false)
            intent.getStringExtra(EXTRA_PAIR_LINK)?.takeIf { it.isNotBlank() }?.let { link ->
                startDemo = false
                if (useNativeUi) pairingUrl = link else pairFromExternal(link)
            }
        }
        val data = intent.dataString
        if (!data.isNullOrBlank()) {
            if (useNativeUi) pairingUrl = data else pairFromExternal(data)
        }
    }

    private fun pairFromExternal(link: String) {
        try {
            shellModel.pair(link)
            pairingUrl = ""
            pairingError = null
        } catch (e: ShellLinkException) {
            pairingUrl = link
            pairingError = e.error
        }
    }

    private fun launchScanner() {
        scanner.launch(
            ScanOptions()
                .setDesiredBarcodeFormats(ScanOptions.QR_CODE)
                .setPrompt(getString(R.string.shell_scan_prompt))
                .setBeepEnabled(false),
        )
    }
}
