package run.rove.mobile.shell

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import run.rove.mobile.R
import run.rove.mobile.ui.Rove

private const val THUMB_PX = 224

private fun thumb(bytes: ByteArray): Bitmap? = runCatching {
    val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, size)
    val by = minOf(size.outWidth, size.outHeight) / THUMB_PX
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = maxOf(1, by) })
}.getOrNull()

@Composable
private fun HeldHead(title: String, detail: String?, picture: Bitmap?, framed: Boolean) = Row(
    Modifier.fillMaxWidth().padding(start = 24.dp, end = 24.dp, bottom = 16.dp),
    horizontalArrangement = Arrangement.spacedBy(16.dp),
    verticalAlignment = Alignment.CenterVertically,
) {
    if (framed) Box(Modifier.size(56.dp).clip(RoundedCornerShape(12.dp)).background(Rove.c.inset)) {
        picture?.let { Image(it.asImageBitmap(), contentDescription = null, modifier = Modifier.size(56.dp), contentScale = ContentScale.Crop) }
    }
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(title, color = MaterialTheme.colorScheme.onSurface, style = MaterialTheme.typography.titleMedium, maxLines = 2, overflow = TextOverflow.Ellipsis)
        if (detail != null) {
            Text(detail, color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
    }
}

@Composable
private fun HeldRow(icon: Int, label: Int, onClick: () -> Unit) = ListItem(
    headlineContent = { Text(stringResource(label)) },
    leadingContent = { Icon(painterResource(icon), contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant) },
    colors = ListItemDefaults.colors(containerColor = Color.Transparent),
    modifier = Modifier.clickable(onClick = onClick).padding(horizontal = 8.dp),
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun BoxScope.PageExtrasOverlay(extras: PageExtras) {
    extras.held?.let { held ->
        val state = rememberModalBottomSheetState(skipPartiallyExpanded = true)
        val scope = rememberCoroutineScope()
        fun after(act: () -> Unit): () -> Unit = {
            scope.launch { state.hide() }.invokeOnCompletion {
                extras.held = null
                act()
            }
        }
        ModalBottomSheet(onDismissRequest = { extras.held = null }, sheetState = state, containerColor = Rove.c.paper, scrimColor = Rove.scrim) {
            Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(bottom = 8.dp)) {
                val link = held.link
                if (held.picture) {
                    val picture by produceState<Bitmap?>(null, held) { value = extras.picture()?.let { withContext(Dispatchers.Default) { thumb(it.bytes) } } }
                    HeldHead(held.name.ifBlank { stringResource(R.string.shell_picture) }, null, picture, framed = true)
                    HeldRow(R.drawable.ic_shell_share, R.string.shell_picture_share, after { extras.sharePicture() })
                    if (extras.canSave) HeldRow(R.drawable.ic_shell_save, R.string.shell_picture_save, after { extras.savePicture() })
                    HeldRow(R.drawable.ic_shell_copy, R.string.shell_picture_copy, after { extras.copyPicture() })
                    if (link != null) HorizontalDivider(Modifier.padding(vertical = 8.dp))
                }
                if (link != null) {
                    val (host, rest) = linkWords(link)
                    HeldHead(host, rest, null, framed = false)
                    HeldRow(R.drawable.ic_shell_open, R.string.shell_link_open, after { extras.openLink() })
                    HeldRow(R.drawable.ic_shell_copy, R.string.shell_link_copy, after { extras.copyLink(link) })
                    HeldRow(R.drawable.ic_shell_share, R.string.shell_link_share, after { extras.shareLink(link) })
                }
            }
        }
    }
    SnackbarHost(extras.notices, Modifier.align(Alignment.BottomCenter).navigationBarsPadding())
}
