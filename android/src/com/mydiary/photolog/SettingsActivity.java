package com.mydiary.photolog;

import android.Manifest;
import android.app.AlertDialog;
import android.app.NotificationManager;
import android.app.TimePickerDialog;
import android.appwidget.AppWidgetManager;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.Gravity;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;
import android.widget.Toast;
import java.util.Locale;

public class SettingsActivity extends Screen {
    private LinearLayout box;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        int p = Ui.dp(this, 20);
        box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(p, Ui.dp(this, 8), p, p);
        ScrollView s = new ScrollView(this);
        s.addView(box);
        setContentView(s);
    }
    @Override protected void onResume() { super.onResume(); draw(); }

    private void draw() {
        SharedPreferences prefs = Importer.prefs(this);
        box.removeAllViews();
        box.addView(Ui.back(this));
        TextView title = Ui.bold(this, "설정", 28, Ui.INK);
        title.setPadding(0, 0, 0, Ui.dp(this, 10));
        box.addView(title);
        row("구글 드라이브 저장", Cloud.account(this) == null ? "연결 안 됨. 지금은 이 폰에만 저장돼요" : Cloud.account(this)).setOnClickListener(v -> startActivity(new Intent(this, CloudActivity.class)));
        row("담을 앨범", "갤러리에서 일기에 담을 앨범을 골라요").setOnClickListener(v -> startActivity(new Intent(this, AlbumsActivity.class)));
        Switch location = toggle("사진 위치 함께 저장", "기본 꺼짐. 켜면 새로 가져오는 사진·영상의 GPS 좌표도 일기와 Drive에 저장해 장소 이름을 찾아요. 이미 저장한 위치에는 영향을 주지 않아요.", prefs.getBoolean("location_on", false));
        location.setOnCheckedChangeListener((b, on) -> {
            if (on && Build.VERSION.SDK_INT >= 29 && checkSelfPermission(Manifest.permission.ACCESS_MEDIA_LOCATION) != PackageManager.PERMISSION_GRANTED) {
                b.setChecked(false);
                requestPermissions(new String[]{Manifest.permission.ACCESS_MEDIA_LOCATION}, 2);
                return;
            }
            prefs.edit().putBoolean("location_on", on).apply();
        });
        row("지난 사진 가져오기", "예전에 찍은 사진으로 달력을 채워요").setOnClickListener(v -> past(this));

        Switch lock = toggle("일기 잠그기", "휴대폰의 지문이나 비밀번호로 열어요", lockOn(this));
        lock.setOnCheckedChangeListener((b, on) -> {
            if (on && !canLock(this)) {
                b.setChecked(false);
                Toast.makeText(this, "먼저 휴대폰 설정에서 화면 잠금을 켜 주세요.", Toast.LENGTH_LONG).show();
            } else setLock(this, on);
        });

        boolean on = Evening.on(this);
        Switch evening = toggle("저녁에 한 줄 알림", "사진은 찍었는데 글을 안 쓴 날에만 울려요", on);
        evening.setOnCheckedChangeListener((b, want) -> {
            if (!want) { Evening.set(this, false); draw(); return; }
            if (allowed()) { Evening.set(this, true); draw(); return; }
            if (Build.VERSION.SDK_INT >= 33) requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1);
            else blocked();
        });
        if (on) {
            int h = prefs.getInt("hour", 21), m = prefs.getInt("minute", 0);
            row("알림 시각", String.format(Locale.KOREA, "%s %d:%02d", h < 12 ? "오전" : "오후", h % 12 == 0 ? 12 : h % 12, m)).setOnClickListener(v ->
                    new TimePickerDialog(this, (t, hour, minute) -> {
                        prefs.edit().putInt("hour", hour).putInt("minute", minute).apply();
                        Evening.schedule(this);
                        draw();
                    }, h, m, false).show());
        }
        row("홈 화면에 위젯 놓기", "오늘 찍은 사진이나 몇 년 전 오늘이 보여요").setOnClickListener(v -> {
            AppWidgetManager w = AppWidgetManager.getInstance(this);
            if (w == null || !w.isRequestPinAppWidgetSupported() || !w.requestPinAppWidget(new ComponentName(this, Widget.class), null, null))
                Toast.makeText(this, "홈 화면을 길게 누르고 위젯 목록에서 찍으면 일기를 골라 주세요.", Toast.LENGTH_LONG).show();
        });
        row("개인정보 처리방침", "photo-diary-beta.vercel.app").setOnClickListener(v -> web("https://photo-diary-beta.vercel.app/privacy.html"));
        TextView version = Ui.text(this, "버전 " + BuildConfig.VERSION_NAME, 13, Ui.SUB);
        version.setPadding(0, Ui.dp(this, 20), 0, 0);
        box.addView(version);
    }

    private LinearLayout row(String name, String about) {
        LinearLayout r = new LinearLayout(this);
        r.setOrientation(LinearLayout.VERTICAL);
        r.setGravity(Gravity.CENTER_VERTICAL);
        r.setMinimumHeight(Ui.dp(this, 64));
        r.setPadding(0, Ui.dp(this, 10), 0, Ui.dp(this, 10));
        r.addView(Ui.text(this, name, 17, Ui.INK));
        r.addView(Ui.text(this, about, 14, Ui.SUB));
        box.addView(r);
        return r;
    }

    private Switch toggle(String name, String about, boolean on) {
        LinearLayout r = row(name, about);
        box.removeView(r);
        LinearLayout line = new LinearLayout(this);
        line.setGravity(Gravity.CENTER_VERTICAL);
        line.addView(r, new LinearLayout.LayoutParams(0, -2, 1));
        Switch s = new Switch(this);
        s.setContentDescription(name);
        s.setMinHeight(Ui.dp(this, 48));
        s.setMinWidth(Ui.dp(this, 56));
        s.setChecked(on);
        r.setOnClickListener(v -> s.toggle());
        line.addView(s);
        box.addView(line);
        return s;
    }

    /** 첫 화면과 설정에서 함께 쓴다 */
    static void past(android.app.Activity c) {
        String[] names = {"최근 한 달", "최근 1년", "모두"};
        long day = 86_400L, now = System.currentTimeMillis() / 1000;
        long[] since = {now - 31 * day, now - 366 * day, 1};
        new AlertDialog.Builder(c).setTitle("언제부터 담을까요?")
                .setItems(names, (d, i) -> {
                    SharedPreferences p = Importer.prefs(c);
                    p.edit().putLong("since", Math.min(Importer.since(c), since[i])).putBoolean("on", true).apply();
                    Toast.makeText(c, "가져오는 중이에요. 사진이 많으면 몇 분 걸려요.", Toast.LENGTH_LONG).show();
                    if (c instanceof MainActivity) ((MainActivity) c).refresh();
                    else c.finish(); // 첫 화면이 바로 가져오기를 시작한다
                })
                .setNegativeButton("취소", null).show();
    }

    private boolean allowed() { return getSystemService(NotificationManager.class).areNotificationsEnabled(); }
    private void blocked() {
        new AlertDialog.Builder(this).setMessage("휴대폰 설정에서 이 앱의 알림이 꺼져 있어요. 켜러 갈까요?")
                .setNegativeButton("취소", null)
                .setPositiveButton("설정 열기", (d, w) -> startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName())))
                .setOnDismissListener(d -> draw()).show();
    }
    @Override public void onRequestPermissionsResult(int code, String[] p, int[] r) {
        if (code == 2) {
            boolean granted = r.length > 0 && r[0] == PackageManager.PERMISSION_GRANTED;
            Importer.prefs(this).edit().putBoolean("location_on", granted).apply();
            if (!granted) Toast.makeText(this, "위치 권한을 허용하지 않아 사진 위치는 저장하지 않아요.", Toast.LENGTH_LONG).show();
            draw();
            return;
        }
        if (r.length > 0 && r[0] == PackageManager.PERMISSION_GRANTED) { Evening.set(this, true); draw(); }
        else blocked();
    }
    private void web(String url) {
        try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))); }
        catch (ActivityNotFoundException e) { Toast.makeText(this, url, Toast.LENGTH_LONG).show(); }
    }
}
