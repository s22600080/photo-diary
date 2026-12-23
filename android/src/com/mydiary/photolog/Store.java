package com.mydiary.photolog;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONObject;

/** 폰 안의 일기장. 인터넷이 없어도 여기에 먼저 저장되고, 나중에 클라우드로 보낸다. */
class Store extends SQLiteOpenHelper {
    static final String[] V1 = {"CREATE TABLE entry(_id INTEGER PRIMARY KEY, uri TEXT UNIQUE, video INTEGER, taken INTEGER,"
            + " lat REAL, lng REAL, place TEXT DEFAULT '', text TEXT DEFAULT '', mood TEXT DEFAULT '', hidden INTEGER DEFAULT 0)"};
    // uuid: 모든 기기에서 같은 이름, up: 클라우드에 있는 파일, dirty: 아직 안 보낸 수정 횟수
    static final String[] V2 = {
            "ALTER TABLE entry ADD COLUMN uuid TEXT",
            "ALTER TABLE entry ADD COLUMN up INTEGER NOT NULL DEFAULT 0",
            "ALTER TABLE entry ADD COLUMN dirty INTEGER NOT NULL DEFAULT 1",
            "ALTER TABLE entry ADD COLUMN place_at INTEGER NOT NULL DEFAULT 0",
            "ALTER TABLE entry ADD COLUMN text_at INTEGER NOT NULL DEFAULT 0",
            "ALTER TABLE entry ADD COLUMN mood_at INTEGER NOT NULL DEFAULT 0",
            "UPDATE entry SET place_at=(place<>''), text_at=(text<>'')*2, mood_at=(mood<>'')*2",
            "CREATE UNIQUE INDEX entry_uuid ON entry(uuid)"};
    // 드라이브에 있는 사진, 이미 읽은 다른 기기의 글 파일, 내가 쓰는 글 파일
    static final String[] V3 = {
            "CREATE TABLE cloud(file TEXT PRIMARY KEY, uuid TEXT NOT NULL, kind INTEGER NOT NULL)",
            "CREATE INDEX cloud_uuid ON cloud(uuid)",
            "CREATE TABLE seen(file TEXT PRIMARY KEY, md5 TEXT NOT NULL)",
            "CREATE TABLE log(year TEXT PRIMARY KEY, file TEXT NOT NULL)",
            "UPDATE entry SET up=0, dirty=dirty+1"};
    private static final String[] FIELDS = {"place", "text", "mood"};
    private static Store instance;

    static synchronized Store get(Context c) {
        if (instance == null) instance = new Store(c.getApplicationContext());
        return instance;
    }
    private Store(Context c) { super(c, "diary.db", null, 3); }
    @Override public void onCreate(SQLiteDatabase db) {
        for (String s : V1) db.execSQL(s);
        for (String s : V2) db.execSQL(s);
        for (String s : V3) db.execSQL(s);
    }
    @Override public void onUpgrade(SQLiteDatabase db, int from, int to) {
        if (from < 2) for (String s : V2) db.execSQL(s);
        if (from < 3) for (String s : V3) db.execSQL(s);
    }

    private boolean exists(String where, String arg) {
        Cursor c = getReadableDatabase().rawQuery("SELECT 1 FROM entry WHERE " + where, new String[]{arg});
        try { return c.moveToFirst(); } finally { c.close(); }
    }
    boolean has(String uri) { return exists("uri=?", uri); }

    /** 새 사진. 클라우드에서 이미 받은 기록이면 폰의 원본과 이어 준다. */
    synchronized void insert(ContentValues v) {
        SQLiteDatabase db = getWritableDatabase();
        if (exists("uuid=?", v.getAsString("uuid")))
            db.execSQL("UPDATE entry SET uri=? WHERE uuid=? AND uri LIKE 'cloud:%'", new Object[]{v.getAsString("uri"), v.getAsString("uuid")});
        else db.insertWithOnConflict("entry", null, v, SQLiteDatabase.CONFLICT_IGNORE);
    }
    /** 시계가 앞선 다른 기기에서 고친 글이라도, 그것을 보고 다시 고치면 내가 고친 것이 나중이 된다. */
    void edit(long id, String field, String value) {
        getWritableDatabase().execSQL("UPDATE entry SET " + field + "=?, " + field + "_at=max(?," + field + "_at+1), dirty=dirty+1 WHERE _id=?",
                new Object[]{value, System.currentTimeMillis(), id});
    }
    /** 자동으로 찾은 장소는 직접 적은 것을 덮지 않는다. */
    void foundPlace(long id, String place) {
        getWritableDatabase().execSQL("UPDATE entry SET place=?, place_at=1, dirty=dirty+1 WHERE _id=? AND place_at=0", new Object[]{place, id});
    }
    void hide(long id) { getWritableDatabase().execSQL("UPDATE entry SET hidden=1, dirty=dirty+1 WHERE _id=" + id); }
    void setKey(long id, String uuid) {
        ContentValues v = new ContentValues();
        v.put("uuid", uuid);
        if (getWritableDatabase().updateWithOnConflict("entry", v, "_id=" + id, null, SQLiteDatabase.CONFLICT_IGNORE) == 0) {
            v.put("uuid", UUID.randomUUID().toString().replace("-", "")); // 똑같은 사진이 두 장
            getWritableDatabase().update("entry", v, "_id=" + id, null);
        }
    }

