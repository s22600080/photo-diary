package com.mydiary.photolog;
import android.content.*; import java.io.*; import java.net.*; import java.util.*; import org.json.*;
/** 가짜 드라이브(test/fake-drive.mjs)에 폰 여러 대가 붙은 상황을 시험한다. */
public class SyncTest {
  static class Phone implements SyncCore.Local {
    final Store s; String mark="", dev=id(), warning; Set<String> gone=new HashSet<>(); int sentFiles; Runnable during; boolean stop, largePhoto; int stopAfter=-1;
    Phone(String f) throws Exception { java.lang.reflect.Constructor<Store> k=Store.class.getDeclaredConstructor(Context.class); k.setAccessible(true); s=k.newInstance(new Context(f)); }
    public String device(){return dev;} public String mark(){return mark;} public void mark(String t){mark=t;}
    public boolean seen(String f,String m){return s.seen(f,m);} public void saw(String f,String m){s.saw(f,m);} public void warn(String m){if(warning==null)warning=m;} public String warning(){return warning;} public void apply(JSONArray a) throws Exception {s.apply(a);}
    public void file(String f,String i,int k){s.file(f,i,k);} public List<String> doomed(){return s.doomed();} public void trashed(String f){s.trashed(f);}
    public List<String> pages(){return s.pages();} public SyncCore.Page page(String y) throws Exception {SyncCore.Page p=s.page(y); if(during!=null){Runnable r=during;during=null;r.run();} return p;}
    public void sent(SyncCore.Page p){s.sent(p);} public String log(String y){return s.log(y);} public void log(String y,String f){s.log(y,f);}
    public List<SyncCore.Upload> uploads(boolean v){return s.uploads(v);} public void uploaded(String i,int k){s.uploaded(i,k);} public boolean stopped(){return stop||stopAfter>=0&&sentFiles>=stopAfter;}
    public SyncCore.Body open(SyncCore.Upload u) throws Exception {
      if(gone.contains(u.id)) throw new SyncCore.Gone();
      SyncCore.Body b=new SyncCore.Body();
      byte[] x=u.kind==SyncCore.PHOTO&&largePhoto?new byte[(int)SyncCore.MAX_BUFFERED_MEDIA+1]:(u.id+u.kind).getBytes();
      b.in=new ByteArrayInputStream(x); b.length=x.length; b.type=u.kind==4?"video/mp4":"image/jpeg"; sentFiles++; return b;
    }
    void shoot(String id,String uri,boolean video,long t){ ContentValues v=new ContentValues(); v.put("uuid",id);v.put("uri",uri);v.put("video",video?1:0);v.put("taken",t); s.insert(v); }
    Entry e(String id){return s.byUuid(id);} int live(String id){return s.query("uuid='"+id+"'","_id").size();}
  }
  static class TrackingDrive extends Drive {
    int streams;
    TrackingDrive(){super("http://127.0.0.1:8790", stale -> "good");}
    @Override String stream(String name,String type,JSONObject props,InputStream in,long length) throws Exception {
      streams++;
      return super.stream(name,type,props,in,length);
    }
  }
  static String id(){return UUID.randomUUID().toString().replace("-","");}
  static int n; static void ok(boolean b,String m){ if(!b) throw new AssertionError(m); System.out.println("ok "+(++n)+" "+m); }
  static String js(String code) throws Exception { HttpURLConnection c=(HttpURLConnection)new URL("http://127.0.0.1:8791").openConnection(); c.setDoOutput(true); c.getOutputStream().write(code.getBytes("UTF-8")); return new String(c.getInputStream().readAllBytes(),"UTF-8"); }
  static int count(String test) throws Exception { return Integer.parseInt(js("[...d.files.values()].filter(f=>!f.trashed&&("+test+")).length")); }
  static Drive drive(String... tokens){ Iterator<String> t=Arrays.asList(tokens).iterator(); return new Drive("http://127.0.0.1:8790",stale->{ if(!t.hasNext()) throw new Drive.Refused(401,"ask"); return t.next(); }); }
  static int refused(Phone p,Drive d) throws Exception { try{SyncCore.run(p,d,true);return 0;}catch(Drive.Refused e){return e.status;} }
  static final long T=1766000000000L; // 2025년 12월
  public static void main(String[] a) throws Exception {
    Class.forName("org.sqlite.JDBC"); File d=new File(a[0]); Drive g=drive("good");
    try(java.sql.Connection k=java.sql.DriverManager.getConnection("jdbc:sqlite:"+d+"/a.db");java.sql.Statement q=k.createStatement()){q.execute(Store.V1[0]);q.execute("INSERT INTO entry(uri,video,taken,place,text) VALUES('content://old/1',0,1000,'성수동','예전 글'),('content://old/2',0,900,'','')");}
    Phone A=new Phone(d+"/a.db"); ok(A.s.withoutKey().size()==2&&A.s.query(null,"taken DESC").get(0).text.equals("예전 글"),"예전 버전의 일기가 그대로 남는다");
    String o1=id(),o2=id(); List<Entry> l=A.s.withoutKey(); A.s.setKey(l.get(0).id,o1); A.s.setKey(l.get(1).id,o2);
    ok(g.email().equals("me@example.com"),"어느 계정인지 안다");
    String p=id(),v=id(); A.shoot(p,"content://m/1",false,T); A.shoot(v,"content://m/2",true,T+1000);
    SyncCore.run(A,g,false); ok(A.e(p).up==3&&A.e(v).up==3&&A.s.uploads(false).isEmpty()&&A.s.uploads(true).size()==1,"사진은 올라가고 영상은 와이파이를 기다린다");
    SyncCore.run(A,g,true); ok(A.e(v).up==7&&A.s.pages().isEmpty(),"와이파이에서 영상까지 올라간다");
    ok(count("f.mimeType.includes('folder')")==1&&count("!f.mimeType.includes('folder')&&f.parents?.length!==1")==0,"모두 폴더 하나에 들어간다");
    ok(count("f.appProperties.diary==='log'")==2,"글은 해마다 파일 하나");
    int f=A.sentFiles; js("d.log.length=0"); SyncCore.run(A,g,true); ok(A.sentFiles==f&&js("d.log.filter(x=>!x.startsWith('GET')).length").equals("0"),"바뀐 것이 없으면 아무것도 쓰지 않는다");
    Phone B=new Phone(d+"/b.db"); SyncCore.run(B,g,true);
    ok(B.e(o1).text.equals("예전 글")&&B.e(p).uri.equals("cloud:"+p)&&B.e(p).up==3&&B.e(v).up==7,"새 폰에서 일기가 복구된다");
    ok(new String(g.read(B.s.find(p,2))).equals(p+"2")&&new String(g.read(B.s.find(v,4))).equals(v+"4"),"새 폰에서 사진과 영상을 받는다");
    B.shoot(p,"content://new/9",false,T); ok(B.e(p).uri.equals("content://new/9")&&B.live(p)==1,"같은 사진을 다시 담아도 중복되지 않는다");
    A.s.edit(A.e(p).id,"text","폰에서 쓴 글"); B.s.edit(B.e(p).id,"mood","😊 좋음"); SyncCore.run(B,g,true); SyncCore.run(A,g,true); SyncCore.run(B,g,true);
    ok(A.e(p).mood.equals("😊 좋음")&&B.e(p).text.equals("폰에서 쓴 글"),"서로 다른 칸을 고치면 둘 다 남는다");
    A.s.foundPlace(A.e(p).id,"자동 장소"); SyncCore.run(A,g,true); B.s.edit(B.e(p).id,"place","우리 집"); SyncCore.run(B,g,true); SyncCore.run(A,g,true); ok(A.e(p).place.equals("우리 집"),"직접 적은 장소가 자동 장소를 이긴다");
    A.s.edit(A.e(p).id,"text","하나"); A.during=()->A.s.edit(A.e(p).id,"text","둘"); SyncCore.run(A,g,true); SyncCore.run(B,g,true); ok(B.e(p).text.equals("둘"),"보내는 중에 고친 글도 빠지지 않는다");
    // 시계가 하루 앞선 폰
    A.s.getWritableDatabase().execSQL("UPDATE entry SET text='미래', text_at="+(System.currentTimeMillis()+86400000L)+", dirty=1 WHERE uuid='"+p+"'"); SyncCore.run(A,g,true); SyncCore.run(B,g,true); B.s.edit(B.e(p).id,"text","고침"); SyncCore.run(B,g,true); SyncCore.run(A,g,true); ok(A.e(p).text.equals("고침"),"시계가 앞선 폰이 쓴 글도 다시 고칠 수 있다");
    // 같은 때에 다르게 고침
    for(Phone x:new Phone[]{A,B}) x.s.getWritableDatabase().execSQL("UPDATE entry SET text='"+(x==A?"가":"나")+"', text_at=9999999999999, dirty=1 WHERE uuid='"+p+"'"); SyncCore.run(A,g,true); SyncCore.run(B,g,true); SyncCore.run(A,g,true); ok(A.e(p).text.equals("나")&&B.e(p).text.equals("나"),"같은 순간에 고쳐도 두 폰이 같아진다");
    A.s.edit(A.e(v).id,"text","비밀 이야기"); SyncCore.run(A,g,true); SyncCore.run(B,g,true); B.s.edit(B.e(v).id,"mood","x"); SyncCore.run(B,g,true); ok(count("f.data.includes('비밀 이야기')")==2,"(준비)");
    B.s.hide(B.e(v).id); SyncCore.run(B,g,true); SyncCore.run(A,g,true); SyncCore.run(B,g,true);
    ok(A.live(v)==0&&count("f.appProperties.entry==='"+v+"'")==0,"빼면 다른 기기와 드라이브에서도 사라진다"); ok(count("f.data.includes('비밀 이야기')")==0,"지운 글은 모든 글 파일에서 없어진다");
    Phone C=new Phone(d+"/c.db"); SyncCore.run(C,g,true); ok(C.live(v)==0&&C.live(p)==1,"지운 기록은 새 폰에 되살아나지 않는다");
    String x=id(); A.shoot(x,"content://m/3",false,T+7000); A.gone.add(x); SyncCore.run(A,g,true); ok(A.s.uploads(true).isEmpty(),"올리기 전에 원본을 지워도 멈추지 않는다");
    List<String> many=new ArrayList<>(); for(int i=0;i<25;i++){String y=id();many.add(y);A.shoot(y,"content://many/"+i,false,T+8000+i);} js("d.page=7"); SyncCore.run(A,g,true); SyncCore.run(B,g,true); Phone D=new Phone(d+"/d.db"); SyncCore.run(D,g,true); int all=0; for(String y:many) all+=D.e(y).up==3?1:0; ok(all==25,"목록이 여러 쪽이어도 빠짐없이 받는다");
    for(String y:many) B.s.hide(B.e(y).id); SyncCore.run(B,g,true); SyncCore.run(A,g,true); int left=0; for(String y:many) left+=A.live(y); ok(left==0&&count("['photo','thumb'].includes(f.appProperties.diary)")==6,"25개를 한꺼번에 지워도 모두 반영된다"); js("d.page=1000");
    // 끊김
    String w=id(); A.shoot(w,"content://m/4",false,T+9000); A.stopAfter=A.sentFiles+1; boolean cut=false; try{SyncCore.run(A,g,true);}catch(IOException e){cut=true;} A.stopAfter=-1; int s0=A.sentFiles; SyncCore.run(A,g,true); ok(cut&&A.sentFiles==s0+1&&count("f.appProperties.entry==='"+w+"'")==2,"중간에 끊기면 남은 것만 이어서 올린다");
    js("d.fail.push({when:/PATCH .upload/,as:[500,'backendError']})"); A.s.edit(A.e(w).id,"text","끊긴 글"); ok(refused(A,g)==500&&!A.s.pages().isEmpty(),"보내기에 실패하면 안 보낸 것으로 남는다"); SyncCore.run(A,g,true); SyncCore.run(B,g,true); ok(B.e(w).text.equals("끊긴 글"),"다시 하면 보내진다");
    // 로그인
    js("d.good.delete('good'),d.good.add('new'),1"); Drive h=drive("good","new"); A.s.edit(A.e(w).id,"text","새 토큰"); SyncCore.run(A,h,true); ok(A.s.pages().isEmpty(),"로그인이 만료되면 새로 받아 이어 간다"); ok(refused(A,drive("bad","bad"))==401,"허락을 거두면 401로 알린다"); js("d.good.add('good'),1");
    // 가득 참
    String q=id(); A.shoot(q,"content://m/5",true,T+9500); js("d.quota=[...d.files.values()].reduce((n,f)=>n+f.data.length,0)+20"); boolean full=false; try{SyncCore.run(A,g,true);}catch(Drive.Refused e){full=e.full()&&!e.later();} js("d.quota=Infinity"); SyncCore.run(A,g,true); ok(full&&A.e(q).up==7,"드라이브가 가득 차면 알리고, 비우면 이어서 올린다");
    // 사용자가 드라이브에서 직접 만진 경우
    js("[...d.files.values()].filter(f=>f.appProperties.device==='"+A.dev+"').forEach(f=>d.files.delete(f.id))"); A.s.edit(A.e(w).id,"text","파일을 지워도"); SyncCore.run(A,g,true); Phone E=new Phone(d+"/e.db"); SyncCore.run(E,g,true); ok(E.e(w).text.equals("파일을 지워도"),"글 파일을 지워도 다시 만들어진다");
    js("d.files.set('corrupt-log', {id:'corrupt-log', name:'broken.json', mimeType:'application/json', parents:[], appProperties:{diary:'log',device:'remote-test',year:'2026'}, trashed:false,data:Buffer.from('not-json'),modifiedTime:new Date(d.last=d.last+1).toISOString()})"); A.warning=null; JSONArray bad=SyncCore.parseLog(A,"not-json".getBytes("UTF-8")); ok(bad.length()==0&&A.warning!=null&&A.warning.contains("읽지 못해"),"손상된 원격 기록을 건너뛰었다고 알린다"); ok(count("f.id==='corrupt-log'&&!f.trashed")==1,"손상된 원본은 드라이브에 남겨 둔다"); js("d.files.delete('corrupt-log')");
    js("[...d.files.values()].filter(f=>f.appProperties.device==='"+B.dev+"').forEach(f=>{f.data=Buffer.from('{\"entries\":[7,{\"id\":\"x\"},{\"id\":\""+w+"\",\"text\":5,\"text_at\":\"z\"}]}');f.modifiedTime=new Date(d.last=d.last+1).toISOString()})"); SyncCore.run(A,g,true); ok(A.e(w).text.equals("파일을 지워도"),"잘못된 기록 항목이 있어도 동기화가 멈추지 않는다");
    // 다른 계정
    A.s.forgetCloud(); A.mark=""; A.dev=id(); js("d.files.clear()"); SyncCore.run(A,g,true); ok(A.e(p).up==3&&count("f.appProperties.diary==='photo'")==A.s.query("uri NOT LIKE 'cloud:%' AND uuid<>'"+x+"'","_id").size(),"다른 계정으로 바꾸면 처음부터 다시 올린다");
    // 큰 사진은 byte[]로 한 번에 읽지 않고 resumable stream으로 보낸다.
    Phone F=new Phone(d+"/f.db"); F.largePhoto=true; F.shoot(id(),"content://large/photo",false,T+12000); TrackingDrive tracked=new TrackingDrive(); SyncCore.run(F,tracked,true);
    ok(tracked.streams==1,"큰 사진도 메모리에 통째로 올리지 않고 스트리밍한다");
    System.out.println("모두 통과");
  }
}
