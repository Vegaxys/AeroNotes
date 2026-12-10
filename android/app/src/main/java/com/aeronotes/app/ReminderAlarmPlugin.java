package com.aeronotes.app;

import android.app.Activity;
import android.app.NotificationManager;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.view.WindowManager;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The web app's handle on the native alarms (see `ReminderAlarms`): it sends
 * the full list of future alarms on every change, hears « alarm » when one
 * opens the app (event retained until the app listens, for a cold start from
 * the lock screen), and dismisses it once answered.
 */
@CapacitorPlugin(name = "ReminderAlarm")
public class ReminderAlarmPlugin extends Plugin {

    @Override
    public void load() {
        handleAlarmIntent(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        handleAlarmIntent(intent);
    }

    private void handleAlarmIntent(Intent intent) {
        if (intent == null) return;
        String key = intent.getStringExtra(ReminderAlarms.EXTRA_KEY);
        if (key == null) return;
        int id = intent.getIntExtra(ReminderAlarms.EXTRA_ID, 0);
        // Consumed: a later recreation of the activity must not ring the screen again.
        intent.removeExtra(ReminderAlarms.EXTRA_KEY);
        showOverLockScreen(true);
        JSObject data = new JSObject();
        data.put("key", key);
        data.put("id", id);
        notifyListeners("alarm", data, true);
    }

    /** While an alarm shows, the app appears over the lock screen and wakes the screen. */
    private void showOverLockScreen(boolean show) {
        Activity activity = getActivity();
        activity.runOnUiThread(() -> {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
                activity.setShowWhenLocked(show);
                activity.setTurnScreenOn(show);
            } else if (show) {
                activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
            } else {
                activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
            }
        });
    }

    /** { alarms: [{ id, key, at, title, body }] }: replaces every armed alarm. */
    @PluginMethod
    public void sync(PluginCall call) {
        JSArray alarms = call.getArray("alarms", new JSArray());
        List<ReminderAlarms.Alarm> list = new ArrayList<>();
        try {
            for (int i = 0; i < alarms.length(); i++) {
                JSONObject alarm = alarms.getJSONObject(i);
                list.add(ReminderAlarms.Alarm.fromJson(alarm));
            }
        } catch (JSONException error) {
            call.reject("Invalid alarm list", error);
            return;
        }
        ReminderAlarms.sync(getContext(), list);
        call.resolve();
    }

    /** { id }: the alarm was answered; stops it and lets the lock screen come back. */
    @PluginMethod
    public void dismiss(PluginCall call) {
        ReminderAlarms.dismiss(getContext(), call.getInt("id", 0));
        showOverLockScreen(false);
        call.resolve();
    }

    /** { allowed }: Android 14 lets the user (or the Play Store) refuse full-screen alarms. */
    @PluginMethod
    public void fullScreenAllowed(PluginCall call) {
        boolean allowed = Build.VERSION.SDK_INT < 34 || getContext().getSystemService(NotificationManager.class).canUseFullScreenIntent();
        JSObject result = new JSObject();
        result.put("allowed", allowed);
        call.resolve(result);
    }

    @PluginMethod
    public void openFullScreenSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 34) {
            Intent intent = new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:" + getContext().getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
        }
        call.resolve();
    }
}
