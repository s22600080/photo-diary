package com.mydiary.photolog;
import android.content.*; import java.io.*; import java.util.*; import org.json.*;
/** 실제 서버(npm run dev)에 폰 두 대가 붙은 상황을 시험한다. */
public class SyncTest {
  static class Phone implements SyncCore.Local {
    final Store s; long rev; Set<String> gone=new HashSet<>(); int sentFiles; Runnable during;
    Phone(String f) throws Exception { java.lang.reflect.Constructor<Store> k=Store.class.getDeclaredConstructor(Context.class); k.setAccessible(true); s=k.newInstance(new Context(f)); }
    public List<JSONObject> dirty(int n) throws Exception { List<JSONObject> l=s.dirty(n); if(during!=null&&!l.isEmpty()){Runnable r=during;during=null;r.run();} return l; }
    public void sent(long i,long d){s.sent(i,d);} public long rev(){return rev;} public void apply(JSONArray a,long r) throws Exception {s.apply(a);rev=r;}
    public List<SyncCore.Upload> uploads(boolean v){return s.uploads(v);} public void uploaded(String i,int k){s.uploaded(i,k);} public void resend(String i){s.resend(i);} public boolean stopped(){return false;}
    public SyncCore.Body open(SyncCore.Upload u) throws Exception { if(gone.contains(u.id)) throw new SyncCore.Gone(); SyncCore.Body b=new SyncCore.Body(); byte[] x=(u.id+u.kind).getBytes(); b.in=new ByteArrayInputStream(x); b.length=x.length; b.type=u.kind==4?"video/mp4":"image/jpeg"; sentFiles++; return b; }
    void shoot(String id,String uri,boolean video,long t){ ContentValues v=new ContentValues(); v.put("uuid",id);v.put("uri",uri);v.put("video",video?1:0);v.put("taken",t); s.insert(v); }
    Entry e(String id){return s.byUuid(id);}
  }
  static String id(){return UUID.randomUUID().toString().replace("-","");}
  static int n; static void ok(boolean b,String m){ if(!b) throw new AssertionError(m); System.out.println("ok "+(++n)+" "+m); }
  public static void main(String[] a) throws Exception {
    Class.forName("org.sqlite.JDBC"); CloudApi api=new CloudApi("http://127.0.0.1:8787",a[0]); File d=new File(a[1]);
    // 0.3에서 쓰던 일기장
    android.database.sqlite.SQLiteDatabase old=null; try(java.sql.Connection k=java.sql.DriverManager.getConnection("jdbc:sqlite:"+d+"/a.db");java.sql.Statement q=k.createStatement()){q.execute(Store.V1[0]);q.execute("INSERT INTO entry(uri,video,taken,place,text) VALUES('content://old/1',0,1000,'성수동','예전 글'),('content://old/2',0,900,'','')");}
    Phone A=new Phone(d+"/a.db");
    ok(A.s.withoutKey().size()==2 && A.s.query(null,"taken DESC").get(0).text.equals("예전 글"),"0.3 일기가 그대로 남는다");
    String o1=id(),o2=id(); List<Entry> l=A.s.withoutKey(); A.s.setKey(l.get(0).id,o1); A.s.setKey(l.get(1).id,o2); 
    String p=id(),v=id(); A.shoot(p,"content://m/1",false,5000); A.shoot(v,"content://m/2",true,6000);
    SyncCore.run(A,api,false);
    ok(A.e(p).up==3&&A.e(v).up==3&&A.s.uploads(false).isEmpty()&&A.s.uploads(true).size()==1,"사진은 올라가고 영상은 와이파이를 기다린다");
    SyncCore.run(A,api,true); ok(A.e(v).up==7&&A.s.dirty(99).isEmpty(),"와이파이에서 영상까지 올라간다");
    int f=A.sentFiles; SyncCore.run(A,api,true); ok(A.sentFiles==f,"다시 동기화해도 또 올리지 않는다");
    Phone B=new Phone(d+"/b.db"); SyncCore.run(B,api,true);
    ok(B.e(o1).text.equals("예전 글")&&B.e(p).uri.equals("cloud:"+p)&&B.e(p).up==3,"새 폰에서 일기가 복구된다");
    ok(new String(api.download(p,"photo")).equals(p+"2"),"새 폰에서 사진을 받는다");
    B.shoot(p,"content://new/9",false,5000); ok(B.e(p).uri.equals("content://new/9")&&B.s.query("uuid='"+p+"'","_id").size()==1,"같은 사진을 다시 담아도 중복되지 않는다");
    A.s.edit(A.e(p).id,"text","폰에서 쓴 글"); B.s.edit(B.e(p).id,"mood","😊 좋음"); SyncCore.run(B,api,true); SyncCore.run(A,api,true); SyncCore.run(B,api,true);
    ok(A.e(p).mood.equals("😊 좋음")&&B.e(p).text.equals("폰에서 쓴 글"),"서로 다른 칸을 고치면 둘 다 남는다");
    A.s.foundPlace(A.e(p).id,"자동 장소"); SyncCore.run(A,api,true); Thread.sleep(5); B.s.edit(B.e(p).id,"place","우리 집"); SyncCore.run(B,api,true); SyncCore.run(A,api,true);
    ok(A.e(p).place.equals("우리 집"),"직접 적은 장소가 자동 장소를 이긴다");
    A.s.edit(A.e(p).id,"text","하나"); A.during=()->A.s.edit(A.e(p).id,"text","둘"); SyncCore.run(A,api,true); SyncCore.run(B,api,true);
    ok(B.e(p).text.equals("둘"),"보내는 중에 고친 글도 빠지지 않는다");
    B.s.hide(B.e(v).id); SyncCore.run(B,api,true); SyncCore.run(A,api,true);
    boolean dead=false; try{api.download(v,"video");}catch(CloudApi.Refused e){dead=e.status==404;}
    ok(dead&&A.s.query("uuid='"+v+"'","_id").isEmpty(),"빼면 다른 기기와 클라우드에서도 사라진다");
    String g=id(); A.shoot(g,"content://m/3",false,7000); A.gone.add(g); SyncCore.run(A,api,true); ok(A.s.uploads(true).isEmpty(),"올리기 전에 원본을 지워도 멈추지 않는다");
    boolean big=false; try{api.upload(p,"photo","image/jpeg",40<<20,new ByteArrayInputStream(new byte[40<<20]));}catch(CloudApi.Refused e){big=e.status==413;} ok(big,"너무 큰 파일은 이유와 함께 거절된다");
    List<String> many=new ArrayList<>(); for(int i=0;i<25;i++){String x=id();many.add(x);A.shoot(x,"content://many/"+i,false,8000+i);} SyncCore.run(A,api,true); SyncCore.run(B,api,true);
    for(String x:many) B.s.hide(B.e(x).id); SyncCore.run(B,api,true); SyncCore.run(A,api,true); int left=0; for(String x:many) left+=A.s.query("uuid='"+x+"'","_id").size(); ok(left==0,"25개를 한꺼번에 지워도 모두 반영된다");
    boolean r=false; try{SyncCore.run(A,new CloudApi(api.base,"wrongwrongwrongwrongwrong"),true);}catch(CloudApi.Refused e){r=e.status==401;} ok(r,"틀린 열쇠는 거부된다");
    ok(CloudApi.address("photo-diary.me.workers.dev/").equals("https://photo-diary.me.workers.dev")&&CloudApi.address("http://a.dev")==null,"https 주소만 받는다");
  }
}
