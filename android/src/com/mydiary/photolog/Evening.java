package com.mydiary.photolog;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.List;

/** 저녁 알림: 오늘 사진은 있는데 글이 없을 때만. */
public class Evening extends BroadcastReceiver {
    static final String RING = "com.mydiary.photolog.RING";

    static boolean on(Context c) { return Importer.prefs(c).getBoolean("evening", false) && c.getSystemService(NotificationManager.class).areNotificationsEnabled(); }
    static void set(Context c, boolean on) {
        Importer.prefs(c).edit().putBoolean("evening", on).apply();
        schedule(c);
    }

    static void schedule(Context c) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        PendingIntent pi = PendingIntent.getBroadcast(c, 0, new Intent(c, Evening.class).setAction(RING), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        if (!Importer.prefs(c).getBoolean("evening", false)) { am.cancel(pi); return; }
        LocalDateTime now = LocalDateTime.now(), at = now.toLocalDate().atTime(Importer.prefs(c).getInt("hour", 21), Importer.prefs(c).getInt("minute", 0));
        if (!at.isAfter(now)) at = at.plusDays(1);
        am.setWindow(AlarmManager.RTC_WAKEUP, at.atZone(ZoneId.systemDefault()).toInstant().toEpochMilli(), 10 * 60_000L, pi);
    }

    @Override public void onReceive(Context c, Intent i) {
        PendingResult wait = goAsync();
        new Thread(() -> {
            try {
                Importer.run(c);
                if (RING.equals(i.getAction())) ring(c);
            } finally {
                schedule(c);
                wait.finish();
            }
        }).start();
    }

    private static void ring(Context c) {
        List<Entry> today = Look.byDay(Store.get(c).query(null, "taken")).get(LocalDate.now());
        if (today == null || !on(c)) return;
        for (Entry e : today) if (!e.text.isEmpty()) return;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel("evening", "저녁에 한 줄 알림", NotificationManager.IMPORTANCE_DEFAULT));
        // 잠금 화면에는 사진이나 글을 보이지 않는다
        Intent open = new Intent(c, EditActivity.class).putExtra("id", Look.cover(today).id);
        nm.notify(1, new Notification.Builder(c, "evening").setSmallIcon(R.drawable.ic_mark).setColor(Ui.ACCENT)
                .setContentTitle("오늘 " + today.size() + "장을 찍었어요").setContentText("한 줄만 남겨 볼까요?")
                .setContentIntent(PendingIntent.getActivity(c, 1, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE))
                .setAutoCancel(true).build());
    }
}
