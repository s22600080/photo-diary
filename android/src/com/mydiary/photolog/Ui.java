package com.mydiary.photolog;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.media.ExifInterface;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.util.LruCache;
import android.content.res.ColorStateList;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.view.Gravity;
import android.view.View;
import android.widget.ImageView;
import android.widget.TextView;
import java.io.InputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

class Ui {
    static final int ACCENT = 0xFFE8431F;
    static int INK = 0xFF191919, SUB = 0xFF6B6B67, BG = 0xFFFAFAF8, SOFT = 0xFFEDEDE8;

    /** 휴대폰의 밝은 화면·어두운 화면 설정을 따른다 */
    static void theme(Context c) {
        boolean dark = (c.getResources().getConfiguration().uiMode & android.content.res.Configuration.UI_MODE_NIGHT_MASK) == android.content.res.Configuration.UI_MODE_NIGHT_YES;
        INK = dark ? 0xFFF2F2EE : 0xFF191919;
        SUB = dark ? 0xFFA9A9A3 : 0xFF6B6B67;
        BG = dark ? 0xFF141413 : 0xFFFAFAF8;
        SOFT = dark ? 0xFF2A2A28 : 0xFFEDEDE8;
    }
    /** 화면 위의 돌아가기 */
    static TextView back(final android.app.Activity c) {
        TextView t = bold(c, "‹  돌아가기", 16, INK);
        t.setGravity(Gravity.CENTER_VERTICAL);
        t.setMinHeight(dp(c, 52));
        t.setOnClickListener(v -> c.finish());
        return t;
    }
    private static final ExecutorService POOL = Executors.newFixedThreadPool(2);
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static final LruCache<String, Bitmap> CACHE = new LruCache<String, Bitmap>((int) (Runtime.getRuntime().maxMemory() / 6)) {
        @Override protected int sizeOf(String k, Bitmap b) { return b.getByteCount(); }
    };

    static int dp(Context c, int v) { return Math.round(v * c.getResources().getDisplayMetrics().density); }

    static TextView text(Context c, String s, int sp, int color) {
        TextView t = new TextView(c);
        t.setText(s); t.setTextSize(sp); t.setTextColor(color);
        return t;
    }
    static TextView bold(Context c, String s, int sp, int color) {
        TextView t = text(c, s, sp, color);
        t.setTypeface(Typeface.create("sans-serif", Typeface.BOLD));
        t.setLetterSpacing(-0.02f);
        return t;
    }
    static GradientDrawable round(Context c, int color, int radius) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(color);
        g.setCornerRadius(dp(c, radius));
        return g;
    }
    /** 둥근 알약 모양 버튼 */
    static TextView pill(Context c, String s) {
        TextView t = text(c, s, 14, INK);
        t.setGravity(Gravity.CENTER);
        t.setMinHeight(dp(c, 48));
        t.setPadding(dp(c, 16), dp(c, 10), dp(c, 16), dp(c, 10));
        t.setClickable(true);
        select(t, false);
        return t;
    }
    static void select(TextView t, boolean on) {
        Context c = t.getContext();
        t.setTextColor(on ? BG : INK);
        t.setBackground(new RippleDrawable(ColorStateList.valueOf(0x22000000), round(c, on ? INK : SOFT, 100), null));
    }
    static void clip(View v, int radius) {
        v.setBackground(round(v.getContext(), SOFT, radius));
        v.setClipToOutline(true);
    }

    static void load(final ImageView view, final Entry e, final int size) {
        final String key = e.uri + "@" + size;
        view.setTag(key);
        Bitmap hit = CACHE.get(key);
        view.setImageBitmap(hit);
        if (hit != null) return;
        final Context c = view.getContext().getApplicationContext();
        POOL.execute(new Runnable() {
            @Override public void run() {
                final Bitmap b = decode(c, e, size);
                if (b == null) return;
                CACHE.put(key, b);
                MAIN.post(new Runnable() {
                    @Override public void run() { if (key.equals(view.getTag())) view.setImageBitmap(b); }
                });
            }
        });
    }

    /** 폰에 원본이 있으면 그것을, 없으면 클라우드 사진을 쓴다. */
    static Bitmap decode(Context c, Entry e, int size) {
        Bitmap b = e.uri.startsWith("cloud:") ? null : local(c, e, size);
        if (b != null || e.uuid == null || (e.up & 3) == 0) return b;
        try { return decode(c, Uri.fromFile(Cloud.file(c, e.uuid, (e.up & 2) != 0 ? "photo" : "thumb")), false, size); }
        catch (Exception x) { return null; }
    }
    static Bitmap local(Context c, Entry e, int size) { return decode(c, Uri.parse(e.uri), e.video, size); }

    private static Bitmap decode(Context c, Uri uri, boolean video, int size) {
        try {
            if (video) {
                MediaMetadataRetriever r = new MediaMetadataRetriever();
                try {
                    r.setDataSource(c, uri);
                    Bitmap f = r.getFrameAtTime(0);
                    if (f == null) return null;
                    float k = Math.min(1f, (float) size / Math.max(f.getWidth(), f.getHeight()));
                    return Bitmap.createScaledBitmap(f, Math.round(f.getWidth() * k), Math.round(f.getHeight() * k), true);
                } finally { r.release(); }
            }
            BitmapFactory.Options o = new BitmapFactory.Options();
            o.inJustDecodeBounds = true;
            InputStream in = c.getContentResolver().openInputStream(uri);
            BitmapFactory.decodeStream(in, null, o);
            in.close();
            o.inSampleSize = 1;
            while (Math.max(o.outWidth, o.outHeight) / (o.inSampleSize * 2) >= size) o.inSampleSize *= 2;
            o.inJustDecodeBounds = false;
            in = c.getContentResolver().openInputStream(uri);
            Bitmap b = BitmapFactory.decodeStream(in, null, o);
            in.close();
            in = c.getContentResolver().openInputStream(uri);
            int turn = ExifInterface.class.getConstructor(InputStream.class).newInstance(in)
                    .getAttributeInt(ExifInterface.TAG_ORIENTATION, 1);
            in.close();
            int deg = turn == 6 ? 90 : turn == 3 ? 180 : turn == 8 ? 270 : 0;
            if (deg == 0 || b == null) return b;
            Matrix m = new Matrix();
            m.postRotate(deg);
            return Bitmap.createBitmap(b, 0, 0, b.getWidth(), b.getHeight(), m, true);
        } catch (Exception ex) { return null; }
    }
}
