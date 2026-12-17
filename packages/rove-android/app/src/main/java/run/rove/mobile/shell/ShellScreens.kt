package run.rove.mobile.shell

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.net.Uri
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedCard
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.graphics.vector.rememberVectorPainter
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import kotlinx.coroutines.delay
import run.rove.mobile.R
import run.rove.mobile.ui.Rove
import run.rove.mobile.ui.pressable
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

@Composable
private fun AppMark() {
    val ink = Color(0xFF0E1116)
    val paper = Color(0xFFF4F1EA)
    val onDark = Rove.c.paper.luminance() < 0.5f
    Icon(
        painterResource(R.drawable.ic_shell_mark),
        contentDescription = null,
        modifier = Modifier.size(56.dp).background(if (onDark) paper else ink, RoundedCornerShape(14.dp)),
        tint = if (onDark) ink else paper,
    )
}

@Composable
private fun OptionRow(icon: Painter, title: String, detail: String? = null, trailing: @Composable (() -> Unit)? = null, onClick: () -> Unit) {
    ListItem(
        headlineContent = { Text(title) },
        supportingContent = detail?.let { { Text(withCommand(it)) } },
        leadingContent = { Icon(icon, contentDescription = null, tint = MaterialTheme.colorScheme.primary) },
        trailingContent = trailing,
        colors = ListItemDefaults.colors(containerColor = Color.Transparent),
        modifier = Modifier.clickable(onClick = onClick),
    )
}

@Composable
private fun OptionCard(content: @Composable () -> Unit) {
    OutlinedCard(
        colors = CardDefaults.outlinedCardColors(containerColor = Rove.c.surface),
        shape = MaterialTheme.shapes.large,
    ) { content() }
}

private const val COMMAND = "rove --web"

/** Words with the command in them set the way a terminal shows it: in the body face its two dashes read as one. */
@Composable
internal fun withCommand(words: String): AnnotatedString = buildAnnotatedString {
    append(words)
    val at = words.indexOf(COMMAND)
    if (at >= 0) addStyle(SpanStyle(fontFamily = Rove.mono(16).fontFamily, fontSize = 0.92.em), at, at + COMMAND.length)
}

/** The head of a shell screen: what this is, and one sentence on what to do. */
@Composable
private fun Hero(title: String, detail: String, compact: Boolean = false) = Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
    Text(
        title,
        Modifier.semantics { heading() },
        color = MaterialTheme.colorScheme.onSurface,
        style = if (compact) MaterialTheme.typography.headlineSmall else MaterialTheme.typography.headlineMedium,
    )
    Text(withCommand(detail), color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodyLarge)
}

@Composable
private fun WideButton(icon: Painter, label: String, onClick: () -> Unit) =
    Button(onClick, Modifier.fillMaxWidth().heightIn(min = 56.dp)) {
        Icon(icon, contentDescription = null, modifier = Modifier.size(20.dp))
        Spacer(Modifier.size(12.dp))
        Text(label, style = MaterialTheme.typography.titleMedium)
    }

