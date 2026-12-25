package com.mydiary.photolog;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.view.View;
import android.widget.RemoteViews;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

/** 홈 화면 위젯: 오늘 찍은 사진, 없으면 몇 년 전 오늘, 그것도 없으면 가장 최근 사진 */
public class Widget extends AppWidgetProvider {
    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        PendingResult wait = goAsync();
        new Thread(() -> { try { draw(c, m, ids); } finally { wait.finish(); } }).start();
    }

    /** 화면을 막지 않는 곳에서 부른다 */
    static void refresh(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        if (m == null) return; // 위젯이 없는 기기
        int[] ids = m.getAppWidgetIds(new ComponentName(c, Widget.class));
        if (ids.length > 0) draw(c, m, ids);
    }

    private static void draw(Context c, AppWidgetManager m, int[] ids) {
        Map<LocalDate, List<Entry>> days = Look.byDay(Store.get(c).query(null, "taken"));
        LocalDate today = LocalDate.now();
        List<Entry> list = days.get(today);
        String title = list == null ? "" : "오늘 " + list.size() + "장";
        if (list == null) for (Map.Entry<Integer, List<Entry>> old : Look.memories(days, today).entrySet()) {
            list = old.getValue();
            title = old.getKey() + "년 전 오늘";
            break;
        }
        if (list == null && !days.isEmpty()) {
            LocalDate last = java.util.Collections.max(days.keySet());
            list = days.get(last);
            title = last.getMonthValue() + "월 " + last.getDayOfMonth() + "일";
        }
        // 일기를 잠갔으면 홈 화면에도 사진을 보이지 않는다
        boolean hide = Screen.lockOn(c);
        Entry e = list == null ? null : Look.cover(list);
        Bitmap b = e == null || hide ? null : Ui.decode(c, e, 480);
        int run = Look.run(days.keySet(), today);
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget);
        v.setViewVisibility(R.id.photo, b == null ? View.GONE : View.VISIBLE);
        if (b != null) v.setImageViewBitmap(R.id.photo, b);
        v.setTextViewText(R.id.title, e == null ? "오늘의 첫 사진을 찍어 보세요" : title);
        v.setTextViewText(R.id.sub, run > 1 ? run + "일째 이어서 기록 중" : e == null || hide ? "찍으면 일기" : e.where());
        Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP);
        v.setOnClickPendingIntent(android.R.id.background, PendingIntent.getActivity(c, 2, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        m.updateAppWidget(ids, v);
    }
}
