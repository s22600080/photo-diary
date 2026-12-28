package com.mydiary.photolog;

import java.io.IOException;
import java.io.InputStream;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * 동기화 순서: 다른 기기의 변경 받기 → 지운 사진 치우기 → 글 보내기 → 사진 올리기. 언제 끊겨도 다시 하면 이어진다.
 *
 * 글은 기기마다, 해마다 자기 파일 하나에만 쓴다. 그래서 두 기기가 동시에 써도 서로 덮지 않는다.
 * 읽을 때 모든 기기의 파일을 합치고, 칸마다 나중에 고친 쪽을 남긴다.
 */
class SyncCore {
    static final int THUMB = 1, PHOTO = 2, VIDEO = 4;
    static final long MAX_VIDEO = 95L << 20;
    static final long MAX_BUFFERED_MEDIA = 8L << 20;
    private static final long OVERLAP = 10 * 60000; // 드라이브 검색에 늦게 나타나는 파일을 놓치지 않게 조금 겹쳐 받는다

    static class Upload { String id; int kind; long taken; }
    static class Body { InputStream in; long length; String type; }
    static class Gone extends Exception { }
    /** 한 해의 기록 전부와, 보낸 뒤 지울 "안 보냄" 표시. */
    static class Page { JSONArray entries = new JSONArray(); List<long[]> dirty = new java.util.ArrayList<long[]>(); }

    interface Local {
        String device();
        String mark();
        void mark(String time);
        boolean seen(String file, String md5);
        void saw(String file, String md5);
        /** 비동기 동기화는 가능한 작업을 계속하되, 손상된 원격 자료를 사용자에게 알린다. */
        default void warn(String message) { }
        default String warning() { return null; }
        void apply(JSONArray entries) throws Exception;
        /** 드라이브에 있는 사진 */
        void file(String file, String id, int kind);
        List<String> doomed();
        void trashed(String file);
        /** 보낼 글이 있는 해 */
        List<String> pages();
        Page page(String year) throws Exception;
        void sent(Page p);
        String log(String year);
        void log(String year, String file);
        List<Upload> uploads(boolean videos);
        /** 읽지 못하면 null, 원본이 없어졌으면 Gone. */
        Body open(Upload u) throws Exception;
        void uploaded(String id, int kind);
        boolean stopped();
    }

    static String name(int kind) { return kind == THUMB ? "thumb" : kind == PHOTO ? "photo" : "video"; }
    static int kind(String name) { return name.equals("thumb") ? THUMB : name.equals("photo") ? PHOTO : name.equals("video") ? VIDEO : 0; }
    private static SimpleDateFormat clock(String f) { SimpleDateFormat s = new SimpleDateFormat(f, Locale.US); s.setTimeZone(TimeZone.getTimeZone("UTC")); return s; }
    static String back(String time) throws Exception {
        if (time.length() == 0) return time;
        SimpleDateFormat f = clock("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'");
        return f.format(new Date(f.parse(time).getTime() - OVERLAP));
    }

    static void run(Local local, Drive drive, boolean videos) throws Exception {
        pull(local, drive);
        for (String f : local.doomed()) { halt(local); drive.trash(f); local.trashed(f); }
        push(local, drive);
        for (Upload u : local.uploads(videos)) {
            halt(local);
            Body b;
            try { b = local.open(u); } catch (Gone g) { local.uploaded(u.id, u.kind); continue; }
            if (b == null) continue;
            if (b.in == null || b.type == null || b.length < 0) {
                local.warn("사진 파일 정보를 읽지 못해 업로드를 보류했어요. 원본 파일을 확인한 뒤 다시 동기화해 주세요.");
                continue;
            }
            try {
                if (u.kind == VIDEO && b.length > MAX_VIDEO) { local.uploaded(u.id, u.kind); continue; }
                SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd HH.mm.ss", Locale.US);
                String name = f.format(new Date(u.taken)) + (u.kind == THUMB ? " 작게" : "") + (u.kind == VIDEO ? ".mp4" : ".jpg");
                JSONObject props = new JSONObject().put("diary", name(u.kind)).put("entry", u.id);
                String id = u.kind == VIDEO || b.length > MAX_BUFFERED_MEDIA
                        ? drive.stream(name, b.type, props, b.in, b.length)
                        : drive.create(name, b.type, props, all(b));
                local.file(id, u.id, u.kind);
            } finally { b.in.close(); }
        }
        push(local, drive); // 올리는 동안 쓴 글
    }
    private static void halt(Local l) throws IOException { if (l.stopped()) throw new IOException("stopped"); }
    private static byte[] all(Body b) throws IOException {
        byte[] out = new byte[(int) b.length];
        new java.io.DataInputStream(b.in).readFully(out);
        return out;
    }

    static JSONArray parseLog(Local local, byte[] data) {
        try {
            return new JSONObject(new String(data, java.nio.charset.StandardCharsets.UTF_8)).getJSONArray("entries");
        } catch (org.json.JSONException broken) {
            local.warn("드라이브의 기록 파일 하나를 읽지 못해 건너뛰었어요. 원본은 드라이브에 그대로 남아 있어요. JSON 파일을 복구하면 다시 가져올 수 있어요.");
            return new JSONArray();
        }
    }

    private static void pull(Local local, Drive drive) throws Exception {
        String last = local.mark();
        for (JSONObject f : drive.changed(back(last))) {
            halt(local);
            JSONObject p = f.optJSONObject("appProperties");
            String what = p == null ? "" : p.optString("diary"), id = f.getString("id"), md5 = f.optString("md5Checksum");
            if (what.equals("log")) {
                if (p.optString("device").equals(local.device())) local.log(p.optString("year"), id);
                else if (!local.seen(id, md5)) {
                    local.apply(parseLog(local, drive.read(id)));
                    local.saw(id, md5);
                }
            } else if (kind(what) != 0 && p.optString("entry").matches("[0-9a-f]{32}")) local.file(id, p.getString("entry"), kind(what));
            if (f.getString("modifiedTime").compareTo(last) > 0) last = f.getString("modifiedTime");
        }
        local.mark(last);
    }

    private static void push(Local local, Drive drive) throws Exception {
        for (String year : local.pages()) {
            halt(local);
            Page p = local.page(year);
            byte[] data = new JSONObject().put("app", "photo-diary").put("version", 2).put("entries", p.entries).toString().getBytes("UTF-8");
            String id = local.log(year);
            if (id != null) try { drive.write(id, "application/json", data); } catch (Drive.Refused e) { if (e.status != 404) throw e; id = null; }
            if (id == null) local.log(year, drive.create("글 " + year + " (" + local.device().substring(0, 6) + ").json", "application/json",
                    new JSONObject().put("diary", "log").put("device", local.device()).put("year", year), data));
            local.sent(p);
        }
    }
}
