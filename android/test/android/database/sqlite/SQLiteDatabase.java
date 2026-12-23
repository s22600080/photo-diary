package android.database.sqlite; import java.sql.*; import java.util.*; import android.content.ContentValues; import android.database.Cursor;
/** 시험용: 안드로이드 SQLite를 PC의 SQLite로 흉내 낸다. */
public class SQLiteDatabase { public static final int CONFLICT_IGNORE=4; final Connection k; boolean ok;
 SQLiteDatabase(String f){try{k=DriverManager.getConnection("jdbc:sqlite:"+f);}catch(SQLException e){throw new RuntimeException(e);}}
 int run(String s,Object... a){try(PreparedStatement p=k.prepareStatement(s)){for(int i=0;i<a.length;i++)p.setObject(i+1,a[i]);return p.executeUpdate();}catch(SQLException e){throw new RuntimeException(s,e);}}
 public void execSQL(String s){run(s);} public void execSQL(String s,Object[] a){run(s,a);}
 public Cursor rawQuery(String s,String[] a){try(PreparedStatement p=k.prepareStatement(s)){if(a!=null)for(int i=0;i<a.length;i++)p.setString(i+1,a[i]);ResultSet r=p.executeQuery();int n=r.getMetaData().getColumnCount();List<Object[]> o=new ArrayList<>();while(r.next()){Object[] x=new Object[n];for(int i=0;i<n;i++)x[i]=r.getObject(i+1);o.add(x);}return new Cursor(o);}catch(SQLException e){throw new RuntimeException(s,e);}}
 long ins(String m,String t,ContentValues v){return run("INSERT "+m+" INTO "+t+"("+String.join(",",v.m.keySet())+") VALUES("+String.join(",",Collections.nCopies(v.m.size(),"?"))+")",v.m.values().toArray());}
 public long insertWithOnConflict(String t,String n,ContentValues v,int c){return ins("OR IGNORE",t,v);} public long insertOrThrow(String t,String n,ContentValues v){return ins("",t,v);}
 int upd(String m,String t,ContentValues v,String w){return run("UPDATE "+m+" "+t+" SET "+String.join("=?,",v.m.keySet())+"=? WHERE "+w,v.m.values().toArray());}
 public int update(String t,ContentValues v,String w,String[] a){return upd("",t,v,w);} public int updateWithOnConflict(String t,ContentValues v,String w,String[] a,int c){return upd("OR IGNORE",t,v,w);}
 public void beginTransaction(){try{k.setAutoCommit(false);ok=false;}catch(SQLException e){throw new RuntimeException(e);}} public void setTransactionSuccessful(){ok=true;} public void endTransaction(){try{if(ok)k.commit();else k.rollback();k.setAutoCommit(true);}catch(SQLException e){throw new RuntimeException(e);}} }
