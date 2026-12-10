package com.aeronotes.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;

/**
 * The 1x1 « New note » home-screen widget: a tile that opens the app on a new
 * note, through the same intent as the launcher shortcut (AppShortcutPlugin
 * handles both). It shows nothing that changes, so it never refreshes.
 */
public class NewNoteWidget extends AppWidgetProvider {

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] widgetIds) {
        Intent intent = new Intent(AppShortcutPlugin.ACTION_NEW_NOTE, null, context, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent tap = PendingIntent.getActivity(
            context,
            0,
            intent,
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
        );
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_new_note);
        views.setOnClickPendingIntent(R.id.widget_new_note, tap);
        for (int id : widgetIds) manager.updateAppWidget(id, views);
    }
}
