package com.mydiary.photolog;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.AssetFileDescriptor;
import android.graphics.Bitmap;
import android.net.ConnectivityManager;
import android.net.Uri;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/** 클라우드 설정과, 동기화가 쓰는 폰 쪽 자료. */
class Cloud implements SyncCore.Local {
    private final Context c;
    private final Store store;
    volatile boolean stop;
    Cloud(Context c) { this.c = c.getApplicationContext(); store = Store.get(c); }

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("cloud", 0); }
    static CloudApi api(Context c) {
        String base = prefs(c).getString("base", null), key = prefs(c).getString("key", null);
        return base == null || key == null ? null : new CloudApi(base, key);
    }
    static void connect(Context c, CloudApi a) {
        SharedPreferences p = prefs(c);
        if (!a.base.equals(p.getString("base", null))) {
            Store.get(c).forgetCloud(); // 새 서버면 처음부터 다시 올린다
            p.edit().putLong("rev", 0).commit();
        }
        p.edit().putString("base", a.base).putString("key", a.key).remove("error").commit();
    }
    static boolean unmetered(Context c) {
        ConnectivityManager m = (ConnectivityManager) c.getSystemService(Context.CONNECTIVITY_SERVICE);
        return !m.isActiveNetworkMetered();
    }

    /** 클라우드의 사진을 임시 폴더에 받아 둔다. */
    static File file(Context c, String uuid, String kind) throws Exception {
        File dir = new File(c.getCacheDir(), "cloud");
        dir.mkdirs();
        File f = new File(dir, uuid + "." + kind);
        if (f.exists()) return f;
        CloudApi a = api(c);
        if (a == null) throw new FileNotFoundException();
        byte[] b = a.download(uuid, kind);
        File t = File.createTempFile("dl", null, dir);
        FileOutputStream o = new FileOutputStream(t);
        try { o.write(b); } finally { o.close(); }
        if (!t.renameTo(f)) throw new FileNotFoundException();
        return f;
    }

    @Override public List<JSONObject> dirty(int max) throws Exception { return store.dirty(max); }
    @Override public void sent(long id, long dirty) { store.sent(id, dirty); }
    @Override public long rev() { return prefs(c).getLong("rev", 0); }
    @Override public void apply(JSONArray a, long rev) throws Exception {
        store.apply(a);
        prefs(c).edit().putLong("rev", rev).commit();
    }
    @Override public List<SyncCore.Upload> uploads(boolean videos) { return store.uploads(videos); }
    @Override public void uploaded(String id, int kind) { store.uploaded(id, kind); }
    @Override public void resend(String id) { store.resend(id); }
    @Override public boolean stopped() { return stop; }

    @Override public SyncCore.Body open(SyncCore.Upload u) throws Exception {
        Entry e = store.byUuid(u.id);
        // 권한이 꺼지면 사진이 없는 것처럼 보이므로, 그때는 "없어짐"으로 치지 않는다
        if (e == null || !Importer.allowed(c)) return null;
        SyncCore.Body b = new SyncCore.Body();
        try {
            AssetFileDescriptor d = c.getContentResolver().openAssetFileDescriptor(Uri.parse(e.uri), "r");
            if (u.kind == SyncCore.VIDEO) {
                b.length = d.getLength();
                b.type = c.getContentResolver().getType(Uri.parse(e.uri));
                if (b.type == null) b.type = "video/mp4";
                b.in = d.createInputStream();
                return b;
            }
            d.close();
        } catch (FileNotFoundException x) { throw new SyncCore.Gone(); }
        catch (Exception x) { return null; }
        int size = u.kind == SyncCore.THUMB ? 700 : 2560;
        Bitmap p;
        try {
            p = Ui.local(c, e, size);
            if (p == null) return null;
            float k = (float) size / Math.max(p.getWidth(), p.getHeight());
            if (k < 1) p = Bitmap.createScaledBitmap(p, Math.max(1, Math.round(p.getWidth() * k)), Math.max(1, Math.round(p.getHeight() * k)), true);
        } catch (OutOfMemoryError x) { return null; }
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        p.compress(Bitmap.CompressFormat.JPEG, u.kind == SyncCore.THUMB ? 80 : 86, o);
        b.in = new ByteArrayInputStream(o.toByteArray());
        b.length = o.size();
        b.type = "image/jpeg";
        return b;
    }
}
