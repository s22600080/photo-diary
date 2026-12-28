package com.mydiary.photolog;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;

/** 인터넷이 될 때 동기화한다. 앱이 닫혀 있어도 안드로이드가 실행해 준다. */
public class SyncJob extends JobService {
    private static final int ANY = 2, WIFI = 3;
    private static final Object LOCK = new Object();
    private static boolean running, again;
    static Runnable onChange; // 화면이 떠 있을 때만 있다
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private volatile Cloud current;

    static void schedule(Context c) {
        if (Cloud.account(c) == null) return;
        synchronized (LOCK) { if (running) { again = true; return; } }
        post(c, ANY, JobInfo.NETWORK_TYPE_ANY);
    }
    private static void post(Context c, int id, int network) {
        ((JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE)).schedule(
                new JobInfo.Builder(id, new ComponentName(c, SyncJob.class)).setRequiredNetworkType(network).build());
    }

    @Override public boolean onStartJob(final JobParameters params) {
        synchronized (LOCK) {
            if (running) { again = true; return false; }
            running = true;
            again = false;
        }
        final Cloud local = new Cloud(this);
        current = local;
        new Thread() {
            @Override public void run() {
                boolean retry = false;
                String error = null;
                try {
                    Drive drive = Cloud.drive(SyncJob.this);
                    if (drive != null) {
                        Importer.fillKeys(SyncJob.this);
                        SyncCore.run(local, drive, Cloud.unmetered(SyncJob.this));
                        error = local.warning();
                        Cloud.prefs(SyncJob.this).edit().putLong("ok", System.currentTimeMillis()).apply();
                    }
                } catch (Drive.Refused e) {
                    if (e.status == 401) error = "구글 로그인이 풀렸어요. 다시 연결해 주세요.";
                    else if (e.full()) error = "구글 드라이브가 가득 찼어요. 공간을 비우면 이어서 올라가요.";
                    else { error = "구글 드라이브 오류(" + e.status + "). 잠시 뒤 다시 시도해요."; retry = e.later(); }
                } catch (Exception e) {
                    android.util.Log.w("diary", "sync failed", e);
                    error = "연결이 끊겨서 잠시 뒤 다시 시도해요.";
                    retry = true;
                }
                if (local.stop) { error = null; retry = false; }
                Cloud.prefs(SyncJob.this).edit().putString("error", error).apply();
                boolean more;
                synchronized (LOCK) { running = false; more = again; }
                current = null;
                if (!local.stop) jobFinished(params, retry);
                if (more && !retry) schedule(SyncJob.this); // 멈춘 사이에 들어온 요청도 이어서 한다
                else if (!retry && !local.stop) {
                    if (!Store.get(SyncJob.this).uploads(true).isEmpty() && !Cloud.unmetered(SyncJob.this))
                        post(SyncJob.this, WIFI, JobInfo.NETWORK_TYPE_UNMETERED); // 남은 영상은 와이파이에서
                }
                MAIN.post(new Runnable() { @Override public void run() { if (onChange != null) onChange.run(); } });
            }
        }.start();
        return true;
    }
    @Override public boolean onStopJob(JobParameters params) {
        Cloud l = current;
        if (l != null) l.stop = true;
        return true;
    }
}
