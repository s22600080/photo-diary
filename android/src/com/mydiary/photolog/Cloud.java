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

/** 클라우드 설정과, 동기화가 쓰는 폰 쪽 자료. */
// 계정 전환과 동기화 체크포인트는 다음 작업 전에 디스크에 확정해야 한다.
@android.annotation.SuppressLint("ApplySharedPref")
class Cloud implements SyncCore.Local {
    private final Context c;
    private final Store store;
    volatile boolean stop;
    private volatile String syncWarning;
    Cloud(Context c) { this.c = c.getApplicationContext(); store = Store.get(c); }

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("cloud", 0); }
    static String account(Context c) { return prefs(c).getString("account", null); }
    /** 연결돼 있으면 드라이브, 아니면 null */
    static Drive drive(final Context c) {
        final String email = account(c);
        if (email == null) return null;
        final Context app = c.getApplicationContext();
        return new Drive(Drive.HOME, new Drive.Auth() {
            @Override public String token(String stale) throws java.io.IOException { return Login.token(app, email, stale); }
        });
    }
    /** 방금 허락받은 토큰으로 어느 계정인지 알아내고 연결한다. */
    static void connect(Context c, final String token) throws Exception {
        String email = new Drive(Drive.HOME, new Drive.Auth() {
            @Override public String token(String stale) throws java.io.IOException {
                if (stale != null) throw new Drive.Refused(401, "ask");
                return token;
            }
        }).email();
        SharedPreferences p = prefs(c);
        if (!email.equals(p.getString("last", null))) {
            Store.get(c).forgetCloud(); // 새 계정이면 처음부터 다시 올린다
            p.edit().remove("mark").putString("device", java.util.UUID.randomUUID().toString().replace("-", "")).commit();
        }
        p.edit().putString("account", email).putString("last", email).remove("error").commit();
    }
    static void disconnect(Context c) { prefs(c).edit().remove("account").remove("error").commit(); }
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
        Drive d = drive(c);
        String id = Store.get(c).find(uuid, SyncCore.kind(kind));
        if (d == null || id == null) throw new FileNotFoundException();
        byte[] b = d.read(id);
        File t = File.createTempFile("dl", null, dir);
        FileOutputStream o = new FileOutputStream(t);
        try { o.write(b); } finally { o.close(); }
        if (!t.renameTo(f)) throw new FileNotFoundException();
        return f;
    }

    @Override public String device() { return prefs(c).getString("device", ""); }
    @Override public String mark() { return prefs(c).getString("mark", ""); }
    @Override public void mark(String time) { prefs(c).edit().putString("mark", time).commit(); }
    @Override public boolean seen(String file, String md5) { return store.seen(file, md5); }
    @Override public void saw(String file, String md5) { store.saw(file, md5); }
    @Override public void warn(String message) { if (syncWarning == null) syncWarning = message; }
    @Override public String warning() { return syncWarning; }
    @Override public void apply(JSONArray a) throws Exception { store.apply(a); }
    @Override public void file(String file, String id, int kind) { store.file(file, id, kind); }
    @Override public List<String> doomed() { return store.doomed(); }
    @Override public void trashed(String file) { store.trashed(file); }
    @Override public List<String> pages() { return store.pages(); }
    @Override public SyncCore.Page page(String year) throws Exception { return store.page(year); }
    @Override public void sent(SyncCore.Page p) { store.sent(p); }
    @Override public String log(String year) { return store.log(year); }
    @Override public void log(String year, String file) { store.log(year, file); }
    @Override public List<SyncCore.Upload> uploads(boolean videos) { return store.uploads(videos); }
    @Override public void uploaded(String id, int kind) { store.uploaded(id, kind); }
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
