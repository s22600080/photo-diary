package com.mydiary.photolog;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.net.Uri;
import android.provider.MediaStore;

/** 새 사진이 생기면 안드로이드가 깨워 주는 작업. */
public class ImportJob extends JobService {
    static void schedule(Context c) {
        try {
            JobInfo.Builder b = new JobInfo.Builder(1, new ComponentName(c, ImportJob.class));
            Class<?> t = Class.forName("android.app.job.JobInfo$TriggerContentUri");
            for (Uri u : new Uri[]{MediaStore.Images.Media.EXTERNAL_CONTENT_URI, MediaStore.Video.Media.EXTERNAL_CONTENT_URI}) {
                Object trigger = t.getConstructor(Uri.class, int.class).newInstance(u, 1); // 하위 항목 변화까지
                JobInfo.Builder.class.getMethod("addTriggerContentUri", t).invoke(b, trigger);
            }
            ((JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE)).schedule(b.build());
        } catch (Exception e) {
            android.util.Log.w("diary", "schedule failed", e);
        }
    }

    @Override public boolean onStartJob(final JobParameters params) {
        new Thread() {
            @Override public void run() {
                // 카메라가 파일 저장을 마칠 시간을 조금 준다
                try { Thread.sleep(2000); } catch (InterruptedException ignored) { }
                Importer.run(ImportJob.this);
                SyncJob.schedule(ImportJob.this);
                Widget.refresh(ImportJob.this);
                jobFinished(params, false);
                schedule(ImportJob.this);
            }
        }.start();
        return true;
    }
    @Override public boolean onStopJob(JobParameters params) { return true; }
}