/** One way that nearly everyone takes, the camera, and the others as rows under it. */
@Composable
fun ShellPairingScreen(
    text: String,
    error: String?,
    relay: String,
    onText: (String) -> Unit,
    onScan: () -> Unit,
    onConnect: (String) -> Unit,
    onPaired: (link: String, name: String?) -> Unit,
    onDemo: (() -> Unit)? = null,
    inSheet: Boolean = false,
) {
    val context = LocalContext.current
    var typingCode by remember { mutableStateOf(false) }
    var pasting by remember { mutableStateOf(false) }
    val rootModifier = if (inSheet) Modifier.fillMaxWidth()
        else Modifier.fillMaxSize().background(Rove.c.paper).statusBarsPadding().navigationBarsPadding()
    Column(rootModifier) {
        Column(
            Modifier
                .then(if (inSheet) Modifier.weight(1f, fill = false) else Modifier.weight(1f))
                .verticalScroll(rememberScrollState())
                .padding(start = 24.dp, end = 24.dp, top = if (inSheet) 0.dp else 48.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(24.dp),
        ) {
            if (!inSheet) AppMark()
            Hero(stringResource(R.string.shell_pair_title), stringResource(R.string.shell_pair_intro), compact = inSheet)
            WideButton(painterResource(R.drawable.ic_shell_qr), stringResource(R.string.shell_scan_qr), onScan)
            OptionCard {
                val chevron: @Composable () -> Unit = {
                    Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                OptionRow(
                    painterResource(R.drawable.ic_shell_keyboard), stringResource(R.string.shell_enter_code),
                    stringResource(R.string.shell_enter_code_detail), chevron,
                ) { typingCode = true }
                HorizontalDivider()
                OptionRow(
                    painterResource(R.drawable.ic_shell_link), stringResource(R.string.shell_paste_link),
                    stringResource(R.string.shell_paste_link_detail), chevron,
                ) { pasting = true }
                if (onDemo != null) {
                    HorizontalDivider()
                    OptionRow(
                        rememberVectorPainter(Icons.Filled.PlayArrow), stringResource(R.string.shell_try_demo),
                        stringResource(R.string.shell_try_demo_detail), chevron, onDemo,
                    )
                }
            }
        }
        if (!inSheet) {
            TextButton(
                onClick = { runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(PRIVACY_URL))) } },
                modifier = Modifier.align(Alignment.CenterHorizontally).padding(bottom = 8.dp),
            ) { Text(stringResource(R.string.shell_privacy_policy), color = MaterialTheme.colorScheme.onSurfaceVariant) }
        }
    }
    if (typingCode) {
        PairCodeSheet(
            relay = relay,
            onPaired = { link, name ->
                typingCode = false
                onPaired(link, name)
            },
            onDismiss = { typingCode = false },
        )
    }
    // A link that arrived from outside and did not work opens here too, with what is wrong with it.
    if (pasting || error != null) {
        LinkSheet(text, error, onText, onConnect) {
            pasting = false
            onText("")
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun LinkSheet(text: String, error: String?, onText: (String) -> Unit, onConnect: (String) -> Unit, onDismiss: () -> Unit) {
    val context = LocalContext.current
    val ready = text.isNotBlank()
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
            Hero(stringResource(R.string.shell_paste_link), stringResource(R.string.shell_paste_link_detail), compact = true)
            OutlinedTextField(
                value = text,
                onValueChange = onText,
                modifier = Modifier.fillMaxWidth(),
                label = { Text(stringResource(R.string.shell_link_label)) },
                placeholder = { Text(stringResource(R.string.shell_link_placeholder)) },
                trailingIcon = {
                    IconButton(onClick = {
                        val clip = context.getSystemService(ClipboardManager::class.java)?.primaryClip
                        clip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(context)?.toString()?.let(onText)
                    }) { Icon(painterResource(R.drawable.ic_shell_paste), stringResource(R.string.shell_paste)) }
                },
                isError = error != null,
                supportingText = error?.let { { Text(it) } },
                maxLines = 3,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Go),
                keyboardActions = KeyboardActions(onGo = { if (ready) onConnect(text) }),
            )
            Button(onClick = { onConnect(text) }, enabled = ready, modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp)) {
                Text(stringResource(R.string.shell_connect), style = MaterialTheme.typography.titleMedium)
            }
        }
    }
}

private const val QUIET_MS = 400L
private const val SLOW_MS = 4_000L

/** Over the page until it has loaded once: before that WebView shows a blank page, or its own error page. */
@Composable
fun ShellConnectingScreen(computer: ShellComputer, onComputers: () -> Unit) {
    var step by remember(computer.id) { mutableIntStateOf(0) }
    LaunchedEffect(computer.id) {
        delay(QUIET_MS)
        step = 1
        delay(SLOW_MS)
        step = 2
    }
    Box(Modifier.fillMaxSize().background(Rove.c.paper).statusBarsPadding().navigationBarsPadding()) {
        AnimatedVisibility(step > 0, Modifier.align(Alignment.Center), enter = fadeIn(), exit = fadeOut()) {
            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(24.dp)) {
                AppMark()
                Text(
                    stringResource(R.string.shell_connecting, computer.display),
                    Modifier.padding(horizontal = 24.dp),
                    color = MaterialTheme.colorScheme.onSurface,
                    style = MaterialTheme.typography.titleMedium,
                    textAlign = TextAlign.Center,
                )
                LinearProgressIndicator(Modifier.width(120.dp))
            }
        }
        // The way out when this is the wrong computer.
        AnimatedVisibility(step > 1, Modifier.align(Alignment.BottomCenter).padding(bottom = 16.dp), enter = fadeIn(), exit = fadeOut()) {
            TextButton(onClick = onComputers) { Text(stringResource(R.string.shell_computers)) }
        }
    }
}

