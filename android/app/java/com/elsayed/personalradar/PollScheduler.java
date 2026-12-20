package com.elsayed.personalradar;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

/** جدولة الفحص الدوري. أندرويد قد يؤجل التنفيذ في وضع توفير البطارية (Doze). */
final class PollScheduler {

    private static final int REQUEST_CODE = 1001;
    private static final long INTERVAL_MS = AlarmManager.INTERVAL_FIFTEEN_MINUTES;

    private PollScheduler() {}

    static void schedule(Context ctx) {
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        Intent intent = new Intent(ctx, PollReceiver.class);
        PendingIntent pending = PendingIntent.getBroadcast(
                ctx,
                REQUEST_CODE,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        long first = System.currentTimeMillis() + 60_000L;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            // setInexactRepeating لا يحتاج استثناء من توفير البطارية، ويُجمَّع مع تنبيهات النظام.
            am.setInexactRepeating(AlarmManager.RTC_WAKEUP, first, INTERVAL_MS, pending);
        } else {
            am.setInexactRepeating(AlarmManager.RTC_WAKEUP, first, INTERVAL_MS, pending);
        }
    }
}
