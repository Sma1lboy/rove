package run.rove.mobile.shell

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color.TRANSPARENT
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContract
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.Crossfade
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.IconToggleButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathFillType
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.min
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LifecycleResumeEffect
import com.google.zxing.BarcodeFormat
import com.journeyapps.barcodescanner.BarcodeView
import com.journeyapps.barcodescanner.DefaultDecoderFactory
import kotlinx.coroutines.delay
import run.rove.mobile.R
import run.rove.mobile.ui.ShellTheme
import com.journeyapps.barcodescanner.Size as FrameSize

/** The camera, full screen, until it sees the QR code `rove --web` shows. Any other code is named and passed over. */
class ScanActivity : ComponentActivity() {
    /** The pairing link in the code, or null when the person closed the camera. */
    class Contract : ActivityResultContract<Unit, String?>() {
        override fun createIntent(context: Context, input: Unit) = Intent(context, ScanActivity::class.java)
        override fun parseResult(resultCode: Int, intent: Intent?): String? = intent?.getStringExtra(EXTRA_LINK)
    }

    private var allowed by mutableStateOf(false)
    private var refused by mutableStateOf(false)
    private val permission = registerForActivityResult(ActivityResultContracts.RequestPermission()) {
        allowed = it
        refused = !it
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(SystemBarStyle.dark(TRANSPARENT), SystemBarStyle.dark(TRANSPARENT))
        val camera = packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)
        refused = savedInstanceState != null
        if (camera && savedInstanceState == null) permission.launch(Manifest.permission.CAMERA)
        setContent {
            ShellTheme(dark = true) {
                Box(Modifier.fillMaxSize().background(Color.Black)) {
                    when {
                        !camera -> NoCamera(stringResource(R.string.shell_scan_no_camera))
                        allowed -> Viewfinder { link ->
                            setResult(Activity.RESULT_OK, Intent().putExtra(EXTRA_LINK, link))
                            finish()
                        }
                        refused -> NoCamera(stringResource(R.string.shell_scan_refused), ::allow)
                    }
                    IconButton(::finish, Modifier.systemBarsPadding().padding(4.dp), colors = IconButtonDefaults.iconButtonColors(contentColor = Color.White)) {
                        Icon(Icons.Filled.Close, stringResource(R.string.shell_close))
                    }
                }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        // Back from the system's settings, or turned while the question was open.
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) allowed = true
    }

    /** Android asks twice; after that only its settings can allow the camera. */
    private fun allow() {
        if (shouldShowRequestPermissionRationale(Manifest.permission.CAMERA)) permission.launch(Manifest.permission.CAMERA)
        else startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", packageName, null)))
    }

    private companion object {
        const val EXTRA_LINK = "link"
    }
}

@Composable
private fun NoCamera(words: String, onAllow: (() -> Unit)? = null) = Column(
    Modifier.fillMaxSize().systemBarsPadding().padding(32.dp),
    verticalArrangement = Arrangement.spacedBy(24.dp, Alignment.CenterVertically),
    horizontalAlignment = Alignment.CenterHorizontally,
) {
    Icon(painterResource(R.drawable.ic_shell_qr), null, Modifier.size(48.dp), tint = MaterialTheme.colorScheme.primary)
    Text(words, color = Color.White, style = MaterialTheme.typography.bodyLarge, textAlign = TextAlign.Center)
    if (onAllow != null) Button(onAllow) { Text(stringResource(R.string.shell_scan_allow)) }
}

private const val WRONG_CODE_MS = 2_500L

