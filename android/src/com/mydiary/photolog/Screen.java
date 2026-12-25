package com.mydiary.photolog;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Insets;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.widget.FrameLayout;

/** 모든 화면의 바탕: 밝고 어두운 색, 상태 막대에 가리지 않는 여백, 일기 잠금 */
abstract class Screen extends Activity {
    private static final int UNLOCK = 900;
    private static final long AWAY = 30_000;
    private static int open;
    private static long left;
    private static boolean unlocked;
    private boolean asking;
    private View content;

    static boolean lockOn(Context c) { return Importer.prefs(c).getBoolean("lock", false); }
    /** 휴대폰 자체에 잠금이 있어야 일기도 잠글 수 있다 */
    static boolean canLock(Context c) { return c.getSystemService(KeyguardManager.class).isDeviceSecure(); }
    static void setLock(Context c, boolean on) {
        Importer.prefs(c).edit().putBoolean("lock", on).apply();
        unlocked = true;
    }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        Ui.theme(this);
    }

    @Override public void setContentView(View view) {
        content = view;
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(background());
        root.addView(view);
        if (Build.VERSION.SDK_INT >= 35 && inset()) root.setOnApplyWindowInsetsListener((v, in) -> {
            Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            v.setPadding(i.left, i.top, i.right, i.bottom);
            return WindowInsets.CONSUMED;
        });
        super.setContentView(root);
    }
    protected int background() { return Ui.BG; }
    protected boolean inset() { return true; }

    @Override protected void onStart() {
        super.onStart();
        if (open++ == 0 && SystemClock.elapsedRealtime() - left > AWAY) unlocked = false;
    }
    @Override protected void onStop() {
        super.onStop();
        if (--open == 0) left = SystemClock.elapsedRealtime();
    }

    @Override protected void onResume() {
        super.onResume();
        boolean lock = lockOn(this) && canLock(this);
        // 최근 앱 목록과 화면 캡처에도 일기가 보이지 않게 한다
        getWindow().setFlags(lock ? WindowManager.LayoutParams.FLAG_SECURE : 0, WindowManager.LayoutParams.FLAG_SECURE);
        boolean closed = lock && !unlocked;
        if (content != null) content.setVisibility(closed ? View.INVISIBLE : View.VISIBLE);
        if (!closed || asking) return;
        Intent i = getSystemService(KeyguardManager.class).createConfirmDeviceCredentialIntent("찍으면 일기", "일기를 열려면 확인해 주세요");
        if (i == null) return;
        asking = true;
        startActivityForResult(i, UNLOCK);
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != UNLOCK) return;
        asking = false;
        if (result == RESULT_OK) unlocked = true;
        else moveTaskToBack(true);
    }
}
