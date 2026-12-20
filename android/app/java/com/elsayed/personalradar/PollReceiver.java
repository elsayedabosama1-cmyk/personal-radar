package com.elsayed.personalradar;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** يستيقظ دوريًا فيسأل الـWorker عن تنبيهات جديدة ويعرضها. */
public class PollReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(final Context context, Intent intent) {
        final PendingResult result = goAsync();
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    Api.poll(context.getApplicationContext());
                } finally {
                    result.finish();
                }
            }
        }).start();
    }
}
