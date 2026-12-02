package run.rove.mobile.shell

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import run.rove.mobile.R
import run.rove.mobile.ui.ErrorLine
import run.rove.mobile.ui.FieldBox
import run.rove.mobile.ui.FormSection
import run.rove.mobile.ui.Hint
import run.rove.mobile.ui.Kicker
import run.rove.mobile.ui.PrimaryBar
import run.rove.mobile.ui.Rove
import run.rove.mobile.ui.TileLabel
import run.rove.mobile.ui.Wordmark
import run.rove.mobile.ui.pressable
import run.rove.mobile.ui.tile
import java.time.Instant
import java.time.format.DateTimeFormatter

private const val PRIVACY_URL = "https://rove.run/privacy"

@Composable
fun shellLinkErrorText(error: ShellLinkError): String = stringResource(
    when (error) {
        ShellLinkError.EMPTY -> R.string.shell_err_empty
        ShellLinkError.INVALID_URL -> R.string.shell_err_invalid_url
        ShellLinkError.UNSUPPORTED_SCHEME -> R.string.shell_err_unsupported_scheme
        ShellLinkError.MISSING_TOKEN -> R.string.shell_err_missing_token
        ShellLinkError.UNKNOWN_PRESET -> R.string.shell_err_unknown_preset
    },
)

/** Full-width secondary action bar matching iOS secondary `PhoneButton`. */
@Composable
fun ShellSecondaryBar(label: String, modifier: Modifier = Modifier, onClick: () -> Unit) {
    Row(
        modifier
            .fillMaxWidth()
            .height(52.dp)
            .tile(fill = Rove.c.surface, radius = 14.dp)
            .pressable(onClick = onClick)
            .padding(horizontal = 18.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(label, Modifier.weight(1f), color = Rove.c.ink, style = Rove.mono(15, FontWeight.Medium))
    }
}

/** Demo strip at the top of the screen while running the bundled offline demo. */
@Composable
fun ShellDemoStrip(fill: Color?, onConnect: () -> Unit) {
    val line = Rove.c.line
    val bg = fill ?: Rove.c.inset
    Row(
        Modifier
            .fillMaxWidth()
            .background(bg)
            .statusBarsPadding()
            .drawBehind {
                drawLine(line, Offset(0f, size.height), Offset(size.width, size.height), 1.dp.toPx())
            }
            .padding(horizontal = 20.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            stringResource(R.string.shell_demo_status),
            Modifier.weight(1f),
            color = Rove.c.muted,
            style = Rove.mono(11, FontWeight.Medium),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        Box(Modifier.heightIn(min = 32.dp).pressable(onClick = onConnect), contentAlignment = Alignment.Center) {
            Text(
                stringResource(R.string.shell_demo_connect),
                color = Rove.c.accent,
                style = Rove.mono(11, FontWeight.SemiBold),
                maxLines = 1,
            )
        }
    }
}

/** Scan the QR code the computer shows, or paste the link it prints. */
@Composable
fun ShellPairingScreen(
    text: String,
    error: String?,
    onText: (String) -> Unit,
    onScan: () -> Unit,
    onConnect: (String) -> Unit,
    onDemo: (() -> Unit)? = null,
    inSheet: Boolean = false,
) {
    val context = LocalContext.current
    val ready = text.trim().isNotEmpty()
    val rootModifier = if (inSheet) {
        Modifier.fillMaxWidth().background(Rove.c.paper).imePadding()
    } else {
        Modifier.fillMaxSize().background(Rove.c.paper).statusBarsPadding().navigationBarsPadding().imePadding()
    }
    Column(rootModifier) {
        Column(
            Modifier
                .then(if (inSheet) Modifier.weight(1f, fill = false) else Modifier.weight(1f))
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 20.dp),
            verticalArrangement = Arrangement.spacedBy(24.dp),
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Wordmark(19, Modifier.padding(bottom = 12.dp))
                Kicker(stringResource(R.string.shell_pair_kicker))
                Text(stringResource(R.string.shell_pair_title), color = Rove.c.ink, style = Rove.face(24, FontWeight.SemiBold))
                Text(stringResource(R.string.shell_pair_intro), color = Rove.c.ink, style = Rove.face(16))
            }
            ShellSecondaryBar(stringResource(R.string.shell_scan_qr), onClick = onScan)
            FormSection(stringResource(R.string.shell_or_paste)) {
                FieldBox(
                    value = text,
                    onValue = onText,
                    placeholder = stringResource(R.string.shell_link_placeholder),
                    singleLine = false,
                    keyboard = KeyboardOptions(keyboardType = KeyboardType.Uri),
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    TileLabel(stringResource(R.string.shell_paste)) {
                        val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                        val clip = cm?.primaryClip
                        clip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(context)?.toString()?.let(onText)
                    }
                }
            }
        }
        Column(
            Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            if (error != null) ErrorLine(error)
            PrimaryBar(stringResource(R.string.shell_connect), enabled = ready) { onConnect(text) }
            if (onDemo != null) {
                ShellSecondaryBar(stringResource(R.string.shell_try_demo), onClick = onDemo)
            }
            if (!inSheet) {
                Box(
                    Modifier
                        .fillMaxWidth()
                        .heightIn(min = 44.dp)
                        .pressable {
                            runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(PRIVACY_URL))) }
                        },
                    contentAlignment = Alignment.Center,
                ) {
                    Text(stringResource(R.string.shell_privacy_policy), color = Rove.c.muted, style = Rove.mono(13))
                }
            }
        }
    }
}

