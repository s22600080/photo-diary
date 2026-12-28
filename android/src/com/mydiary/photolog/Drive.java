package com.mydiary.photolog;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/** 사용자의 구글 드라이브와 통신한다. 이 앱이 만든 파일만 보인다(drive.file 권한). 안드로이드에 기대지 않아 PC에서도 시험할 수 있다. */
class Drive {
    /** stale이 null이 아니면 그 토큰은 못 쓰게 됐으니 새것을 준다. */
    interface Auth { String token(String stale) throws IOException; }

    static class Refused extends IOException {
        final int status;
        final String reason;
        Refused(int s, String r) { super("HTTP " + s + " " + r); status = s; reason = r; }
        boolean full() { return status == 403 && reason.contains("storageQuotaExceeded"); }
        boolean later() { return status >= 500 || status == 429 || status == 403 && reason.toLowerCase(java.util.Locale.US).contains("ratelimit"); }
    }

    static final String HOME = "https://www.googleapis.com", FOLDER = "application/vnd.google-apps.folder";
    private static final String LIST = "nextPageToken,files(id,modifiedTime,md5Checksum,appProperties)";
    final String base;
    private final Auth auth;
    private String token, folder;
    Drive(String base, Auth auth) { this.base = base; this.auth = auth; }

    private static String enc(String s) throws IOException { return URLEncoder.encode(s, "UTF-8"); }
    private static byte[] drain(InputStream in) throws IOException {
        if (in == null) return new byte[0];
        try {
            ByteArrayOutputStream o = new ByteArrayOutputStream();
            byte[] b = new byte[16384];
            for (int n; (n = in.read(b)) > 0; ) o.write(b, 0, n);
            return o.toByteArray();
        } finally { in.close(); }
    }