/** The paired computer does not answer. `ShellRoot` asks again every few seconds and opens the page once it does. */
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
        Modifier.fillMaxSize().background(Rove.c.paper).statusBarsPadding().navigationBarsPadding()
            .padding(start = 24.dp, end = 24.dp, top = 48.dp, bottom = 8.dp),
    ) {
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(24.dp)) {
            Icon(painterResource(R.drawable.ic_shell_offline), contentDescription = null, modifier = Modifier.size(56.dp), tint = MaterialTheme.colorScheme.primary)
            Hero(stringResource(R.string.shell_cant_reach, computer.display), stringResource(R.string.shell_cant_reach_hint))
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
                Text(stringResource(R.string.shell_trying_again), color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodyLarge)
            }
            AnimatedVisibility(showDetails) {
                OptionCard {
                    Column(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 16.dp, bottom = 4.dp)) {
                        SelectionContainer {
                            Text(details, color = MaterialTheme.colorScheme.onSurface, style = Rove.mono(12))
                        }
                        TextButton(
                            onClick = {
                                context.getSystemService(ClipboardManager::class.java)?.setPrimaryClip(ClipData.newPlainText("rove-details", details))
                                copied = true
                            },
                            modifier = Modifier.align(Alignment.End),
                        ) { Text(stringResource(if (copied) R.string.shell_copied else R.string.shell_copy_details)) }
                    }
                }
            }
        }
        Column(Modifier.padding(top = 16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            WideButton(rememberVectorPainter(Icons.Filled.Refresh), stringResource(R.string.shell_retry), onRetry)
            OutlinedButton(onClick = onComputers, modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp)) {
                Text(stringResource(R.string.shell_computers), style = MaterialTheme.typography.titleMedium)
            }
            TextButton(onClick = { showDetails = !showDetails }, modifier = Modifier.align(Alignment.CenterHorizontally)) {
                Text(stringResource(if (showDetails) R.string.shell_hide_details else R.string.shell_details), color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}

/** Modal sheet listing every paired computer: open one, forget one, or pair another. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ComputersSheet(
    computers: List<ShellComputer>,
    current: ShellComputer?,
    relay: String,
    addingText: String,
    addingError: String?,
    onAddingText: (String) -> Unit,
    onSelect: (ShellComputer) -> Unit,
    onForget: (ShellComputer) -> Unit,
    onPair: (String) -> Boolean,
    onPaired: (link: String, name: String?) -> Unit,
    onScan: () -> Unit,
    onDismiss: () -> Unit,
) {
    var adding by remember { mutableStateOf(false) }
    var forgetting by remember { mutableStateOf<ShellComputer?>(null) }
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        containerColor = Rove.c.paper,
        scrimColor = Rove.scrim,
    ) {
        if (adding) {
            ShellPairingScreen(
                text = addingText,
                error = addingError,
                relay = relay,
                onText = onAddingText,
                onScan = onScan,
                onConnect = { link ->
                    if (onPair(link)) {
                        adding = false
                        onDismiss()
                    }
                },
                onPaired = { link, name ->
                    adding = false
                    onDismiss()
                    onPaired(link, name)
                },
                onDemo = null,
                inSheet = true,
            )
        } else {
            Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(bottom = 16.dp)) {
                Text(
                    stringResource(R.string.shell_computers),
                    Modifier.padding(start = 16.dp, end = 16.dp, bottom = 8.dp),
                    color = MaterialTheme.colorScheme.onSurface,
                    style = MaterialTheme.typography.headlineSmall,
                )
                computers.forEach { computer ->
                    val open = computer.id == current?.id
                    OptionRow(
                        icon = painterResource(R.drawable.ic_shell_computer),
                        title = computer.display,
                        detail = if (open) stringResource(R.string.shell_computer_open) else null,
                        trailing = {
                            IconButton(onClick = { forgetting = computer }) {
                                Icon(
                                    Icons.Filled.Delete,
                                    contentDescription = "${stringResource(R.string.shell_forget)} ${computer.display}",
                                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        },
                    ) {
                        onSelect(computer)
                        onDismiss()
                    }
                }
                HorizontalDivider(Modifier.padding(vertical = 8.dp))
                OptionRow(rememberVectorPainter(Icons.Filled.Add), stringResource(R.string.shell_pair_another)) { adding = true }
                Text(
                    stringResource(R.string.shell_two_finger_hint),
                    Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    style = MaterialTheme.typography.bodySmall,
                )
            }
        }
    }
    forgetting?.let { computer ->
        AlertDialog(
            onDismissRequest = { forgetting = null },
            title = { Text(stringResource(R.string.shell_forget_title, computer.display)) },
            text = { Text(stringResource(R.string.shell_forget_body)) },
            confirmButton = {
                TextButton(onClick = {
                    forgetting = null
                    onForget(computer)
                }) { Text(stringResource(R.string.shell_forget), color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = { TextButton(onClick = { forgetting = null }) { Text(stringResource(R.string.shell_cancel)) } },
            containerColor = Rove.c.surface,
        )
    }
}

private fun formatIso(epochMs: Long?): String? =
    epochMs?.let { DateTimeFormatter.ISO_INSTANT.format(Instant.ofEpochMilli(it)) }
