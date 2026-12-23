package com.mydiary.photolog;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.DialogInterface;
import android.content.Intent;
import android.os.Bundle;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/** 구글 드라이브 연결 화면. */
public class CloudActivity extends Activity {
    private TextView status, go, off;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        int p = Ui.dp(this, 24);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(p, Ui.dp(this, 12), p, p);
        TextView back = Ui.bold(this, "‹  돌아가기", 16, Ui.INK);
        back.setPadding(0, Ui.dp(this, 12), 0, Ui.dp(this, 20));
        back.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { finish(); } });
        box.addView(back);
        box.addView(Ui.bold(this, "내 구글 드라이브", 28, Ui.INK));
        status = Ui.text(this, "", 15, Ui.SUB);
        status.setLineSpacing(0, 1.3f);
        status.setPadding(0, Ui.dp(this, 10), 0, Ui.dp(this, 14));
        box.addView(status);
        go = Ui.pill(this, "");
        Ui.select(go, true);
        go.setTextSize(16);
        box.addView(go, new LinearLayout.LayoutParams(-1, -2));
        go.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { ask(); } });
        off = Ui.pill(this, "연결 끊기");
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2);
        lp.topMargin = Ui.dp(this, 10);
        box.addView(off, lp);
        off.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { cut(); } });
        TextView note = Ui.text(this, "사진과 글은 내 드라이브의 '찍으면 일기' 폴더에만 저장돼요. 앱을 만든 사람은 볼 수 없어요. 이 앱은 자기가 만든 파일만 볼 수 있고, 드라이브의 다른 파일은 보지 못해요.\n\n"
                + "사진은 바로, 영상은 와이파이에서 올라가요. 사진은 긴 쪽 2560px로 줄여서 올리고 원본은 폰에 그대로 둬요. 95MB가 넘는 영상은 대표 장면만 올라가요.", 14, Ui.SUB);
        note.setLineSpacing(0, 1.3f);
        note.setPadding(0, p, 0, 0);
        box.addView(note);
        ScrollView s = new ScrollView(this);
        s.addView(box);
        setContentView(s);
    }

    @Override protected void onResume() {
        super.onResume();
        SyncJob.onChange = new Runnable() { @Override public void run() { show(); } };
        show();
        SyncJob.schedule(this);
    }
    @Override protected void onPause() { super.onPause(); SyncJob.onChange = null; }

    private void show() {
        if (!go.isEnabled()) return; // 연결하는 중
        String account = Cloud.account(this);
        go.setText(account == null ? "구글 드라이브 연결하기" : "다시 연결하기");
        off.setVisibility(account == null ? View.GONE : View.VISIBLE);
        if (account == null) {
            status.setText("연결하면 찍은 사진이 내 드라이브에 자동으로 저장되고, 폰을 바꿔도 이어져요. 연결하지 않아도 폰에서는 그대로 쓸 수 있어요.");
            return;
        }
        Set<String> ids = new HashSet<String>();
        for (SyncCore.Upload u : Store.get(this).uploads(true)) ids.add(u.id);
        long ok = Cloud.prefs(this).getLong("ok", 0);
        String error = Cloud.prefs(this).getString("error", null);
        status.setText(account + "\n" + (error != null ? "⚠ " + error : ids.isEmpty() ? "✓ 모두 올라갔어요" : "올릴 기록 " + ids.size() + "개")
                + (ok == 0 ? "" : "\n마지막 동기화 " + new SimpleDateFormat("M월 d일 a h:mm", Locale.KOREA).format(new Date(ok))));
    }

    private void ask() {
        busy("구글 계정을 고르고 허용을 눌러 주세요…");
        new Thread() {
            @Override public void run() {
                try {
                    String token = Login.ask(CloudActivity.this);
                    if (token != null) finishWith(token);
                } catch (Exception e) {
                    int code = Login.why(e.getCause());
                    done(code == 10 ? "이 앱이 아직 구글에 등록되지 않았어요. 앱 만든 사람에게 알려 주세요."
                            : code == 7 || code < 0 ? "연결하지 못했어요. 인터넷을 확인해 주세요."
                            : "연결하지 못했어요 (" + code + "). 구글 플레이 서비스를 업데이트하고 다시 해 주세요.");
                }
            }
        }.start();
    }
    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != Login.ASK) return;
        final String token = data == null ? null : Login.answer(this, data);
        if (token == null) { done("연결하지 않았어요. 드라이브 권한을 허용해야 저장할 수 있어요."); return; }
        new Thread() { @Override public void run() { finishWith(token); } }.start();
    }
    private void finishWith(String token) {
        String error = null;
        try { Cloud.connect(this, token); SyncJob.schedule(this); }
        catch (Drive.Refused e) { error = "구글 드라이브가 거절했어요 (" + e.status + "). 잠시 뒤 다시 해 주세요."; }
        catch (Exception e) { error = "연결하지 못했어요. 인터넷을 확인해 주세요."; }
        done(error);
    }
    private void busy(String s) { go.setEnabled(false); status.setText(s); }
    private void done(final String error) {
        runOnUiThread(new Runnable() { @Override public void run() { go.setEnabled(true); show(); if (error != null) status.setText(error); } });
    }
    private void cut() {
        new AlertDialog.Builder(this).setMessage("연결을 끊을까요? 새 사진이 더 올라가지 않아요. 폰의 일기와 드라이브에 올린 사진은 그대로 남아요.")
                .setNegativeButton("취소", null)
                .setPositiveButton("끊기", new DialogInterface.OnClickListener() {
                    @Override public void onClick(DialogInterface d, int w) { Cloud.disconnect(CloudActivity.this); show(); }
                }).show();
    }
}