@Composable
private fun Viewfinder(onLink: (String) -> Unit) = BoxWithConstraints(Modifier.fillMaxSize()) {
    val context = LocalContext.current
    val view = LocalView.current
    val side = min(min(maxWidth, maxHeight) * 0.7f, 320.dp)
    val sidePx = with(LocalDensity.current) { side.roundToPx() }
    var wrong by remember { mutableIntStateOf(0) }
    var torch by remember { mutableStateOf(false) }
    val camera = remember {
        BarcodeView(context).apply { decoderFactory = DefaultDecoderFactory(listOf(BarcodeFormat.QR_CODE)) }
    }
    LifecycleResumeEffect(camera) {
        camera.resume()
        camera.decodeContinuous { seen ->
            val link = ShellLink.scanned(seen.text)
            if (link != null) {
                camera.stopDecoding()
                performShellHaptic(view, "success")
                onLink(link)
            } else {
                if (wrong == 0) performShellHaptic(view, "warning")
                wrong += 1
            }
        }
        onPauseOrDispose { camera.pause() }
    }
    LaunchedEffect(wrong) {
        if (wrong == 0) return@LaunchedEffect
        delay(WRONG_CODE_MS)
        wrong = 0
    }
    AndroidView({ camera }, Modifier.fillMaxSize()) {
        // A little wider than the frame: a code held too close still reads.
        val frame = minOf(sidePx * 5 / 4, constraints.maxWidth, constraints.maxHeight)
        if (it.framingRectSize?.width != frame) it.framingRectSize = FrameSize(frame, frame)
        it.setTorch(torch)
    }
    Canvas(Modifier.fillMaxSize()) {
        val length = side.toPx()
        val hole = Rect(Offset((size.width - length) / 2, (size.height - length) / 2), Size(length, length))
        val radius = 28.dp.toPx()
        val shade = Path().apply {
            fillType = PathFillType.EvenOdd
            addRect(Rect(Offset.Zero, size))
            addRoundRect(RoundRect(hole, CornerRadius(radius)))
        }
        drawPath(shade, Color.Black.copy(alpha = 0.6f))
        val stroke = Stroke(4.dp.toPx(), cap = StrokeCap.Round)
        val arc = Size(radius * 2, radius * 2)
        val arm = 20.dp.toPx()
        for ((corner, start) in listOf(hole.topLeft to 180f, hole.topRight to 270f, hole.bottomRight to 0f, hole.bottomLeft to 90f)) {
            val left = corner.x == hole.left
            val top = corner.y == hole.top
            drawArc(Color.White, start, 90f, false, Offset(if (left) corner.x else corner.x - arc.width, if (top) corner.y else corner.y - arc.height), arc, style = stroke)
            val inX = if (left) 1 else -1
            val inY = if (top) 1 else -1
            drawLine(Color.White, Offset(corner.x + inX * radius, corner.y), Offset(corner.x + inX * (radius + arm), corner.y), stroke.width, StrokeCap.Round)
            drawLine(Color.White, Offset(corner.x, corner.y + inY * radius), Offset(corner.x, corner.y + inY * (radius + arm)), stroke.width, StrokeCap.Round)
        }
    }
    Crossfade(
        wrong > 0,
        Modifier.align(Alignment.Center).padding(bottom = side + 112.dp).padding(horizontal = 32.dp).semantics { liveRegion = LiveRegionMode.Polite },
        label = "hint",
    ) { isWrong ->
        Text(
            withCommand(stringResource(if (isWrong) R.string.shell_scan_wrong else R.string.shell_scan_prompt)),
            color = Color.White,
            style = MaterialTheme.typography.titleMedium,
            textAlign = TextAlign.Center,
        )
    }
    if (context.packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_FLASH)) {
        IconToggleButton(
            torch,
            { torch = it },
            Modifier.align(Alignment.BottomCenter).systemBarsPadding().padding(bottom = 48.dp).size(56.dp),
            colors = IconButtonDefaults.iconToggleButtonColors(
                containerColor = Color.White.copy(alpha = 0.16f), contentColor = Color.White,
                checkedContainerColor = Color.White, checkedContentColor = Color.Black,
            ),
        ) {
            Icon(painterResource(if (torch) R.drawable.ic_shell_flash_on else R.drawable.ic_shell_flash_off), stringResource(R.string.shell_scan_light))
        }
    }
}
