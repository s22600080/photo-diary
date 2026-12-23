package com.mydiary.photolog;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

class Entry {
    long id, taken;
    String uri, place, text, mood, uuid;
    int up;
    boolean video;
    double lat, lng;
    boolean hasLocation;

    String day() { return new SimpleDateFormat("yyyy년 M월 d일 (E)", Locale.KOREA).format(new Date(taken)); }
    String time() { return new SimpleDateFormat("a h:mm", Locale.KOREA).format(new Date(taken)); }
    String where() {
        if (place != null && place.length() > 0) return place;
        return hasLocation ? "장소 확인 중" : "위치 정보 없음";
    }
    String stamp() {
        String t = new SimpleDateFormat("a h:mm", Locale.KOREA).format(new Date(taken));
        if (place != null && place.length() > 0) return t + "  ·  " + place;
        return hasLocation ? t + "  ·  장소 확인 중" : t + "  ·  위치 정보 없음";
    }
}
