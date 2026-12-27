package com.mydiary.photolog;

import android.media.MediaPlayer;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.VideoView;
import java.util.ArrayList;
import java.util.List;

/** 하루를 시간순으로 이어 보여 준다. 왼쪽을 누르면 이전, 오른쪽은 다음. */
public class PlayActivity extends Screen {
    private final List<Entry> reel = new ArrayList<Entry>();
    private final Handler handler = new Handler();
    private FrameLayout stage;
    private TextView caption;
    private LinearLayout progress;
    private int pos;
    private final Runnable next = new Runnable() { @Override public void run() { step(1); } };

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        for (Entry e : Store.get(this).query(null, "taken"))
            if (e.day().equals(getIntent().getStringExtra("day"))) reel.add(e);
        if (reel.isEmpty()) { finish(); return; }
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0xFF000000);
        stage = new FrameLayout(this);
        root.addView(stage);
        caption = Ui.text(this, "", 18, 0xFFFFFFFF);
        int p = Ui.dp(this, 20);
        caption.setPadding(p, p, p, p);
        caption.setBackgroundColor(0x99000000);
        root.addView(caption, new FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM));
        View touch = new View(this);
        final int[] direction = {1};
        touch.setContentDescription("다음 사진");
        touch.setOnClickListener(v -> { step(direction[0]); direction[0] = 1; });
        touch.setOnTouchListener(new View.OnTouchListener() {
            @Override public boolean onTouch(View v, MotionEvent ev) {
                if (ev.getAction() == MotionEvent.ACTION_UP) {
                    direction[0] = ev.getX() < v.getWidth() / 3f ? -1 : 1;
                    v.performClick();
                }
                return true;
            }
        });
        root.addView(touch);
        TextView close = Ui.bold(this, "✕", 22, 0xFFFFFFFF); // 누르는 층 위에 있어야 눌린다
        close.setGravity(Gravity.CENTER);
        close.setContentDescription("닫기");
        close.setOnClickListener(v -> finish());
        FrameLayout.LayoutParams corner = new FrameLayout.LayoutParams(Ui.dp(this, 56), Ui.dp(this, 56), Gravity.TOP | Gravity.END);
        corner.topMargin = Ui.dp(this, 14);
        root.addView(close, corner);
        progress = new LinearLayout(this);
        progress.setPadding(Ui.dp(this, 10), Ui.dp(this, 10), Ui.dp(this, 10), 0);
        for (int i = 0; i < reel.size(); i++) {
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, Ui.dp(this, 3), 1);
            lp.rightMargin = lp.leftMargin = reel.size() > 40 ? 0 : Ui.dp(this, 2);
            progress.addView(new View(this), lp);
        }
        root.addView(progress, new FrameLayout.LayoutParams(-1, -2, Gravity.TOP));
        setContentView(root);
        pos = state != null ? state.getInt("pos") : 0;
    }

    private void show() {
        handler.removeCallbacks(next);
        stage.removeAllViews();
        Entry e = reel.get(pos);
        for (int i = 0; i < progress.getChildCount(); i++)
            progress.getChildAt(i).setBackgroundColor(i <= pos ? 0xFFFFFFFF : 0x55FFFFFF);
        caption.setText(getString(R.string.play_caption, e.time(), e.where(), e.text.length() > 0 ? "\n" + e.text : ""));
        FrameLayout.LayoutParams fit = new FrameLayout.LayoutParams(-1, -1, Gravity.CENTER);
        if (e.video) {
            VideoView v = new VideoView(this);
            stage.addView(v, fit);
            v.setOnCompletionListener(new MediaPlayer.OnCompletionListener() {
                @Override public void onCompletion(MediaPlayer m) { step(1); }
            });
            v.setOnErrorListener(new MediaPlayer.OnErrorListener() {
                @Override public boolean onError(MediaPlayer m, int a, int b) { handler.postDelayed(next, 1000); return true; }
            });
            boolean here = !e.uri.startsWith("cloud:");
            if (here) try { getContentResolver().openAssetFileDescriptor(Uri.parse(e.uri), "r").close(); } catch (Exception x) { here = false; }
            Drive drive = here ? null : Cloud.drive(this);
            if (drive == null) { v.setVideoURI(Uri.parse(e.uri)); v.start(); }
            else fromDrive(v, drive, e.uuid);
        } else {
            ImageView img = new ImageView(this);
            stage.addView(img, fit);
            Ui.load(img, e, 1600);
            handler.postDelayed(next, 3500);
        }
    }

    /** 폰에 원본이 없는 영상은 드라이브에서 바로 튼다. */
    private void fromDrive(final VideoView v, final Drive drive, final String uuid) {
        new Thread() {
            @Override public void run() {
                String id = Store.get(PlayActivity.this).find(uuid, SyncCore.VIDEO), token = null;
                try { if (id != null) token = drive.bearer(); } catch (Exception e) { }
                final String link = token == null ? null : drive.link(id), pass = token;
                handler.post(new Runnable() {
                    @Override public void run() {
                        if (v.getParent() == null) return; // 그사이 다음으로 넘어갔다
                        if (link == null) { handler.postDelayed(next, 1000); return; }
                        v.setVideoURI(Uri.parse(link), java.util.Collections.singletonMap("Authorization", "Bearer " + pass));
                        v.start();
                    }
                });
            }
        }.start();
    }

    private void step(int d) {
        if (pos + d >= reel.size()) { finish(); return; }
        pos = Math.max(0, pos + d);
        show();
    }

    @Override protected int background() { return 0xFF000000; }
    @Override protected void onResume() { super.onResume(); if (!reel.isEmpty()) show(); }
    @Override protected void onPause() { super.onPause(); handler.removeCallbacks(next); if (stage != null) stage.removeAllViews(); }
    @Override protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); out.putInt("pos", pos); }
}
