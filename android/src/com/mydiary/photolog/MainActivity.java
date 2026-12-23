package com.mydiary.photolog;

import android.app.Activity;
import android.content.Intent;
import android.database.ContentObserver;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.provider.MediaStore;
import android.provider.Settings;
import android.view.View;
import android.view.ViewGroup;
import android.widget.BaseAdapter;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.TextView;
import java.util.ArrayList;
import java.util.List;

public class MainActivity extends Activity {
    private final List<Object> rows = new ArrayList<Object>(); // String(날짜) 또는 Entry
    private final Handler handler = new Handler();
    private TextView auto, todo, permit, hint;
    private boolean onlyTodo;
    private BaseAdapter adapter;

    private final Runnable importNow = new Runnable() {
        @Override public void run() {
            new Thread() {
                @Override public void run() {
                    Importer.run(MainActivity.this);
                    SyncJob.schedule(MainActivity.this);
                    runOnUiThread(new Runnable() { @Override public void run() { reload(); } });
                }
            }.start();
        }
    };
    private final ContentObserver observer = new ContentObserver(handler) {
        @Override public void onChange(boolean self) {
            handler.removeCallbacks(importNow);
            handler.postDelayed(importNow, 1500);
        }
    };

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        int p = Ui.dp(this, 20);
        FrameLayout frame = new FrameLayout(this);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        frame.addView(root);

