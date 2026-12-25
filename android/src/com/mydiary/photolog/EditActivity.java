package com.mydiary.photolog;

import android.app.AlertDialog;
import android.content.DialogInterface;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.Gravity;
import android.widget.TextView;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import java.util.List;

public class EditActivity extends Screen {
    static final String[] MOODS = {"😊 좋음", "😐 보통", "😔 별로"};
    private final TextView[] buttons = new TextView[3];
    private Entry e;
    private EditText place, text;
    private String mood;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        List<Entry> found = Store.get(this).query("_id=" + getIntent().getLongExtra("id", -1), "taken");
        if (found.isEmpty()) { finish(); return; }
        e = found.get(0);
        mood = state != null ? state.getString("mood") : e.mood;
        int p = Ui.dp(this, 20);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(p, Ui.dp(this, 8), p, p);
        TextView back = Ui.bold(this, "‹  저장하고 돌아가기", 16, Ui.INK);
        back.setGravity(Gravity.CENTER_VERTICAL);
        back.setMinHeight(Ui.dp(this, 52));
        back.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { finish(); }
        });
        box.addView(back);
        ImageView img = new ImageView(this);
        img.setScaleType(ImageView.ScaleType.CENTER_CROP);
        Ui.clip(img, 22);
        box.addView(img, new LinearLayout.LayoutParams(-1, Ui.dp(this, 360)));
        Ui.load(img, e, 1600);
        img.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(Uri.parse(e.uri), e.video ? "video/*" : "image/*")
                            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
                } catch (Exception ignored) { }
            }
        });
        TextView when = Ui.bold(this, e.time(), 28, Ui.INK);
        when.setPadding(0, Ui.dp(this, 18), 0, 0);
        box.addView(when);
        box.addView(Ui.text(this, e.day(), 14, Ui.SUB));
        place = new EditText(this);
        place.setHint("장소 적기");
        place.setText(e.place);
        place.setTextSize(16);
        place.setTextColor(Ui.INK);
        place.setHintTextColor(Ui.SUB);
        place.setMinHeight(Ui.dp(this, 48));
        place.setSingleLine();
        place.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(200)});
        place.setBackground(null);
        place.setPadding(0, Ui.dp(this, 12), 0, Ui.dp(this, 12));
        box.addView(place);
        LinearLayout row = new LinearLayout(this);
        for (int i = 0; i < 3; i++) {
            final String m = MOODS[i];
            buttons[i] = Ui.pill(this, m);
            buttons[i].setOnClickListener(new View.OnClickListener() {
                @Override public void onClick(View v) { mood = m.equals(mood) ? "" : m; paint(); }
            });
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, -2, 1);
            lp.rightMargin = i < 2 ? Ui.dp(this, 8) : 0;
            row.addView(buttons[i], lp);
        }
        box.addView(row);
        paint();
        text = new EditText(this);
        text.setHint("이 순간에 대해 쓰고 싶을 때 써요");
        text.setMinLines(5);
        text.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(20000)});
        text.setGravity(Gravity.TOP);
        text.setTextSize(17);
        text.setTextColor(Ui.INK);
        text.setHintTextColor(Ui.SUB);
        text.setLineSpacing(0, 1.3f);
        text.setText(e.text);
        text.setBackground(Ui.round(this, Ui.SOFT, 18));
        text.setPadding(Ui.dp(this, 16), Ui.dp(this, 16), Ui.dp(this, 16), Ui.dp(this, 16));
        LinearLayout.LayoutParams space = new LinearLayout.LayoutParams(-1, -2);
        space.topMargin = Ui.dp(this, 14);
        box.addView(text, space);
        TextView remove = Ui.text(this, "일기에서 빼기", 14, Ui.SUB);
        remove.setGravity(Gravity.CENTER);
        remove.setPadding(0, Ui.dp(this, 24), 0, Ui.dp(this, 12));
        remove.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) {
                new AlertDialog.Builder(EditActivity.this)
                        .setMessage("일기에서 빼고, 드라이브에 올린 사진은 드라이브 휴지통으로 보내요. 일기로 되돌릴 수는 없어요. 갤러리의 원본은 그대로예요.")
                        .setNegativeButton("취소", null)
                        .setPositiveButton("빼기", new DialogInterface.OnClickListener() {
                            @Override public void onClick(DialogInterface d, int w) {
                                Store.get(EditActivity.this).hide(e.id);
                                SyncJob.schedule(EditActivity.this);
                                e = null;
                                finish();
                            }
                        }).show();
            }
        });
        box.addView(remove);
        ScrollView scroll = new ScrollView(this);
        scroll.addView(box);
        setContentView(scroll);
    }

    private void paint() {
        for (int i = 0; i < 3; i++) Ui.select(buttons[i], MOODS[i].equals(mood));
    }

    @Override protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        out.putString("mood", mood);
    }

    /** 화면을 벗어나면 자동 저장. */
    @Override protected void onPause() {
        super.onPause();
        if (e == null) return;
        // 바뀐 칸만 저장해야 컴퓨터에서 고친 다른 칸을 덮지 않는다
        String p = place.getText().toString().trim(), t = text.getText().toString().trim();
        Store s = Store.get(this);
        if (!p.equals(e.place)) s.edit(e.id, "place", p);
        if (!t.equals(e.text)) s.edit(e.id, "text", t);
        if (!mood.equals(e.mood)) s.edit(e.id, "mood", mood);
        e.place = p; e.text = t; e.mood = mood;
        SyncJob.schedule(this);
        new Thread(() -> Widget.refresh(getApplicationContext())).start();
    }
}
