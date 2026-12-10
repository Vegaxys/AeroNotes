package com.aeronotes.app;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Reminders set as alarms (Figma A8), done natively because the notification
 * plugin can neither loop a sound until answered nor open the app over the
 * lock screen. The web app hands over the list of future alarms
 * (`ReminderAlarmPlugin.sync`); this class keeps it (to re-arm after a
 * reboot), arms the system alarm clock for each, and at ring time posts an
 * insistent full-screen notification that opens the alarm screen. Five
 * minutes without an answer, it goes quiet and stays as a plain notification.
 */
final class ReminderAlarms {

    static final String ACTION_FIRE = "com.aeronotes.app.ALARM_FIRE";
    static final String ACTION_QUIET = "com.aeronotes.app.ALARM_QUIET";
    /** Extra of the activity intent: the reminder key the alarm screen shows. */
    static final String EXTRA_KEY = "aeronotesAlarmKey";
    static final String EXTRA_ID = "aeronotesAlarmId";

    private static final String EXTRA_TITLE = "title";
    private static final String EXTRA_BODY = "body";
    private static final String CHANNEL_ID = "alarms";
    /** The plain channel the web app creates for reminders: the quiet notification goes there. */
    private static final String QUIET_CHANNEL_ID = "reminders";
    private static final String PREFS = "reminder_alarms";
    private static final String PREFS_ALARMS = "alarms";
    private static final long RING_MS = 5 * 60_000L;
    /** Request codes of the quiet-down alarms, apart from the ring ones (both use the notification id). */
    private static final int QUIET_OFFSET = 0x40000000;

    private ReminderAlarms() {}

    /** One alarm as the web app describes it. */
    static final class Alarm {
        final int id;
        final String key;
        final long at;
        final String title;
        final String body;

        Alarm(int id, String key, long at, String title, String body) {
            this.id = id;
            this.key = key;
            this.at = at;
            this.title = title;
            this.body = body;
        }

        JSONObject toJson() throws JSONException {
            return new JSONObject().put("id", id).put("key", key).put("at", at).put("title", title).put("body", body);
        }

        static Alarm fromJson(JSONObject json) {
            return new Alarm(json.optInt("id"), json.optString("key"), json.optLong("at"), json.optString("title"), json.optString("body"));
        }
    }

    /** Replaces the armed alarms by `alarms`: the ones gone are cancelled, the others (re)armed. */
    static void sync(Context context, List<Alarm> alarms) {
        for (Alarm previous : load(context)) cancelFire(context, previous.id);
        JSONArray stored = new JSONArray();
        for (Alarm alarm : alarms) {
            arm(context, alarm);
            try {
                stored.put(alarm.toJson());
            } catch (JSONException ignored) {
                // Only strings and numbers: cannot happen.
            }
        }
        prefs(context).edit().putString(PREFS_ALARMS, stored.toString()).apply();
    }

    /** After a reboot the system has forgotten every alarm: arm the stored future ones again. */
    static void rearm(Context context) {
        long now = System.currentTimeMillis();
        for (Alarm alarm : load(context)) {
            if (alarm.at > now) arm(context, alarm);
        }
    }

