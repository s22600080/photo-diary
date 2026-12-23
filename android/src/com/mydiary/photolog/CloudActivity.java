package com.mydiary.photolog;

import android.app.Activity;
import android.os.Bundle;
import android.text.InputType;
import android.view.View;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/** 클라우드 주소와 열쇠를 넣는 화면. */
public class CloudActivity extends Activity {
    private EditText address, key;
    private TextView status, go;
    private boolean paired;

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
        box.addView(Ui.bold(this, "클라우드", 28, Ui.INK));
        status = Ui.text(this, "", 15, Ui.SUB);
        status.setLineSpacing(0, 1.3f);
        status.setPadding(0, Ui.dp(this, 10), 0, Ui.dp(this, 14));
        box.addView(status);
        address = field(box, "주소", "photo-diary.○○○.workers.dev", InputType.TYPE_TEXT_VARIATION_URI);
        key = field(box, "일기 열쇠", "컴퓨터 화면에 나온 열쇠", InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD);
        address.setText(Cloud.prefs(this).getString("base", ""));
        // QR로 열렸을 때는 칸만 채운다. 다른 앱이 몰래 주소를 바꿀 수 없게, 연결은 꼭 직접 누른다.
        String base = getIntent().getStringExtra("base"), k = getIntent().getStringExtra("key");
        paired = base != null && k != null;
        if (paired) { address.setText(base); key.setText(k); }
        go = Ui.pill(this, "연결하기");
        Ui.select(go, true);
        go.setTextSize(16);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2);
        lp.topMargin = p;
        box.addView(go, lp);
        go.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { connect(); } });
        TextView note = Ui.text(this, "사진은 바로, 영상은 와이파이에서 올라가요. 사진은 긴 쪽 2560px로 줄여서 올리고 원본은 폰에 그대로 둬요. 95MB가 넘는 영상은 대표 장면만 올라가요.", 14, Ui.SUB);
        note.setLineSpacing(0, 1.3f);
        note.setPadding(0, p, 0, 0);
        box.addView(note);
        ScrollView s = new ScrollView(this);
        s.addView(box);
        setContentView(s);
    }
    private EditText field(LinearLayout box, String label, String hint, int type) {
        TextView t = Ui.text(this, label, 14, Ui.INK);
        t.setPadding(0, Ui.dp(this, 12), 0, Ui.dp(this, 6));
        box.addView(t);
        EditText e = new EditText(this);
        e.setHint(hint);
        e.setSingleLine();
        e.setInputType(InputType.TYPE_CLASS_TEXT | type);
        e.setBackground(Ui.round(this, Ui.SOFT, 14));
        int p = Ui.dp(this, 14);
        e.setPadding(p, p, p, p);
        box.addView(e);
        return e;
    }

    @Override protected void onResume() {
        super.onResume();
        SyncJob.onChange = new Runnable() { @Override public void run() { show(); } };
        show();
        SyncJob.schedule(this);
    }
    @Override protected void onPause() { super.onPause(); SyncJob.onChange = null; }

    private void show() {
        if (paired) {
            status.setText("아래 주소가 내 일기장 주소가 맞으면 연결하기를 눌러 주세요.");
            return;
        }
        if (Cloud.api(this) == null) {
            status.setText("연결하면 찍은 사진이 자동으로 올라가고, 어디서든 컴퓨터로 볼 수 있어요.");
            return;
        }
        List<SyncCore.Upload> left = Store.get(this).uploads(true);
        Set<String> ids = new HashSet<String>();
        for (SyncCore.Upload u : left) ids.add(u.id);
        long ok = Cloud.prefs(this).getLong("ok", 0);
        String error = Cloud.prefs(this).getString("error", null);
        status.setText((error != null ? "⚠ " + error : ids.isEmpty() ? "✓ 모두 올라갔어요" : "올릴 기록 " + ids.size() + "개")
                + (ok == 0 ? "" : "\n마지막 동기화 " + new SimpleDateFormat("M월 d일 a h:mm", Locale.KOREA).format(new Date(ok))));
        key.setHint("연결돼 있어요. 바꿀 때만 입력해요");
        go.setText("다시 연결하기");
    }

    private void connect() {
        final String base = CloudApi.address(address.getText().toString());
        final String k = key.getText().toString().toLowerCase(Locale.US).replaceAll("[^a-z0-9]", "");
        if (base == null) { status.setText("주소를 확인해 주세요. 예: photo-diary.○○○.workers.dev"); return; }
        if (k.length() < 20) { status.setText("열쇠를 끝까지 입력해 주세요."); return; }
        go.setEnabled(false);
        status.setText("연결하는 중이에요…");
        new Thread() {
            @Override public void run() {
                String error = null;
                CloudApi a = new CloudApi(base, k);
                try {
                    a.changes(0);
                    Cloud.connect(CloudActivity.this, a);
                    SyncJob.schedule(CloudActivity.this);
                } catch (CloudApi.Refused e) { error = e.status == 401 ? "열쇠가 달라요. diary-key.txt를 확인해 주세요." : "서버가 준비되지 않았어요 (" + e.status + "). 주소를 확인해 주세요."; }
                catch (Exception e) { error = "연결하지 못했어요. 주소와 인터넷을 확인해 주세요."; }
                final String message = error;
                runOnUiThread(new Runnable() {
                    @Override public void run() {
                        go.setEnabled(true);
                        if (message != null) status.setText(message);
                        else { paired = false; key.setText(""); show(); }
                    }
                });
            }
        }.start();
    }
}