    List<Entry> query(String where, String order) { return read("hidden=0" + (where == null ? "" : " AND " + where), order, null); }
    List<Entry> withoutKey() { return read("uuid IS NULL", "_id", null); }
    Entry byUuid(String uuid) {
        List<Entry> l = read("uuid=?", "_id", new String[]{uuid});
        return l.isEmpty() ? null : l.get(0);
    }
    private List<Entry> read(String where, String order, String[] args) {
        List<Entry> out = new ArrayList<Entry>();
        Cursor c = getReadableDatabase().rawQuery("SELECT _id,uri,video,taken,lat,lng,place,text,mood,uuid,up FROM entry WHERE "
                + where + " ORDER BY " + order, args);
        try {
            while (c.moveToNext()) {
                Entry e = new Entry();
                e.id = c.getLong(0); e.uri = c.getString(1); e.video = c.getInt(2) == 1; e.taken = c.getLong(3);
                e.hasLocation = !c.isNull(4); e.lat = c.getDouble(4); e.lng = c.getDouble(5);
                e.place = c.getString(6); e.text = c.getString(7); e.mood = c.getString(8);
                e.uuid = c.getString(9); e.up = c.getInt(10);
                out.add(e);
            }
        } finally { c.close(); }
        return out;
    }

    // ---- 동기화 ----
    private static final String YEAR = "strftime('%Y',taken/1000,'unixepoch')";
    private List<String> strings(String sql, String... args) {
        List<String> out = new ArrayList<String>();
        Cursor c = getReadableDatabase().rawQuery(sql, args);
        try { while (c.moveToNext()) out.add(c.getString(0)); } finally { c.close(); }
        return out;
    }
    private String one(String sql, String... args) { List<String> l = strings(sql, args); return l.isEmpty() ? null : l.get(0); }

