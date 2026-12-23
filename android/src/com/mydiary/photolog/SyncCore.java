package com.mydiary.photolog;

import java.io.IOException;
import java.io.InputStream;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/** 동기화 순서: 바뀐 글 보내기 → 다른 기기의 변경 받기 → 사진 올리기. 언제 끊겨도 다시 하면 이어진다. */
class SyncCore {
    static final int THUMB = 1, PHOTO = 2, VIDEO = 4;
    static final long MAX_VIDEO = 95L << 20;

    static class Upload { String id; int kind; }
    static class Body { InputStream in; long length; String type; }
    static class Gone extends Exception { }

    interface Local {
        /** 보낼 기록. "_id"와 "dirty"는 폰 안에서만 쓰는 값. */
        List<JSONObject> dirty(int max) throws Exception;
        void sent(long id, long dirty);
        long rev();
        void apply(JSONArray entries, long rev) throws Exception;
        List<Upload> uploads(boolean videos);
        /** 읽지 못하면 null, 원본이 없어졌으면 Gone. */
        Body open(Upload u) throws Exception;
        void uploaded(String id, int kind);
        void resend(String id);
        boolean stopped();
    }

    static String name(int kind) { return kind == THUMB ? "thumb" : kind == PHOTO ? "photo" : "video"; }

    static void run(Local local, CloudApi api, boolean videos) throws Exception {
        push(local, api);
        for (boolean more = true; more && !local.stopped(); ) {
            JSONObject r = api.changes(local.rev());
            local.apply(r.getJSONArray("entries"), r.getLong("rev"));
            more = r.getBoolean("more");
        }
        for (Upload u : local.uploads(videos)) {
            if (local.stopped()) throw new IOException("stopped");
            Body b;
            try { b = local.open(u); } catch (Gone g) { local.uploaded(u.id, u.kind); continue; }
            if (b == null) continue;
            try {
                if (u.kind == VIDEO && b.length > MAX_VIDEO) { local.uploaded(u.id, u.kind); continue; }
                api.upload(u.id, name(u.kind), b.type, b.length, b.in);
                local.uploaded(u.id, u.kind);
            } catch (CloudApi.Refused e) {
                if (e.status == 410 || e.status == 413) local.uploaded(u.id, u.kind); // 지워졌거나 너무 큼
                else if (e.status == 404) local.resend(u.id);
                else throw e;
            } finally { b.in.close(); }
        }
        push(local, api);
    }

    private static void push(Local local, CloudApi api) throws Exception {
        while (!local.stopped()) {
            List<JSONObject> list = local.dirty(10);
            if (list.isEmpty()) return;
            JSONArray out = new JSONArray();
            for (JSONObject e : list) {
                JSONObject o = new JSONObject(e.toString());
                o.remove("_id");
                o.remove("dirty");
                out.put(o);
            }
            api.push(out);
            for (JSONObject e : list) local.sent(e.getLong("_id"), e.getLong("dirty"));
        }
    }
}
