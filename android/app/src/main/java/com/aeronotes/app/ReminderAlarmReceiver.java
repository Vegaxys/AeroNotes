package com.aeronotes.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** System side of the alarms: ring time, quiet-down after 5 minutes, and re-arming after a reboot. */
public class ReminderAlarmReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        if (ReminderAlarms.ACTION_FIRE.equals(action)) ReminderAlarms.ring(context, intent);
        else if (ReminderAlarms.ACTION_QUIET.equals(action)) ReminderAlarms.quiet(context, intent);
        else if (Intent.ACTION_BOOT_COMPLETED.equals(action) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
            ReminderAlarms.rearm(context);
        }
    }
}
