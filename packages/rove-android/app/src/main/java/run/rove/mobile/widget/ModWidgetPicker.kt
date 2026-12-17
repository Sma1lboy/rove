package run.rove.mobile.widget

import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import run.rove.mobile.R
import run.rove.mobile.ui.ShellTheme

/** Which mod widget one widget on the Home screen shows: asked when it is added, and again from its long-press menu. */
class ModWidgetPicker : ComponentActivity() {
    companion object {
        fun intent(context: Context, appWidgetId: Int): Intent = Intent(context, ModWidgetPicker::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId)
    }

    @OptIn(ExperimentalMaterial3Api::class)
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val appWidgetId = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
        val result = Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId)
        setResult(RESULT_CANCELED, result)
        if (appWidgetId == AppWidgetManager.INVALID_APPWIDGET_ID) return finish()
        fun done(id: String?) {
            if (id != null) RoveWidgets.pick(this, appWidgetId, id)
            setResult(RESULT_OK, result)
            finish()
        }

        val store = WidgetStore(this)
        val lock = AppWidgetManager.getInstance(this).getAppWidgetInfo(appWidgetId)?.provider?.className == ModLockReceiver::class.java.name
        val kept = store.mods.filter { !lock || it.widget.lockOn }
        val picked = store.picked(appWidgetId)
        // Nothing to choose between: the only one, or the widget itself says how to turn one on.
        if (kept.isEmpty() || (picked == null && kept.size == 1)) return done(kept.firstOrNull()?.widget?.id)

        enableEdgeToEdge()
        setContent {
            ShellTheme {
                Scaffold(topBar = {
                    TopAppBar(
                        title = { Text(stringResource(R.string.widget_choose)) },
                        navigationIcon = { IconButton(onClick = ::finish) { Icon(Icons.Filled.Close, stringResource(R.string.shell_cancel)) } },
                    )
                }) { insets ->
                    LazyColumn(Modifier.padding(insets)) {
                        items(kept, key = { it.widget.id }) {
                            ListItem(
                                headlineContent = { Text(it.widget.title) },
                                supportingContent = { Text(it.source) },
                                leadingContent = { RadioButton(selected = it.widget.id == picked, onClick = null, Modifier.padding(4.dp)) },
                                colors = ListItemDefaults.colors(containerColor = Color.Transparent, supportingColor = MaterialTheme.colorScheme.onSurfaceVariant),
                                modifier = Modifier.clickable { done(it.widget.id) },
                            )
                        }
                    }
                }
            }
        }
    }
}
