package com.jexi.assistant;

import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

/** Lets the assistant read the notifications currently on the phone (only after the user enables it in system settings). */
public class JexiNotificationListener extends NotificationListenerService {

    public static volatile JexiNotificationListener instance;

    @Override
    public void onListenerConnected() {
        super.onListenerConnected();
        instance = this;
    }

    @Override
    public void onListenerDisconnected() {
        instance = null;
        super.onListenerDisconnected();
    }

    @Override
    public void onDestroy() {
        instance = null;
        super.onDestroy();
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
    }

    @Override
    public void onNotificationRemoved(StatusBarNotification sbn) {
    }
}
