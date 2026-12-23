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
    private static final String[] FIELDS = {"place", "text", "mood"};
    private static Store instance;

    static synchronized Store get(Context c) {
        if (instance == null) instance = new Store(c.getApplicationContext());
        return instance;
    }
    private Store(Context c) { super(c, "diary.db", null, 2); }
    @Override public void onCreate(SQLiteDatabase db) {
        for (String s : V1) db.execSQL(s);
        for (String s : V2) db.execSQL(s);
    }
    @Override public void onUpgrade(SQLiteDatabase db, int from, int to) { if (from < 2) for (String s : V2) db.execSQL(s); }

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
    void edit(long id, String field, String value) {
        getWritableDatabase().execSQL("UPDATE entry SET " + field + "=?, " + field + "_at=?, dirty=dirty+1 WHERE _id=?",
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
    List<JSONObject> dirty(int max) throws Exception {
        List<JSONObject> out = new ArrayList<JSONObject>();
        Cursor c = getReadableDatabase().rawQuery("SELECT _id,dirty,uuid,taken,video,lat,lng,place,place_at,text,text_at,mood,mood_at,hidden"
                + " FROM entry WHERE dirty>0 AND uuid IS NOT NULL ORDER BY taken DESC LIMIT " + max, null);
        try {
            while (c.moveToNext()) {
                JSONObject o = new JSONObject().put("_id", c.getLong(0)).put("dirty", c.getLong(1)).put("id", c.getString(2))
                        .put("taken", c.getLong(3)).put("video", c.getInt(4))
                        .put("place", c.getString(7)).put("place_at", c.getLong(8)).put("text", c.getString(9)).put("text_at", c.getLong(10))
                        .put("mood", c.getString(11)).put("mood_at", c.getLong(12)).put("deleted", c.getInt(13));
                if (!c.isNull(5)) o.put("lat", c.getDouble(5)).put("lng", c.getDouble(6));
                out.add(o);
            }
        } finally { c.close(); }
        return out;
    }
    /** 보내는 사이에 또 고쳤으면 dirty 값이 달라져서 다음에 다시 보낸다. */
    void sent(long id, long dirty) { getWritableDatabase().execSQL("UPDATE entry SET dirty=0 WHERE _id=" + id + " AND dirty=" + dirty); }

    synchronized void apply(JSONArray list) throws Exception {
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            for (int i = 0; i < list.length(); i++) {
                JSONObject e = list.getJSONObject(i);
                String id = e.getString("id");
                if (!exists("uuid=?", id)) {
                    ContentValues v = new ContentValues();
                    v.put("uuid", id); v.put("uri", "cloud:" + id); v.put("dirty", 0);
                    v.put("taken", e.getLong("taken")); v.put("video", e.getInt("video"));
                    if (!e.isNull("lat") && !e.isNull("lng")) { v.put("lat", e.getDouble("lat")); v.put("lng", e.getDouble("lng")); }
                    db.insertOrThrow("entry", null, v);
                }
                for (String f : FIELDS)
                    db.execSQL("UPDATE entry SET " + f + "=?, " + f + "_at=? WHERE uuid=? AND " + f + "_at<?",
                            new Object[]{e.getString(f), e.getLong(f + "_at"), id, e.getLong(f + "_at")});
                db.execSQL("UPDATE entry SET up=up|?, hidden=max(hidden,?) WHERE uuid=?", new Object[]{e.getInt("media"), e.getInt("deleted"), id});
            }
            db.setTransactionSuccessful();
        } finally { db.endTransaction(); }
    }

    List<SyncCore.Upload> uploads(boolean videos) {
        List<SyncCore.Upload> out = new ArrayList<SyncCore.Upload>(), films = new ArrayList<SyncCore.Upload>();
        for (Entry e : read("hidden=0 AND uuid IS NOT NULL AND uri NOT LIKE 'cloud:%' AND ((up&3)<>3 OR (video=1 AND (up&4)=0))", "taken DESC", null)) {
            for (int kind : new int[]{SyncCore.THUMB, SyncCore.PHOTO, SyncCore.VIDEO}) {
                if ((e.up & kind) != 0 || (kind == SyncCore.VIDEO && !(e.video && videos))) continue;
                SyncCore.Upload u = new SyncCore.Upload();
                u.id = e.uuid; u.kind = kind;
                (kind == SyncCore.VIDEO ? films : out).add(u);
            }
        }
        out.addAll(films);
        return out;
    }
    void uploaded(String uuid, int kind) { getWritableDatabase().execSQL("UPDATE entry SET up=up|" + kind + " WHERE uuid=?", new Object[]{uuid}); }
    void resend(String uuid) { getWritableDatabase().execSQL("UPDATE entry SET dirty=dirty+1 WHERE uuid=?", new Object[]{uuid}); }
    void forgetCloud() { getWritableDatabase().execSQL("UPDATE entry SET up=0, dirty=dirty+1"); }
}
