package com.mydiary.photolog;

import android.Manifest;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.location.Address;
import android.location.Geocoder;
import android.media.ExifInterface;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import java.io.InputStream;
import java.util.Calendar;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** 카메라로 새로 찍은 사진과 영상을 일기장에 넣는다. */
// minSdk 26의 기존 EXIF 해석을 보존한다. 미디어 가져오기 회귀를 피하기 위한 호환성 예외.
@android.annotation.SuppressLint("ExifInterface")
class Importer {
    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("p", 0); }
    static boolean isOn(Context c) { return prefs(c).getBoolean("on", true); }
    /** 많이 가져올 때 중간중간 화면을 채운다. 화면이 떠 있을 때만 있다. */
    static volatile Runnable onBatch;

    static boolean allowed(Context c) {
        if (Build.VERSION.SDK_INT >= 34 &&
                c.checkSelfPermission("android.permission.READ_MEDIA_VISUAL_USER_SELECTED") == PackageManager.PERMISSION_GRANTED) return true;
        String p = Build.VERSION.SDK_INT >= 33 ? "android.permission.READ_MEDIA_IMAGES" : Manifest.permission.READ_EXTERNAL_STORAGE;
        return c.checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED;
    }

    /** 처음에는 오늘 찍은 것부터. 다시 켜면 켠 시각부터. */
    static long since(Context c) {
        long s = prefs(c).getLong("since", 0);
        if (s == 0) {
            Calendar d = Calendar.getInstance();
            d.set(Calendar.HOUR_OF_DAY, 0); d.set(Calendar.MINUTE, 0); d.set(Calendar.SECOND, 0);
            s = d.getTimeInMillis() / 1000;
            prefs(c).edit().putLong("since", s).apply();
        }
        return s;
    }

    static class Album { String id, name, path; int count; }

    /** 직접 고른 적이 없으면 스크린샷, 내려받은 것, 메신저로 받은 것만 꺼 둔다. */
    static boolean albumOn(Context c, String id, String path) {
        String s = path == null ? "" : path.toLowerCase(Locale.US);
        boolean received = s.matches(".*/(screenshots?|screen ?record(er|ings?|s)?|downloads?|kakaotalk[^/]*|whatsapp[^/]*|telegram[^/]*|line|messenger|discord)/.*");
        return prefs(c).getBoolean("album" + id, !received);
    }

    static List<Album> albums(Context c) {
        java.util.Map<String, Album> all = new java.util.LinkedHashMap<String, Album>();
        for (Uri base : new Uri[]{MediaStore.Images.Media.EXTERNAL_CONTENT_URI, MediaStore.Video.Media.EXTERNAL_CONTENT_URI}) {
            Cursor q;
            try { q = c.getContentResolver().query(base, new String[]{"bucket_id", "bucket_display_name", "_data"}, null, null, "date_added DESC"); }
            catch (SecurityException e) { continue; }
            if (q == null) continue;
            try {
                while (q.moveToNext()) {
                    Album a = all.get(q.getString(0));
                    if (a == null) {
                        a = new Album();
                        a.id = q.getString(0);
                        a.name = q.getString(1) == null ? "기타" : q.getString(1);
                        a.path = q.getString(2);
                        all.put(a.id, a);
                    }
                    a.count++;
                }
            } finally { q.close(); }
        }
        return new java.util.ArrayList<Album>(all.values());
    }

    static synchronized void run(Context c) {
        if (!isOn(c) || !allowed(c)) return;
        try {
            scan(c, MediaStore.Images.Media.EXTERNAL_CONTENT_URI, false);
            scan(c, MediaStore.Video.Media.EXTERNAL_CONTENT_URI, true);
            namePlaces(c);
        } catch (Exception e) {
            android.util.Log.w("diary", "import failed", e);
        }
    }

    /** 앱을 다시 깔아도 같은 사진이면 같은 이름이 나온다. 그래서 중복으로 올라가지 않는다. */
    static String key(long taken, String name, long size) {
        try {
            byte[] b = java.security.MessageDigest.getInstance("SHA-256").digest(((taken > 0 ? taken / 1000 : 0) + "|" + name + "|" + size).getBytes("UTF-8"));
            StringBuilder s = new StringBuilder();
            for (int i = 0; i < 16; i++) s.append(String.format(Locale.US, "%02x", b[i]));
            return s.toString();
        } catch (Exception e) { throw new IllegalStateException(e); }
    }
    /** 예전 버전에서 담은 기록에 이름을 붙인다. */
    static void fillKeys(Context c) {
        for (Entry e : Store.get(c).withoutKey()) {
            String key = null;
            Cursor q = c.getContentResolver().query(Uri.parse(e.uri), new String[]{"datetaken", "_display_name", "_size"}, null, null, null);
            if (q != null) try { if (q.moveToFirst()) key = key(q.getLong(0), q.getString(1), q.getLong(2)); } finally { q.close(); }
            Store.get(c).setKey(e.id, key != null ? key : java.util.UUID.randomUUID().toString().replace("-", ""));
        }
    }

    private static void scan(Context c, Uri base, boolean video) {
        // 갤러리에 보이는 모든 앨범. 꺼 둔 앨범만 건너뛴다.
        String[] cols = {"_id", "date_added", "datetaken", "bucket_id", "_data", "_display_name", "_size"};
        String where = "date_added>=? AND _size>0";
        Cursor q = c.getContentResolver().query(base, cols, where, new String[]{String.valueOf(since(c))}, "date_added DESC");
        if (q == null) return;
        int added = 0;
        try {
            while (q.moveToNext()) {
                Uri uri = ContentUris.withAppendedId(base, q.getLong(0));
                if (!albumOn(c, q.getString(3), q.getString(4)) || Store.get(c).has(uri.toString())) continue;
                ContentValues v = new ContentValues();
                v.put("uri", uri.toString());
                v.put("video", video ? 1 : 0);
                long taken = q.getLong(2);
                v.put("uuid", key(taken, q.getString(5), q.getLong(6)));
                v.put("taken", taken > 0 ? taken : (taken = video ? 0 : shot(c, uri)) > 0 ? taken : q.getLong(1) * 1000);
                double[] at = location(c, uri, video);
                if (at != null) { v.put("lat", at[0]); v.put("lng", at[1]); }
                Store.get(c).insert(v);
                Runnable show = onBatch;
                if (++added % 60 == 0 && show != null) show.run();
            }
        } finally { q.close(); }
    }

    /** 안드로이드 10부터는 원본을 요청해야 위치 정보가 지워지지 않는다. */
    private static Uri original(Uri uri) {
        if (Build.VERSION.SDK_INT < 29) return uri;
        try {
            return (Uri) MediaStore.class.getMethod("setRequireOriginal", Uri.class).invoke(null, uri);
        } catch (Exception e) { return uri; }
    }

    private static double[] location(Context c, Uri uri, boolean video) {
        // GPS 위치는 민감 정보이므로 사용자가 설정에서 명시적으로 켠 경우에만 읽는다.
        if (!prefs(c).getBoolean("location_on", false)) return null;
        try {
            if (video) {
                MediaMetadataRetriever r = new MediaMetadataRetriever();
                try {
                    r.setDataSource(c, original(uri));
                    String s = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_LOCATION);
                    if (s == null) return null;
                    Matcher m = Pattern.compile("([+-][0-9.]+)([+-][0-9.]+)").matcher(s);
                    return m.find() ? new double[]{Double.parseDouble(m.group(1)), Double.parseDouble(m.group(2))} : null;
                } finally { r.release(); }
            }
            InputStream in = c.getContentResolver().openInputStream(original(uri));
            try {
                ExifInterface x = ExifInterface.class.getConstructor(InputStream.class).newInstance(in);
                float[] f = new float[2];
                return x.getLatLong(f) ? new double[]{f[0], f[1]} : null;
            } finally { in.close(); }
        } catch (Exception e) { return null; }
    }

    /** 옮겨 온 사진은 갤러리가 찍은 때를 모를 수 있다. 사진 안에 적힌 때를 읽는다. */
    private static long shot(Context c, Uri uri) {
        try (InputStream in = c.getContentResolver().openInputStream(uri)) {
            String s = new ExifInterface(in).getAttribute(ExifInterface.TAG_DATETIME_ORIGINAL);
            if (s == null) return 0;
            long t = new java.text.SimpleDateFormat("yyyy:MM:dd HH:mm:ss", Locale.US).parse(s).getTime();
            return t > System.currentTimeMillis() + 86_400_000L ? 0 : t;
        } catch (Exception e) { return 0; }
    }

    private static void namePlaces(Context c) {
        if (!Geocoder.isPresent()) return;
        Geocoder g = new Geocoder(c, Locale.KOREA);
        for (Entry e : Store.get(c).query("lat IS NOT NULL AND place_at=0", "taken DESC LIMIT 200")) {
            try {
                List<Address> list = g.getFromLocation(e.lat, e.lng, 1);
                if (list == null || list.isEmpty()) continue;
                Address a = list.get(0);
                StringBuilder s = new StringBuilder();
                for (String part : new String[]{a.getLocality() != null ? a.getLocality() : a.getAdminArea(), a.getSubLocality(), a.getThoroughfare()}) {
                    if (part != null && s.indexOf(part) < 0) s.append(s.length() > 0 ? " " : "").append(part);
                }
                if (s.length() > 0) Store.get(c).foundPlace(e.id, s.toString());
            } catch (Exception ex) { return; } // 인터넷이 없으면 다음에 다시
        }
    }
}
