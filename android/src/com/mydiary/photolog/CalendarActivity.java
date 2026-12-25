package com.mydiary.photolog;

import android.content.Intent;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.List;
import java.util.Map;

/** 한 달을 사진으로 본다. 날짜를 누르면 그날의 기록이 열린다. */
public class CalendarActivity extends Screen {
    private YearMonth month = YearMonth.now();
    private LinearLayout box;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (state != null) month = YearMonth.parse(state.getString("month"));
        int p = Ui.dp(this, 16);
        box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(p, Ui.dp(this, 8), p, p);
        ScrollView s = new ScrollView(this);
        s.addView(box);
        setContentView(s);
    }
    @Override protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); out.putString("month", month.toString()); }
    @Override protected void onResume() { super.onResume(); draw(); }

    private void draw() {
        box.removeAllViews();
        box.addView(Ui.back(this));
        Map<LocalDate, List<Entry>> days = Look.byDay(Store.get(this).query(null, "taken"));
        LocalDate today = LocalDate.now();

        LinearLayout head = new LinearLayout(this);
        head.setGravity(Gravity.CENTER_VERTICAL);
        head.addView(Ui.bold(this, month.getYear() + "년 " + month.getMonthValue() + "월", 28, Ui.INK), new LinearLayout.LayoutParams(0, -2, 1));
        head.addView(arrow("‹", "이전 달", -1, true));
        head.addView(arrow("›", "다음 달", 1, month.isBefore(YearMonth.from(today))));
        box.addView(head);

        LinearLayout week = new LinearLayout(this);
        week.setPadding(0, Ui.dp(this, 14), 0, Ui.dp(this, 6));
        for (String d : new String[]{"일", "월", "화", "수", "목", "금", "토"}) {
            TextView t = Ui.text(this, d, 13, Ui.SUB);
            t.setGravity(Gravity.CENTER);
            week.addView(t, new LinearLayout.LayoutParams(0, -2, 1));
        }
        box.addView(week);

        int first = month.atDay(1).getDayOfWeek().getValue() % 7, photos = 0, wrote = 0, seen = 0;
        int[] moods = new int[3];
        int width = Math.min(getResources().getDisplayMetrics().widthPixels, Ui.dp(this, 640)) - Ui.dp(this, 32), side = width / 7;
        LinearLayout row = null;
        for (int i = 0; i < first + month.lengthOfMonth() || i % 7 != 0; i++) {
            if (i % 7 == 0) { row = new LinearLayout(this); box.addView(row, new LinearLayout.LayoutParams(width, side)); }
            int n = i - first + 1;
            LocalDate d = n < 1 || n > month.lengthOfMonth() ? null : month.atDay(n);
            List<Entry> list = d == null ? null : days.get(d);
            row.addView(cell(d, list, today), new LinearLayout.LayoutParams(0, -1, 1));
            if (list == null) continue;
            seen++;
            photos += list.size();
            boolean text = false;
            for (Entry e : list) {
                if (!e.text.isEmpty()) text = true;
                for (int m = 0; m < 3; m++) if (EditActivity.MOODS[m].equals(e.mood)) moods[m]++;
            }
            if (text) wrote++;
        }

        LinearLayout sums = new LinearLayout(this);
        sums.setPadding(0, Ui.dp(this, 20), 0, 0);
        sum(sums, Look.run(days.keySet(), today) + "일", "이어서 기록");
        sum(sums, photos + "장", "이 달의 사진");
        sum(sums, wrote + "일", "글을 쓴 날");
        box.addView(sums);
        if (moods[0] + moods[1] + moods[2] > 0) {
            TextView m = Ui.text(this, "이 달의 기분   😊 " + moods[0] + "   😐 " + moods[1] + "   😔 " + moods[2], 16, Ui.INK);
            m.setGravity(Gravity.CENTER);
            m.setPadding(0, Ui.dp(this, 18), 0, 0);
            box.addView(m);
        }
        if (seen == 0) {
            TextView none = Ui.text(this, "이 달에는 아직 기록이 없어요.", 15, Ui.SUB);
            none.setGravity(Gravity.CENTER);
            none.setPadding(0, Ui.dp(this, 18), 0, 0);
            box.addView(none);
        }
    }

    private View arrow(String s, String name, int by, boolean on) {
        TextView t = Ui.bold(this, s, 30, on ? Ui.INK : Ui.SOFT);
        t.setGravity(Gravity.CENTER);
        t.setContentDescription(name);
        t.setEnabled(on);
        if (on) t.setOnClickListener(v -> { month = month.plusMonths(by); draw(); });
        t.setLayoutParams(new LinearLayout.LayoutParams(Ui.dp(this, 48), Ui.dp(this, 48)));
        return t;
    }

    private void sum(LinearLayout to, String big, String small) {
        LinearLayout b = new LinearLayout(this);
        b.setOrientation(LinearLayout.VERTICAL);
        b.setGravity(Gravity.CENTER);
        b.setPadding(0, Ui.dp(this, 14), 0, Ui.dp(this, 14));
        b.setBackground(Ui.round(this, Ui.SOFT, 18));
        TextView x = Ui.bold(this, big, 20, Ui.INK), y = Ui.text(this, small, 13, Ui.SUB);
        x.setGravity(Gravity.CENTER);
        y.setGravity(Gravity.CENTER);
        b.addView(x);
        b.addView(y);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, -2, 1);
        if (to.getChildCount() > 0) lp.leftMargin = Ui.dp(this, 8);
        to.addView(b, lp);
    }

    private View cell(LocalDate d, List<Entry> list, LocalDate today) {
        FrameLayout out = new FrameLayout(this);
        int g = Ui.dp(this, 2);
        out.setPadding(g, g, g, g);
        if (d == null) return out;
        FrameLayout in = new FrameLayout(this);
        out.addView(in, new FrameLayout.LayoutParams(-1, -1));
        boolean now = d.equals(today);
        TextView n = Ui.bold(this, String.valueOf(d.getDayOfMonth()), 13, list != null ? 0xFFFFFFFF : now ? Ui.ACCENT : d.isAfter(today) ? Ui.SOFT : Ui.SUB);
        if (list != null) {
            Ui.clip(in, 10);
            ImageView img = new ImageView(this);
            img.setScaleType(ImageView.ScaleType.CENTER_CROP);
            img.setColorFilter(0x40000000);
            in.addView(img, new FrameLayout.LayoutParams(-1, -1));
            Ui.load(img, Look.cover(list), 220);
            in.setContentDescription(d.getMonthValue() + "월 " + d.getDayOfMonth() + "일, 기록 " + list.size() + "개");
            String key = list.get(0).day();
            in.setOnClickListener(v -> startActivity(new Intent(this, MainActivity.class).putExtra("day", key)));
        }
        in.addView(n, new FrameLayout.LayoutParams(-2, -2, Gravity.CENTER));
        return out;
    }
}