    static List<Alarm> load(Context context) {
        List<Alarm> alarms = new ArrayList<>();
        try {
            JSONArray stored = new JSONArray(prefs(context).getString(PREFS_ALARMS, "[]"));
            for (int i = 0; i < stored.length(); i++) alarms.add(Alarm.fromJson(stored.getJSONObject(i)));
        } catch (JSONException ignored) {
            // A corrupt list is dropped: the web app sends the full list again at its next change.
        }
        return alarms;
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static void arm(Context context, Alarm alarm) {
        AlarmManager manager = context.getSystemService(AlarmManager.class);
        PendingIntent fire = PendingIntent.getBroadcast(context, alarm.id, fireIntent(context, alarm), flags());
        // An alarm clock: exact even in Doze, and Android shows it as the next alarm.
        AlarmManager.AlarmClockInfo info = new AlarmManager.AlarmClockInfo(alarm.at, openIntent(context, alarm.key, alarm.id));
        manager.setAlarmClock(info, fire);
    }

    private static void cancelFire(Context context, int id) {
        AlarmManager manager = context.getSystemService(AlarmManager.class);
        Intent intent = new Intent(context, ReminderAlarmReceiver.class).setAction(ACTION_FIRE);
        manager.cancel(PendingIntent.getBroadcast(context, id, intent, flags()));
    }

    private static Intent fireIntent(Context context, Alarm alarm) {
        return new Intent(context, ReminderAlarmReceiver.class)
            .setAction(ACTION_FIRE)
            .putExtra(EXTRA_ID, alarm.id)
            .putExtra(EXTRA_KEY, alarm.key)
            .putExtra(EXTRA_TITLE, alarm.title)
            .putExtra(EXTRA_BODY, alarm.body);
    }

    /** Opens the app on the alarm screen of `key`. */
    private static PendingIntent openIntent(Context context, String key, int id) {
        Intent intent = new Intent(context, MainActivity.class)
            .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra(EXTRA_KEY, key)
            .putExtra(EXTRA_ID, id);
        return PendingIntent.getActivity(context, id, intent, flags());
    }

    private static int flags() {
        return PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
    }

    private static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel channel = new NotificationChannel(CHANNEL_ID, context.getString(R.string.alarm_channel), NotificationManager.IMPORTANCE_HIGH);
        Uri sound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
        if (sound == null) sound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
        channel.setSound(sound, new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
        channel.enableVibration(true);
        channel.setVibrationPattern(new long[] {0, 800, 600, 800, 600});
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        channel.setBypassDnd(true);
        manager.createNotificationChannel(channel);
    }

    /** Ring time: the insistent full-screen notification, and its quiet-down 5 minutes later. */
    static void ring(Context context, Intent fired) {
        int id = fired.getIntExtra(EXTRA_ID, 0);
        String key = fired.getStringExtra(EXTRA_KEY);
        if (key == null) return;
        ensureChannel(context);
        PendingIntent open = openIntent(context, key, id);
        Notification notification = new NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_reminder)
            .setColor(0xFF7C9DFF)
            .setContentTitle(fired.getStringExtra(EXTRA_TITLE))
            .setContentText(fired.getStringExtra(EXTRA_BODY))
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(open)
            .setFullScreenIntent(open, true)
            .setOngoing(true)
            .setAutoCancel(false)
            .build();
        // Insistent: the sound and vibration repeat until the notification goes away.
        notification.flags |= Notification.FLAG_INSISTENT;
        context.getSystemService(NotificationManager.class).notify(id, notification);

        Intent quiet = new Intent(fired).setClass(context, ReminderAlarmReceiver.class).setAction(ACTION_QUIET);
        PendingIntent quietIntent = PendingIntent.getBroadcast(context, QUIET_OFFSET + id, quiet, flags());
        context.getSystemService(AlarmManager.class).setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, System.currentTimeMillis() + RING_MS, quietIntent);
    }

    /** Five minutes without an answer: the same notification, silent, still opening the alarm screen. */
    static void quiet(Context context, Intent fired) {
        int id = fired.getIntExtra(EXTRA_ID, 0);
        String key = fired.getStringExtra(EXTRA_KEY);
        if (key == null) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (!isShowing(manager, id)) return; // already answered
        Notification notification = new NotificationCompat.Builder(context, QUIET_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_reminder)
            .setColor(0xFF7C9DFF)
            .setContentTitle(fired.getStringExtra(EXTRA_TITLE))
            .setContentText(fired.getStringExtra(EXTRA_BODY))
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setContentIntent(openIntent(context, key, id))
            .setSilent(true)
            .setAutoCancel(true)
            .build();
        manager.notify(id, notification);
    }

    private static boolean isShowing(NotificationManager manager, int id) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
        for (android.service.notification.StatusBarNotification shown : manager.getActiveNotifications()) {
            if (shown.getId() == id) return true;
        }
        return false;
    }

    /** The alarm was answered in the app: stop the sound and forget the quiet-down. */
    static void dismiss(Context context, int id) {
        context.getSystemService(NotificationManager.class).cancel(id);
        Intent quiet = new Intent(context, ReminderAlarmReceiver.class).setAction(ACTION_QUIET);
        context.getSystemService(AlarmManager.class).cancel(PendingIntent.getBroadcast(context, QUIET_OFFSET + id, quiet, flags()));
    }
}