/** Shown when the paired computer does not answer after the reconnect grace period. */
@Composable
fun ShellFailedScreen(
    computer: ShellComputer,
    message: String,
    failedAtMs: Long?,
    lastLoadedMs: Long?,
    onRetry: () -> Unit,
    onComputers: () -> Unit,
) {
    val context = LocalContext.current
    var showDetails by remember { mutableStateOf(false) }
    var copied by remember { mutableStateOf(false) }
    val never = stringResource(R.string.shell_detail_never)
    val details = buildString {
        appendLine("${stringResource(R.string.shell_detail_computer)}: ${computer.origin}")
        appendLine("${stringResource(R.string.shell_detail_error)}: $message")
        appendLine("${stringResource(R.string.shell_detail_failed_at)}: ${formatIso(failedAtMs) ?: "-"}")
        append("${stringResource(R.string.shell_detail_last_loaded)}: ${formatIso(lastLoadedMs) ?: never}")
    }

    Column(
        Modifier
            .fillMaxSize()
            .background(Rove.c.paper)
            .statusBarsPadding()
            .navigationBarsPadding()
            .padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Wordmark(19)
        Text(
            stringResource(R.string.shell_cant_reach, computer.display),
            color = Rove.c.ink,
            style = Rove.face(22, FontWeight.SemiBold),
        )
        Hint(stringResource(R.string.shell_cant_reach_hint))
        ErrorLine(message)

        Box(Modifier.heightIn(min = 44.dp).pressable { showDetails = !showDetails }, contentAlignment = Alignment.CenterStart) {
            Text(
                stringResource(if (showDetails) R.string.shell_hide_details else R.string.shell_details),
                color = Rove.c.muted,
                style = Rove.mono(13, FontWeight.Medium),
            )
        }
        if (showDetails) {
            SelectionContainer {
                Text(details, Modifier.fillMaxWidth(), color = Rove.c.ink, style = Rove.mono(12))
            }
            TileLabel(stringResource(if (copied) R.string.shell_copied else R.string.shell_copy_details)) {
                val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                cm?.setPrimaryClip(ClipData.newPlainText("rove-details", details))
                copied = true
            }
        }

        Spacer(Modifier.weight(1f))
        PrimaryBar(stringResource(R.string.shell_retry), onClick = onRetry)
        ShellSecondaryBar(stringResource(R.string.shell_computers), onClick = onComputers)
    }
}

/** Modal sheet listing every paired computer: open one, forget one, or pair another. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ComputersSheet(
    computers: List<ShellComputer>,
    current: ShellComputer?,
    addingText: String,
    addingError: String?,
    onAddingText: (String) -> Unit,
    onSelect: (ShellComputer) -> Unit,
    onForget: (ShellComputer) -> Unit,
    onPair: (String) -> Boolean,
    onScan: () -> Unit,
    onDismiss: () -> Unit,
) {
    var adding by remember { mutableStateOf(false) }
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        containerColor = Rove.c.paper,
        scrimColor = Rove.scrim,
        dragHandle = null,
        shape = RoundedCornerShape(topStart = 14.dp, topEnd = 14.dp),
    ) {
        if (adding) {
            ShellPairingScreen(
                text = addingText,
                error = addingError,
                onText = onAddingText,
                onScan = onScan,
                onConnect = { link ->
                    if (onPair(link)) {
                        adding = false
                        onDismiss()
                    }
                },
                onDemo = null,
                inSheet = true,
            )
            Spacer(Modifier.navigationBarsPadding())
        } else {
            Column(
                Modifier
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState())
                    .padding(20.dp)
                    .navigationBarsPadding(),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Kicker(stringResource(R.string.shell_computers))
                computers.forEach { computer ->
                    Row(
                        Modifier.fillMaxWidth().tile(),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Row(
                            Modifier
                                .weight(1f)
                                .heightIn(min = 48.dp)
                                .pressable {
                                    onSelect(computer)
                                    onDismiss()
                                }
                                .padding(horizontal = 14.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                computer.display,
                                Modifier.weight(1f),
                                color = Rove.c.ink,
                                style = Rove.mono(14, FontWeight.Medium),
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            if (computer.id == current?.id) {
                                Text(
                                    stringResource(R.string.shell_computer_open),
                                    color = Rove.c.accent,
                                    style = Rove.mono(12),
                                )
                            }
                        }
                        TileLabel(
                            stringResource(R.string.shell_forget),
                            Modifier.padding(end = 8.dp),
                            tint = Rove.c.error,
                        ) { onForget(computer) }
                    }
                }
                TileLabel(stringResource(R.string.shell_pair_another)) { adding = true }
                Hint(stringResource(R.string.shell_two_finger_hint))
            }
        }
    }
}

private fun formatIso(epochMs: Long?): String? =
    epochMs?.let { DateTimeFormatter.ISO_INSTANT.format(Instant.ofEpochMilli(it)) }