    List<String> pages() { return strings("SELECT DISTINCT " + YEAR + " FROM entry WHERE dirty>0 AND uuid IS NOT NULL ORDER BY 1 DESC"); }
    /** 그 해의 기록 전부. 뺀 기록은 글과 장소를 비우고 "지웠음"만 남긴다. */
    SyncCore.Page page(String year) throws Exception {
        SyncCore.Page p = new SyncCore.Page();
        Cursor c = getReadableDatabase().rawQuery("SELECT _id,dirty,uuid,taken,video,lat,lng,place,place_at,text,text_at,mood,mood_at,hidden"
                + " FROM entry WHERE uuid IS NOT NULL AND " + YEAR + "=? ORDER BY taken", new String[]{year});
        try {
            while (c.moveToNext()) {
                boolean gone = c.getInt(13) == 1;
                JSONObject o = new JSONObject().put("id", c.getString(2)).put("taken", c.getLong(3)).put("video", c.getInt(4));
                if (gone) o.put("deleted", 1);
                else {
                    for (int i = 0; i < 3; i++) if (c.getLong(8 + 2 * i) > 0) o.put(FIELDS[i], c.getString(7 + 2 * i)).put(FIELDS[i] + "_at", c.getLong(8 + 2 * i));
                    if (!c.isNull(5)) o.put("lat", c.getDouble(5)).put("lng", c.getDouble(6));
                }
                p.entries.put(o);
                if (c.getLong(1) > 0) p.dirty.add(new long[]{c.getLong(0), c.getLong(1)});
            }
        } finally { c.close(); }
        return p;
    }
    /** 보내는 사이에 또 고쳤으면 dirty 값이 달라져서 다음에 다시 보낸다. */
    synchronized void sent(SyncCore.Page p) {
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            for (long[] d : p.dirty) db.execSQL("UPDATE entry SET dirty=0 WHERE _id=" + d[0] + " AND dirty=" + d[1]);
            db.setTransactionSuccessful();
        } finally { db.endTransaction(); }
    }

    synchronized void apply(JSONArray list) throws Exception {
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            for (int i = 0; i < list.length(); i++) {
                JSONObject e = list.optJSONObject(i);
                String id = e == null ? "" : e.optString("id");
                if (!id.matches("[0-9a-f]{32}")) continue; // 드라이브의 파일은 사람이 고칠 수 있으니 모양을 확인한다
                boolean gone = e.optInt("deleted") == 1;
                if (!exists("uuid=?", id)) {
                    ContentValues v = new ContentValues();
                    v.put("uuid", id); v.put("uri", "cloud:" + id); v.put("dirty", 0); v.put("hidden", gone ? 1 : 0);
                    v.put("taken", e.optLong("taken")); v.put("video", e.optInt("video") == 1 ? 1 : 0);
                    db.insertOrThrow("entry", null, v);
                    db.execSQL("UPDATE entry SET up=(SELECT coalesce(sum(kind),0) FROM (SELECT DISTINCT kind FROM cloud WHERE uuid=?)) WHERE uuid=?", new Object[]{id, id});
                }
                if (gone) { // 내 글 파일에서도 내용이 지워지도록 다시 보낸다
                    db.execSQL("UPDATE entry SET hidden=1, dirty=dirty+1 WHERE uuid=? AND hidden=0", new Object[]{id});
                    continue;
                }
                if (!Double.isNaN(e.optDouble("lat")) && !Double.isNaN(e.optDouble("lng")))
                    db.execSQL("UPDATE entry SET lat=?, lng=? WHERE uuid=? AND lat IS NULL", new Object[]{e.optDouble("lat"), e.optDouble("lng"), id});
                for (String f : FIELDS) { // 같은 때에 고쳤으면 어느 기기에서나 같은 쪽이 남게 글자로 정한다
                    long at = e.optLong(f + "_at");
                    String value = e.optString(f);
                    if (at > 0) db.execSQL("UPDATE entry SET " + f + "=?, " + f + "_at=? WHERE uuid=? AND (" + f + "_at<? OR (" + f + "_at=? AND " + f + "<?))",
                            new Object[]{value, at, id, at, at, value});
                }
            }
            db.setTransactionSuccessful();
        } finally { db.endTransaction(); }
    }

    boolean seen(String file, String md5) { return one("SELECT 1 FROM seen WHERE file=? AND md5=?", file, md5) != null; }
    void saw(String file, String md5) { getWritableDatabase().execSQL("INSERT OR REPLACE INTO seen(file,md5) VALUES(?,?)", new Object[]{file, md5}); }
    String log(String year) { return one("SELECT file FROM log WHERE year=?", year); }
    void log(String year, String file) { getWritableDatabase().execSQL("INSERT OR REPLACE INTO log(year,file) VALUES(?,?)", new Object[]{year, file}); }

    synchronized void file(String file, String uuid, int kind) {
        getWritableDatabase().execSQL("INSERT OR IGNORE INTO cloud(file,uuid,kind) VALUES(?,?,?)", new Object[]{file, uuid, kind});
        uploaded(uuid, kind);
    }
    String find(String uuid, int kind) { return one("SELECT file FROM cloud WHERE uuid=? AND kind=" + kind + " ORDER BY rowid DESC", uuid); }
    List<String> doomed() { return strings("SELECT file FROM cloud WHERE uuid IN (SELECT uuid FROM entry WHERE hidden=1)"); }
    void trashed(String file) { getWritableDatabase().execSQL("DELETE FROM cloud WHERE file=?", new Object[]{file}); }

    List<SyncCore.Upload> uploads(boolean videos) {
        List<SyncCore.Upload> out = new ArrayList<SyncCore.Upload>(), films = new ArrayList<SyncCore.Upload>();
        for (Entry e : read("hidden=0 AND uuid IS NOT NULL AND uri NOT LIKE 'cloud:%' AND ((up&3)<>3 OR (video=1 AND (up&4)=0))", "taken DESC", null)) {
            for (int kind : new int[]{SyncCore.THUMB, SyncCore.PHOTO, SyncCore.VIDEO}) {
                if ((e.up & kind) != 0 || (kind == SyncCore.VIDEO && !(e.video && videos))) continue;
                SyncCore.Upload u = new SyncCore.Upload();
                u.id = e.uuid; u.kind = kind; u.taken = e.taken;
                (kind == SyncCore.VIDEO ? films : out).add(u);
            }
        }
        out.addAll(films);
        return out;
    }
    void uploaded(String uuid, int kind) { getWritableDatabase().execSQL("UPDATE entry SET up=up|" + kind + " WHERE uuid=?", new Object[]{uuid}); }
    /** 다른 구글 계정으로 바꾸면 처음부터 다시 올린다. */
    synchronized void forgetCloud() {
        SQLiteDatabase db = getWritableDatabase();
        for (String t : new String[]{"cloud", "seen", "log"}) db.execSQL("DELETE FROM " + t);
        db.execSQL("UPDATE entry SET up=0, dirty=dirty+1");
    }
}
