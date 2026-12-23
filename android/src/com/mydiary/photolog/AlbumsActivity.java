package com.mydiary.photolog;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.DialogInterface;
import android.os.Bundle;
import android.view.View;
import android.widget.CompoundButton;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;

/** 갤러리의 어떤 앨범을 일기에 담을지 고른다. 새로 생긴 앨범은 자동으로 포함된다. */
public class AlbumsActivity extends Activity {
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        int p = Ui.dp(this, 20);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(p, Ui.dp(this, 8), p, p);
        TextView back = Ui.bold(this, "‹  돌아가기", 16, Ui.INK);
        back.setPadding(0, Ui.dp(this, 12), 0, Ui.dp(this, 16));
        back.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { finish(); } });
        box.addView(back);
        box.addView(Ui.bold(this, "담을 앨범", 28, Ui.INK));
        TextView t = Ui.text(this, "어떤 카메라 앱으로 찍든 켜진 앨범의 사진은 모두 들어와요. 새로 생긴 앨범도 자동으로 담겨요. 꺼도 이미 담긴 일기는 남아요.", 14, Ui.SUB);
        t.setPadding(0, Ui.dp(this, 8), 0, Ui.dp(this, 12));
        box.addView(t);
        if (Importer.allowed(this)) for (final Importer.Album a : Importer.albums(this)) {
            Switch s = new Switch(this);
            s.setText(a.name + "  " + a.count);
            s.setTextSize(17);
            s.setTextColor(Ui.INK);
            s.setPadding(0, Ui.dp(this, 14), 0, Ui.dp(this, 14));
            s.setChecked(Importer.albumOn(this, a.id, a.path));
            s.setOnCheckedChangeListener(new CompoundButton.OnCheckedChangeListener() {
                @Override public void onCheckedChanged(CompoundButton b, boolean on) {
                    Importer.prefs(AlbumsActivity.this).edit().putBoolean("album" + a.id, on).apply();
                }
            });
            box.addView(s);
        }
        final TextView past = Ui.pill(this, "예전 사진도 모두 가져오기");
        past.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) {
                new AlertDialog.Builder(AlbumsActivity.this)
                        .setMessage("켜진 앨범의 예전 사진을 모두 일기에 담을까요? 사진이 많으면 몇 분 걸려요.")
                        .setNegativeButton("취소", null)
                        .setPositiveButton("가져오기", new DialogInterface.OnClickListener() {
                            @Override public void onClick(DialogInterface d, int w) {
                                Importer.prefs(AlbumsActivity.this).edit().putLong("since", 1).putBoolean("on", true).apply();
                                finish(); // 첫 화면이 바로 가져오기를 시작한다
                            }
                        }).show();
            }
        });
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2);
        lp.topMargin = p;
        box.addView(past, lp);
        ScrollView s = new ScrollView(this);
        s.addView(box);
        setContentView(s);
    }
}
