package com.mydiary.photolog;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class BootReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        if (Importer.isOn(c)) ImportJob.schedule(c);
        Evening.schedule(c);
    }
}
