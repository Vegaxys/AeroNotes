package com.aeronotes.app;

import android.content.Context;
import android.content.Intent;
import androidx.core.content.pm.ShortcutInfoCompat;
import androidx.core.content.pm.ShortcutManagerCompat;
import androidx.core.graphics.drawable.IconCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Collections;

/**
 * The launcher shortcut « New note » (long press on the app icon), published
 * at every start, and the intent it shares with the home-screen widget:
 * heard as « newNote » by the web app, which owns where the note goes. The
 * event is retained until the app listens (cold start).
 *
 * A dynamic shortcut rather than a static one in res/xml/shortcuts.xml: the
 * system launches a static shortcut with FLAG_ACTIVITY_CLEAR_TASK, which would
 * rebuild the activity and reload the whole web app every time. A dynamic one
 * reaches the running singleTask activity through onNewIntent.
 */
@CapacitorPlugin(name = "AppShortcut")
public class AppShortcutPlugin extends Plugin {

    /** Opens the app on a new note: the launcher shortcut and the home-screen widget (NewNoteWidget). */
    static final String ACTION_NEW_NOTE = "com.aeronotes.app.action.NEW_NOTE";
    private static final String SHORTCUT_NEW_NOTE = "new_note";

    @Override
    public void load() {
        publishShortcuts();
        handleShortcutIntent(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        handleShortcutIntent(intent);
    }

    /** Re-published at each start, so the labels follow the phone's language. */
    private void publishShortcuts() {
        Context context = getContext();
        Intent intent = new Intent(ACTION_NEW_NOTE, null, context, MainActivity.class);
        ShortcutInfoCompat newNote = new ShortcutInfoCompat.Builder(context, SHORTCUT_NEW_NOTE)
            .setShortLabel(context.getString(R.string.new_note_label))
            .setLongLabel(context.getString(R.string.new_note_description))
            .setIcon(IconCompat.createWithResource(context, R.drawable.ic_shortcut_new_note))
            .setIntent(intent)
            .build();
        ShortcutManagerCompat.setDynamicShortcuts(context, Collections.singletonList(newNote));
    }

    private void handleShortcutIntent(Intent intent) {
        if (intent == null || !ACTION_NEW_NOTE.equals(intent.getAction())) return;
        // Consumed: a later recreation of the activity must not write another note.
        intent.setAction(Intent.ACTION_MAIN);
        // Also from the widget: Android asks for a report whenever the user does what the shortcut does.
        ShortcutManagerCompat.reportShortcutUsed(getContext(), SHORTCUT_NEW_NOTE);
        notifyListeners("newNote", new JSObject(), true);
    }
}
