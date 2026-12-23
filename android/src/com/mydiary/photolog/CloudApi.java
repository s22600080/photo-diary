package com.mydiary.photolog;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import org.json.JSONArray;
import org.json.JSONObject;

/** 클라우드 서버와의 통신. 안드로이드에 기대지 않아 PC에서도 시험할 수 있다. */
class CloudApi {
    static class Refused extends IOException {
        final int status;
        Refused(int s) { super("HTTP " + s); status = s; }
    }
    final String base, key;
    CloudApi(String base, String key) { this.base = base; this.key = key; }

    /** 주소를 다듬는다. 열쇠가 새지 않게 https만 받는다. */
    static String address(String s) {
        s = s.trim().replaceAll("/+$", "");
        if (!s.contains("://")) s = "https://" + s;
        return s.matches("https://[A-Za-z0-9.-]+\\.[A-Za-z]{2,}(:\\d+)?") ? s : null;
    }

    private HttpURLConnection open(String method, String path) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(base + path).openConnection();
        c.setRequestMethod(method);
        c.setInstanceFollowRedirects(false);
        c.setConnectTimeout(15000);
        c.setReadTimeout(60000);
        c.setRequestProperty("Authorization", "Bearer " + key);
        return c;
    }
    private static byte[] read(HttpURLConnection c) throws IOException {
        int s = c.getResponseCode();
        if (s != 200) throw new Refused(s);
        InputStream in = c.getInputStream();
        try {
            ByteArrayOutputStream o = new ByteArrayOutputStream();
            byte[] b = new byte[16384];
            for (int n; (n = in.read(b)) > 0; ) o.write(b, 0, n);
            return o.toByteArray();
        } finally { in.close(); }
    }

    JSONObject changes(long rev) throws Exception {
        HttpURLConnection c = open("GET", "/api/changes?rev=" + rev);
        try { return new JSONObject(new String(read(c), "UTF-8")); } finally { c.disconnect(); }
    }
    void push(JSONArray entries) throws Exception {
        byte[] b = new JSONObject().put("entries", entries).toString().getBytes("UTF-8");
        HttpURLConnection c = open("POST", "/api/entries");
        try {
            c.setDoOutput(true);
            c.setFixedLengthStreamingMode(b.length);
            OutputStream o = c.getOutputStream();
            o.write(b);
            o.close();
            read(c);
        } finally { c.disconnect(); }
    }
    void upload(String id, String kind, String type, long length, InputStream in) throws IOException {
        HttpURLConnection c = open("PUT", "/api/media/" + id + "/" + kind);
        try {
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", type);
            c.setFixedLengthStreamingMode(length);
            OutputStream o = c.getOutputStream();
            byte[] b = new byte[65536];
            try {
                for (int n; (n = in.read(b)) > 0; ) o.write(b, 0, n);
                o.close();
            } catch (IOException cut) { // 서버가 다 받기 전에 거절했으면 그 이유를 알아낸다
                int s;
                try { s = c.getResponseCode(); } catch (IOException e) { throw cut; }
                if (s < 400) throw cut;
                throw new Refused(s);
            }
            read(c);
        } finally { c.disconnect(); }
    }
    byte[] download(String id, String kind) throws IOException {
        HttpURLConnection c = open("GET", "/api/media/" + id + "/" + kind);
        try { return read(c); } finally { c.disconnect(); }
    }
}
