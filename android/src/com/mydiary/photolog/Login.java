package com.mydiary.photolog;

import android.accounts.Account;
import android.app.Activity;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.IntentSender;
import com.google.android.gms.auth.api.identity.AuthorizationClient;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.ClearTokenRequest;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.Scope;
import com.google.android.gms.tasks.Tasks;
import java.io.IOException;
import java.util.Collections;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;

/**
 * 구글 로그인. 폰에 있는 구글 계정에 "이 앱이 만든 파일만" 다루는 권한을 받는다.
 * 비밀번호는 앱이 보지 못하고, 비밀 키도 앱에 넣지 않는다. 구글이 앱 이름과 서명으로 이 앱을 알아본다.
 */
class Login {
    static final int ASK = 7;
    private static final Scope FILES = new Scope("https://www.googleapis.com/auth/drive.file");

    private static AuthorizationRequest request(String email) {
        AuthorizationRequest.Builder b = AuthorizationRequest.builder().setRequestedScopes(Collections.singletonList(FILES));
        if (email != null) b.setAccount(new Account(email, "com.google"));
        return b.build();
    }

    /** 뒤에서 조용히 토큰을 받는다. 다시 허락을 받아야 하면 401로 알린다. 화면이 도는 곳에서 부르면 안 된다. */
    static String token(Context c, String email, String stale) throws IOException {
        AuthorizationClient g = Identity.getAuthorizationClient(c);
        try {
            if (stale != null) Tasks.await(g.clearToken(ClearTokenRequest.builder().setToken(stale).build()), 30, TimeUnit.SECONDS);
            AuthorizationResult r = Tasks.await(g.authorize(request(email)), 30, TimeUnit.SECONDS);
            if (r.hasResolution() || r.getAccessToken() == null) throw new Drive.Refused(401, "ask");
            return r.getAccessToken();
        } catch (ExecutionException e) {
            throw new IOException("google " + why(e.getCause()), e);
        } catch (InterruptedException e) { throw new IOException("stopped"); }
        catch (java.util.concurrent.TimeoutException e) { throw new IOException("slow"); }
    }
    static int why(Throwable t) { return t instanceof ApiException ? ((ApiException) t).getStatusCode() : -1; }

    /** 연결 버튼을 눌렀을 때. 허락 화면이 필요하면 띄우고 null, 이미 허락했으면 토큰. */
    static String ask(Activity a) throws Exception {
        AuthorizationResult r = Tasks.await(Identity.getAuthorizationClient(a).authorize(request(null)), 60, TimeUnit.SECONDS);
        PendingIntent p = r.getPendingIntent();
        if (!r.hasResolution() || p == null) return r.getAccessToken();
        try { a.startIntentSenderForResult(p.getIntentSender(), ASK, null, 0, 0, 0); }
        catch (IntentSender.SendIntentException e) { throw new IOException(e); }
        return null;
    }
    /** 허락 화면의 답. 취소했으면 null. */
    static String answer(Activity a, Intent data) {
        try {
            AuthorizationResult r = Identity.getAuthorizationClient(a).getAuthorizationResultFromIntent(data);
            return r.getGrantedScopes().contains(FILES.getScopeUri()) ? r.getAccessToken() : null;
        } catch (ApiException e) { return null; }
    }
}
