package com.elsayed.personalradar;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** إعادة الجدولة بعد إعادة تشغيل الجهاز أو تحديث التطبيق. */
public class BootReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        PollScheduler.schedule(context.getApplicationContext());
    }
}
