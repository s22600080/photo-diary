package com.mydiary.photolog;

import android.os.Bundle;
import android.view.View;
import android.widget.CompoundButton;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;

/** 갤러리의 어떤 앨범을 일기에 담을지 고른다. 새로 생긴 앨범은 자동으로 포함된다. */
public class AlbumsActivity extends Screen {
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        int p = Ui.dp(this, 20);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(p, Ui.dp(this, 8), p, p);
        box.addView(Ui.back(this));
        box.addView(Ui.bold(this, "담을 앨범", 28, Ui.INK));
        TextView t = Ui.text(this, "어떤 카메라 앱으로 찍든 켜진 앨범의 사진은 모두 들어와요. 새로 생긴 앨범도 자동으로 담겨요. 꺼도 이미 담긴 일기는 남아요.", 14, Ui.SUB);
        t.setPadding(0, Ui.dp(this, 8), 0, Ui.dp(this, 12));
        box.addView(t);
        if (Importer.allowed(this)) for (final Importer.Album a : Importer.albums(this)) {
            Switch s = new Switch(this);
            s.setText(getString(R.string.album_count, a.name, a.count));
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
        ScrollView s = new ScrollView(this);
        s.addView(box);
        setContentView(s);
    }
}
