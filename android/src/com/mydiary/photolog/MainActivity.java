package com.mydiary.photolog;

import android.app.AlertDialog;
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

public class MainActivity extends Screen {
    private final List<Object> rows = new ArrayList<Object>(); // String(날짜), Entry, 또는 몇 년 전 오늘(Memory)
    private static class Memory { int years; List<Entry> day; }
    private final Handler handler = new Handler();
    private TextView auto, todo, permit, hint, past;
    /** 달력에서 고른 날. 있으면 그날만 보여 준다. */
    private String onlyDay;
    private boolean onlyTodo;
    /** 찾는 말. 비어 있으면 모두 보여 준다. */
    private String query = "";
    private android.widget.EditText find;
    private BaseAdapter adapter;

    private final Runnable importNow = new Runnable() {
        @Override public void run() {
            new Thread() {
                @Override public void run() {
                    Importer.run(MainActivity.this);
                    SyncJob.schedule(MainActivity.this);
                    Widget.refresh(getApplicationContext());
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
        onlyDay = getIntent().getStringExtra("day");
        int p = Ui.dp(this, 20);
        FrameLayout frame = new FrameLayout(this);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        frame.addView(root);

        LinearLayout top = new LinearLayout(this);
        top.setOrientation(LinearLayout.VERTICAL);
        top.setPadding(p, p, p, Ui.dp(this, 8));
        if (onlyDay != null) { top.setPadding(p, Ui.dp(this, 8), p, 0); top.addView(Ui.back(this)); }
        else top.addView(Ui.bold(this, "찍으면 일기", 28, Ui.INK));
        LinearLayout bar = new LinearLayout(this);
        bar.setPadding(0, Ui.dp(this, 12), 0, 0);
        auto = Ui.pill(this, "");
        todo = Ui.pill(this, "글 안 쓴 것만");
        TextView look = Ui.pill(this, "달력");
        TextView settings = Ui.pill(this, "설정");
        look.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { startActivity(new Intent(MainActivity.this, CalendarActivity.class)); }
        });
        settings.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { startActivity(new Intent(MainActivity.this, SettingsActivity.class)); }
        });
        TextView search = Ui.pill(this, "찾기");
        find = new android.widget.EditText(this);
        find.setHint("장소나 글에서 찾기");
        find.setSingleLine();
        find.setTextSize(16);
        find.setTextColor(Ui.INK);
        find.setHintTextColor(Ui.SUB);
        find.setMinHeight(Ui.dp(this, 48));
        find.setPadding(Ui.dp(this, 16), 0, Ui.dp(this, 16), 0);
        find.setBackground(Ui.round(this, Ui.SOFT, 100));
        find.setVisibility(View.GONE);
        find.setImeOptions(android.view.inputmethod.EditorInfo.IME_ACTION_SEARCH);
        find.setOnEditorActionListener((v, act, key) -> { // 찾기 글쇠를 누르면 글자판을 치워 찾은 기록을 넓게 보인다
            hideKeys();
            return true;
        });
        find.addTextChangedListener(new android.text.TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int a, int b, int c) { }
            @Override public void onTextChanged(CharSequence s, int a, int b, int c) { }
            @Override public void afterTextChanged(android.text.Editable s) { query = s.toString().trim(); reload(); }
        });
        search.setOnClickListener(v -> {
            boolean open = find.getVisibility() != View.VISIBLE;
            find.setVisibility(open ? View.VISIBLE : View.GONE);
            Ui.select(search, open);
            android.view.inputmethod.InputMethodManager keys = getSystemService(android.view.inputmethod.InputMethodManager.class);
            if (open) { find.requestFocus(); keys.showSoftInput(find, 0); }
            else { keys.hideSoftInputFromWindow(find.getWindowToken(), 0); find.setText(""); }
        });
        bar.addView(look);
        bar.addView(search, lp());
        bar.addView(settings, lp());
        bar.addView(todo, lp());
        bar.addView(auto, lp());
        android.widget.HorizontalScrollView slide = new android.widget.HorizontalScrollView(this);
        slide.setHorizontalScrollBarEnabled(false);
        slide.addView(bar);
        if (onlyDay == null) {
            top.addView(slide);
            LinearLayout.LayoutParams wide = new LinearLayout.LayoutParams(-1, -2);
            wide.topMargin = Ui.dp(this, 10);
            top.addView(find, wide);
        }
        hint = Ui.text(this, "", 15, Ui.SUB);
        hint.setLineSpacing(0, 1.25f);
        hint.setPadding(0, Ui.dp(this, 10), 0, 0);
        top.addView(hint);
        permit = Ui.pill(this, "사진 접근 허용하기");
        permit.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) {
                if (!Importer.prefs(MainActivity.this).getBoolean("asked", false)) ask();
                else startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())));
            }
        });
        LinearLayout.LayoutParams below = new LinearLayout.LayoutParams(-2, -2);
        below.topMargin = Ui.dp(this, 16);
        top.addView(permit, below);
        past = Ui.pill(this, "지난 사진 가져오기");
        past.setOnClickListener(v -> SettingsActivity.past(this));
        top.addView(past, below);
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
        // 찾은 기록을 넘겨 보기 시작하면 글자판을 치운다
        list.setOnScrollListener(new android.widget.AbsListView.OnScrollListener() {
            @Override public void onScrollStateChanged(android.widget.AbsListView v, int state) { if (state == SCROLL_STATE_TOUCH_SCROLL && find.getVisibility() == View.VISIBLE) hideKeys(); }
            @Override public void onScroll(android.widget.AbsListView v, int first, int seen, int total) { }
        });
        adapter = new Rows();
        list.setAdapter(adapter);
        root.addView(list, new LinearLayout.LayoutParams(-1, 0, 1));

        // 휴대폰 기본 카메라를 연다. 찍은 사진은 자동으로 들어온다.
        TextView shoot = Ui.pill(this, "●  사진 찍기");
        Ui.select(shoot, true);
        shoot.setBackground(Ui.round(this, Ui.ACCENT, 100));
        shoot.setTextSize(17);
        shoot.setTextColor(0xFFFFFFFF);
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
        if (onlyDay == null) frame.addView(shoot, at);
        setContentView(frame);
    }

    private void hideKeys() {
        getSystemService(android.view.inputmethod.InputMethodManager.class).hideSoftInputFromWindow(find.getWindowToken(), 0);
        if (Build.VERSION.SDK_INT >= 30 && find.getWindowInsetsController() != null) find.getWindowInsetsController().hide(android.view.WindowInsets.Type.ime());
    }

    private LinearLayout.LayoutParams lp() {
        LinearLayout.LayoutParams gap = new LinearLayout.LayoutParams(-2, -2);
        gap.leftMargin = Ui.dp(this, 8);
        return gap;
    }

    private void ask() {
        new AlertDialog.Builder(this)
                .setTitle("사진과 영상을 일기에 담을까요?")
                .setMessage("사진 접근을 허용하면 선택한 앨범의 사진과 영상을 자동으로 일기에 추가해요. 기본값은 스크린샷·다운로드·일부 메신저 앨범을 뺀 나머지 앨범이에요. 담을 앨범은 설정에서 바꿀 수 있고, 구글 드라이브를 연결하면 기록과 미디어가 내 드라이브로 올라가요. 사진의 GPS 위치는 기본으로 읽지 않으며, 원할 때 설정에서 따로 켤 수 있어요.")
                .setPositiveButton("계속", (dialog, which) -> requestMediaAccess())
                .setNegativeButton("나중에", null)
                .show();
    }

    private void requestMediaAccess() {
        Importer.prefs(this).edit().putBoolean("asked", true).apply();
        List<String> need = new ArrayList<String>();
        if (Build.VERSION.SDK_INT >= 33) {
            need.add("android.permission.READ_MEDIA_IMAGES");
            need.add("android.permission.READ_MEDIA_VIDEO");
            if (Build.VERSION.SDK_INT >= 34) need.add("android.permission.READ_MEDIA_VISUAL_USER_SELECTED");
        } else need.add("android.permission.READ_EXTERNAL_STORAGE");
        requestPermissions(need.toArray(new String[0]), 1);
    }

    @Override public void onRequestPermissionsResult(int code, String[] p, int[] r) { refresh(); }

    @Override protected void onResume() {
        super.onResume();
        getContentResolver().registerContentObserver(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, true, observer);
        getContentResolver().registerContentObserver(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, true, observer);
        SyncJob.onChange = new Runnable() { @Override public void run() { reload(); } };
        Importer.onBatch = () -> runOnUiThread(this::reload);
        refresh();
    }
    @Override protected void onPause() {
        super.onPause();
        SyncJob.onChange = null;
        Importer.onBatch = null;
        getContentResolver().unregisterContentObserver(observer);
    }

    void refresh() {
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
        boolean asked = Importer.prefs(this).getBoolean("asked", false);
        permit.setVisibility(ok || onlyDay != null ? View.GONE : View.VISIBLE);
        permit.setText(asked ? "설정에서 ‘모두 허용’ 하기" : "사진 접근 허용하기");
        Ui.select(permit, true);
        auto.setText(Importer.isOn(this) ? "● 자동 기록 중" : "○ 자동 기록 꺼짐");
        auto.setTextColor(Importer.isOn(this) ? Ui.ACCENT : Ui.SUB);
        Ui.select(todo, onlyTodo);
        rows.clear();
        String day = "";
        List<Entry> all = Store.get(this).query(onlyTodo ? "text=''" : null, onlyDay == null ? "taken DESC" : "taken");
        if (!query.isEmpty()) all.removeIf(e -> !Look.match(e, query));
        if (onlyDay == null && !onlyTodo && query.isEmpty()) for (java.util.Map.Entry<Integer, List<Entry>> old : Look.memories(Look.byDay(all), java.time.LocalDate.now()).entrySet()) {
            Memory m = new Memory();
            m.years = old.getKey();
            m.day = old.getValue();
            rows.add(m);
            break; // 가장 가까운 해 하나만
        }
        for (Entry e : all) {
            if (onlyDay != null && !e.day().equals(onlyDay)) continue;
            if (!e.day().equals(day)) { day = e.day(); rows.add(day); }
            rows.add(e);
        }
        past.setVisibility(ok && rows.isEmpty() && !onlyTodo && query.isEmpty() && onlyDay == null ? View.VISIBLE : View.GONE);
        Ui.select(past, true);
        hint.setText(!ok ? asked ? "사진을 모두 볼 수 있어야 찍은 사진이 저절로 담겨요. ‘일부 사진’만 허용하면 새 사진을 찾지 못해요."
                : "사진을 찍기만 하면 시간과 장소가 적힌 일기가 돼요. 쓰고 싶은 날에만 한 줄을 더하세요.\n\n찍은 사진을 저절로 담으려면 사진 접근이 필요해요. 사진과 글은 이 폰에만 있고, 직접 연결했을 때만 내 구글 드라이브에 저장돼요."
                : !rows.isEmpty() ? "" : !query.isEmpty() ? "찾는 기록이 없어요." : onlyTodo ? "모든 순간에 글을 남겼어요." : "사진을 찍으면 여기에 저절로 쌓여요. 예전에 찍은 사진도 담을 수 있어요.");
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
            if (rows.get(i) instanceof Memory) {
                final Memory m = (Memory) rows.get(i);
                final Entry best = Look.cover(m.day);
                box.setGravity(Gravity.CENTER_VERTICAL);
                box.setBackground(Ui.round(c, Ui.SOFT, 20));
                box.setPadding(Ui.dp(c, 12), Ui.dp(c, 12), Ui.dp(c, 16), Ui.dp(c, 12));
                ImageView img = new ImageView(c);
                img.setScaleType(ImageView.ScaleType.CENTER_CROP);
                Ui.clip(img, 14);
                Ui.load(img, best, 300);
                box.addView(img, new LinearLayout.LayoutParams(Ui.dp(c, 72), Ui.dp(c, 72)));
                LinearLayout say = new LinearLayout(c);
                say.setOrientation(LinearLayout.VERTICAL);
                say.setPadding(Ui.dp(c, 14), 0, 0, 0);
                say.addView(Ui.bold(c, m.years + "년 전 오늘", 18, Ui.INK));
                TextView line = Ui.text(c, best.text.isEmpty() ? "사진 " + m.day.size() + "장" : best.text, 15, Ui.SUB);
                line.setMaxLines(2);
                line.setEllipsize(android.text.TextUtils.TruncateAt.END);
                say.addView(line);
                box.addView(say, new LinearLayout.LayoutParams(0, -2, 1));
                box.setOnClickListener(v -> startActivity(new Intent(c, MainActivity.class).putExtra("day", best.day())));
                LinearLayout out = new LinearLayout(c);
                out.setPadding(0, Ui.dp(c, 12), 0, 0);
                out.addView(box, new LinearLayout.LayoutParams(-1, -2));
                return out;
            }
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
                FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(-2, -2, Gravity.TOP | Gravity.END);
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