    private HttpURLConnection send(String method, String url, String type, String[] head, InputStream in, long length, String bearer) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(60000);
        if (bearer != null) c.setRequestProperty("Authorization", "Bearer " + bearer);
        if (method.equals("PATCH")) { c.setRequestMethod("POST"); c.setRequestProperty("X-HTTP-Method-Override", "PATCH"); }
        else c.setRequestMethod(method);
        for (int i = 0; i < head.length; i += 2) c.setRequestProperty(head[i], head[i + 1]);
        if (in != null) {
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", type);
            c.setFixedLengthStreamingMode(length);
            byte[] b = new byte[65536];
            try {
                OutputStream o = c.getOutputStream();
                for (int n; (n = in.read(b)) > 0; ) o.write(b, 0, n);
                o.close();
            } catch (IOException cut) { // 다 보내기 전에 거절당했으면 그 이유를 알아낸다
                int s;
                try { s = c.getResponseCode(); } catch (IOException e) { throw cut; }
                if (s < 400) throw cut;
            }
        }
        return c;
    }
    private static void check(HttpURLConnection c) throws IOException {
        int s = c.getResponseCode();
        if (s < 200 || s > 299) throw new Refused(s, new String(drain(c.getErrorStream()), "UTF-8"));
    }
    /** 로그인이 만료됐으면 한 번만 새로 받아 다시 보낸다. */
    private HttpURLConnection call(String method, String path, String type, String[] head, byte[] body) throws IOException {
        for (int turn = 0; ; turn++) {
            if (token == null) token = auth.token(null);
            HttpURLConnection c = send(method, base + path, type, head, body == null ? null : new ByteArrayInputStream(body), body == null ? 0 : body.length, token);
            if (c.getResponseCode() == 401 && turn == 0) { c.disconnect(); token = auth.token(token); continue; }
            check(c);
            return c;
        }
    }
    private static final String[] NONE = {};
    private JSONObject json(String method, String path, String type, byte[] body) throws Exception {
        HttpURLConnection c = call(method, path, type, NONE, body);
        try { return new JSONObject(new String(drain(c.getInputStream()), "UTF-8")); } finally { c.disconnect(); }
    }

    String email() throws Exception { return json("GET", "/drive/v3/about?fields=" + enc("user(emailAddress)"), null, null).getJSONObject("user").getString("emailAddress"); }

    private List<JSONObject> list(String q) throws Exception {
        List<JSONObject> out = new ArrayList<JSONObject>();
        String next = "";
        do {
            JSONObject r = json("GET", "/drive/v3/files?pageSize=1000&orderBy=modifiedTime&fields=" + enc(LIST) + "&q=" + enc(q)
                    + (next.length() == 0 ? "" : "&pageToken=" + enc(next)), null, null);
            JSONArray a = r.getJSONArray("files");
            for (int i = 0; i < a.length(); i++) out.add(a.getJSONObject(i));
            next = r.optString("nextPageToken", "");
        } while (next.length() > 0);
        return out;
    }
    /** since 뒤에 생기거나 바뀐 파일, 오래된 것부터. since는 드라이브가 준 시각이다. */
    List<JSONObject> changed(String since) throws Exception {
        return list("trashed=false" + (since.length() == 0 ? "" : " and modifiedTime > '" + since + "'"));
    }
    private String folder() throws Exception {
        if (folder != null) return folder;
        List<JSONObject> l = list("trashed=false and mimeType='" + FOLDER + "' and appProperties has { key='diary' and value='folder' }");
        if (!l.isEmpty()) return folder = l.get(0).getString("id");
        JSONObject m = new JSONObject().put("name", "찍으면 일기").put("mimeType", FOLDER).put("appProperties", new JSONObject().put("diary", "folder"));
        return folder = json("POST", "/drive/v3/files?fields=id", "application/json; charset=UTF-8", m.toString().getBytes("UTF-8")).getString("id");
    }

    byte[] read(String id) throws IOException {
        HttpURLConnection c = call("GET", "/drive/v3/files/" + enc(id) + "?alt=media", null, NONE, null);
        try { return drain(c.getInputStream()); } finally { c.disconnect(); }
    }
    String link(String id) { return base + "/drive/v3/files/" + id + "?alt=media"; }
    String bearer() throws IOException { return token != null ? token : (token = auth.token(null)); }

    /** 작은 파일(글, 사진)을 한 번에 만든다. */
    String create(String name, String type, JSONObject props, byte[] data) throws Exception {
        String cut = "diary-" + java.util.UUID.randomUUID();
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        o.write(("--" + cut + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" + meta(name, type, props) + "\r\n--" + cut + "\r\nContent-Type: " + type + "\r\n\r\n").getBytes("UTF-8"));
        o.write(data);
        o.write(("\r\n--" + cut + "--").getBytes("UTF-8"));
        return json("POST", "/upload/drive/v3/files?uploadType=multipart&fields=id", "multipart/related; boundary=" + cut, o.toByteArray()).getString("id");
    }
    private String meta(String name, String type, JSONObject props) throws Exception {
        return new JSONObject().put("name", name).put("mimeType", type).put("parents", new JSONArray().put(folder())).put("appProperties", props).toString();
    }
    void write(String id, String type, byte[] data) throws Exception { json("PATCH", "/upload/drive/v3/files/" + enc(id) + "?uploadType=media&fields=id", type, data); }

    /** 큰 사진과 영상. 보낼 자리를 먼저 받고 파일을 메모리에 통째로 올리지 않고 흘려보낸다. */
    String stream(String name, String type, JSONObject props, InputStream in, long length) throws Exception {
        HttpURLConnection c = call("POST", "/upload/drive/v3/files?uploadType=resumable&fields=id", "application/json; charset=UTF-8",
                new String[]{"X-Upload-Content-Type", type, "X-Upload-Content-Length", String.valueOf(length)}, meta(name, type, props).getBytes("UTF-8"));
        String to = c.getHeaderField("Location");
        c.disconnect();
        if (to == null) throw new IOException("no upload place");
        c = send("PUT", to, type, NONE, in, length, null);
        try { check(c); return new JSONObject(new String(drain(c.getInputStream()), "UTF-8")).getString("id"); } finally { c.disconnect(); }
    }
    /** 휴지통으로 보낸다. 이미 없으면 된 것이다. */
    void trash(String id) throws Exception {
        try { json("PATCH", "/drive/v3/files/" + enc(id) + "?fields=id", "application/json; charset=UTF-8", "{\"trashed\":true}".getBytes("UTF-8")); }
        catch (Refused e) { if (e.status != 404) throw e; }
    }
}