        LinearLayout top = new LinearLayout(this);
        top.setOrientation(LinearLayout.VERTICAL);
        top.setPadding(p, p, p, Ui.dp(this, 8));
        top.addView(Ui.bold(this, "찍으면 일기", 28, Ui.INK));
        LinearLayout bar = new LinearLayout(this);
        bar.setPadding(0, Ui.dp(this, 12), 0, 0);
        auto = Ui.pill(this, "");
        todo = Ui.pill(this, "글 안 쓴 것만");
        bar.addView(auto);
        LinearLayout.LayoutParams gap = new LinearLayout.LayoutParams(-2, -2);
        gap.leftMargin = Ui.dp(this, 8);
        bar.addView(todo, gap);
        TextView pc = Ui.pill(this, "드라이브 저장");
        TextView albums = Ui.pill(this, "담을 앨범");
        pc.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { startActivity(new Intent(MainActivity.this, CloudActivity.class)); }
        });
        albums.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { startActivity(new Intent(MainActivity.this, AlbumsActivity.class)); }
        });
        bar.addView(pc, gap);
        bar.addView(albums, gap);
        android.widget.HorizontalScrollView slide = new android.widget.HorizontalScrollView(this);
        slide.setHorizontalScrollBarEnabled(false);
        slide.addView(bar);
        top.addView(slide);
        hint = Ui.text(this, "", 14, Ui.SUB);
        hint.setPadding(0, Ui.dp(this, 10), 0, 0);
        top.addView(hint);
        permit = Ui.pill(this, "사진 접근 ‘모두 허용’ 하기");
        permit.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) {
                startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())));
            }
        });
        top.addView(permit);
        root.addView(top);
        auto.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { toggle(); }
        });
        todo.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { onlyTodo = !onlyTodo; reload(); }
        });

        ListView list = new ListView(this);
        list.setDivider(null);
        list.setSelector(android.R.color.transparent);
        list.setPadding(p, 0, p, Ui.dp(this, 110));
        list.setClipToPadding(false);
        list.setVerticalScrollBarEnabled(false);
        adapter = new Rows();
        list.setAdapter(adapter);
        root.addView(list, new LinearLayout.LayoutParams(-1, 0, 1));

        // 휴대폰 기본 카메라를 연다. 찍은 사진은 자동으로 들어온다.
        TextView shoot = Ui.pill(this, "●  사진 찍기");
        Ui.select(shoot, true);
        shoot.setBackground(Ui.round(this, Ui.ACCENT, 100));
        shoot.setTextSize(17);
        shoot.setPadding(Ui.dp(this, 32), Ui.dp(this, 17), Ui.dp(this, 32), Ui.dp(this, 17));
        shoot.setElevation(Ui.dp(this, 6));
        shoot.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) {
                try { startActivity(new Intent(MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA)); }
                catch (Exception e) { hint.setText("카메라 앱을 열지 못했어요. 직접 열어서 찍어 주세요."); }
            }
        });
        FrameLayout.LayoutParams at = new FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
        at.bottomMargin = p;
        frame.addView(shoot, at);
        setContentView(frame);
        ask();
    }

    private void ask() {
        List<String> need = new ArrayList<String>();
        if (Build.VERSION.SDK_INT >= 33) {
            need.add("android.permission.READ_MEDIA_IMAGES");
            need.add("android.permission.READ_MEDIA_VIDEO");
        } else need.add("android.permission.READ_EXTERNAL_STORAGE");
        if (Build.VERSION.SDK_INT >= 29) need.add("android.permission.ACCESS_MEDIA_LOCATION");
        requestPermissions(need.toArray(new String[0]), 1);
    }

    @Override public void onRequestPermissionsResult(int code, String[] p, int[] r) { refresh(); }

    @Override protected void onResume() {
        super.onResume();
        getContentResolver().registerContentObserver(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, true, observer);
        getContentResolver().registerContentObserver(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, true, observer);
        SyncJob.onChange = new Runnable() { @Override public void run() { reload(); } };
        refresh();
    }
    @Override protected void onPause() {
        super.onPause();
        SyncJob.onChange = null;
        getContentResolver().unregisterContentObserver(observer);
    }

    private void refresh() {
        if (Importer.isOn(this) && Importer.allowed(this)) ImportJob.schedule(this);
        reload();
        importNow.run();
    }

    private void toggle() {
        final boolean on = !Importer.isOn(this);
        if (on) {
            Importer.prefs(this).edit().putBoolean("on", true).putLong("since", System.currentTimeMillis() / 1000).apply();
            refresh();
        } else {
            auto.setEnabled(false);
            new Thread() {
                @Override public void run() {
                    Importer.run(MainActivity.this); // 끄기 전까지 찍은 것은 담아 둔다
                    Importer.prefs(MainActivity.this).edit().putBoolean("on", false).apply();
                    runOnUiThread(new Runnable() { @Override public void run() { auto.setEnabled(true); reload(); } });
                }
            }.start();
        }
    }

    private void reload() {
        boolean ok = Importer.allowed(this);
        permit.setVisibility(ok ? View.GONE : View.VISIBLE);
        auto.setText(Importer.isOn(this) ? "● 자동 기록 중" : "○ 자동 기록 꺼짐");
        auto.setTextColor(Importer.isOn(this) ? Ui.ACCENT : Ui.SUB);
        Ui.select(todo, onlyTodo);
        rows.clear();
        String day = "";
        for (Entry e : Store.get(this).query(onlyTodo ? "text=''" : null, "taken DESC")) {
            if (!e.day().equals(day)) { day = e.day(); rows.add(day); }
            rows.add(e);
        }
        hint.setText(!ok ? "사진 접근을 허용해야 자동으로 담을 수 있어요."
                : !rows.isEmpty() ? "" : onlyTodo ? "모든 순간에 글을 남겼어요." : "아직 기록이 없어요.\n사진을 찍으면 여기에 자동으로 쌓여요.");
        hint.setVisibility(hint.length() > 0 ? View.VISIBLE : View.GONE);
        adapter.notifyDataSetChanged();
    }

    private class Rows extends BaseAdapter {
        @Override public int getCount() { return rows.size(); }
        @Override public Object getItem(int i) { return rows.get(i); }
        @Override public long getItemId(int i) { return i; }

        @Override public View getView(int i, View old, ViewGroup parent) {
            final MainActivity c = MainActivity.this;
            LinearLayout box = new LinearLayout(c);
            if (rows.get(i) instanceof String) {
                final String day = (String) rows.get(i);
                box.setGravity(Gravity.CENTER_VERTICAL);
                box.setPadding(0, Ui.dp(c, 20), 0, Ui.dp(c, 12));
                box.addView(Ui.bold(c, day.substring(day.indexOf(' ') + 1), 20, Ui.INK), new LinearLayout.LayoutParams(0, -2, 1));
                TextView play = Ui.pill(c, "▶ 하루 보기");
                play.setOnClickListener(new View.OnClickListener() {
                    @Override public void onClick(View v) {
                        startActivity(new Intent(c, PlayActivity.class).putExtra("day", day));
                    }
                });
                box.addView(play);
                return box;
            }
            final Entry e = (Entry) rows.get(i);
            box.setOrientation(LinearLayout.VERTICAL);
            box.setPadding(0, 0, 0, Ui.dp(c, 22));

            // 사진 위에 시간과 장소를 얹는다
            FrameLayout photo = new FrameLayout(c);
            Ui.clip(photo, 22);
            ImageView img = new ImageView(c);
            img.setScaleType(ImageView.ScaleType.CENTER_CROP);
            photo.addView(img, new FrameLayout.LayoutParams(-1, -1));
            Ui.load(img, e, 1080);
            LinearLayout over = new LinearLayout(c);
            over.setOrientation(LinearLayout.VERTICAL);
            over.setPadding(Ui.dp(c, 18), Ui.dp(c, 48), Ui.dp(c, 18), Ui.dp(c, 16));
            over.setBackground(new GradientDrawable(GradientDrawable.Orientation.BOTTOM_TOP, new int[]{0xB0000000, 0}));
            over.addView(Ui.bold(c, e.time(), 26, 0xFFFFFFFF));
            over.addView(Ui.text(c, e.where(), 14, 0xE6FFFFFF));
            photo.addView(over, new FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM));
            if (e.video) {
                TextView tag = Ui.text(c, "▶ 영상", 12, 0xFFFFFFFF);
                tag.setBackground(Ui.round(c, 0x99000000, 100));
                tag.setPadding(Ui.dp(c, 10), Ui.dp(c, 4), Ui.dp(c, 10), Ui.dp(c, 4));
                FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(-2, -2, Gravity.TOP | Gravity.RIGHT);
                lp.setMargins(0, Ui.dp(c, 12), Ui.dp(c, 12), 0);
                photo.addView(tag, lp);
            }
            int width = c.getResources().getDisplayMetrics().widthPixels - Ui.dp(c, 40);
            box.addView(photo, new LinearLayout.LayoutParams(-1, width * 5 / 4));

            String note = (e.mood.length() > 0 ? e.mood.split(" ")[0] + "  " : "") + e.text;
            if (note.length() > 0) {
                TextView t = Ui.text(c, note, 16, Ui.INK);
                t.setLineSpacing(0, 1.3f);
                t.setPadding(Ui.dp(c, 4), Ui.dp(c, 10), Ui.dp(c, 4), 0);
                box.addView(t);
            }
            box.setOnClickListener(new View.OnClickListener() {
                @Override public void onClick(View v) {
                    startActivity(new Intent(c, EditActivity.class).putExtra("id", e.id));
                }
            });
            return box;
        }
    }
}
