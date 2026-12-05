package dev.smartsms.gateway

import android.content.Context
import android.database.sqlite.SQLiteOpenHelper
import android.database.sqlite.SQLiteDatabase
import android.content.ContentValues
import java.util.UUID
import org.json.JSONObject

data class Attempt(val id:String,val lease:String)
data class Event(val key:String,val path:String,val body:JSONObject)
class Journal internal constructor(ctx:Context, databaseName:String="gateway.db"):SQLiteOpenHelper(ctx,databaseName,null,1) {
    companion object {
        @Volatile private var instance:Journal?=null
        fun get(c:Context):Journal = instance ?: synchronized(this) {
            instance ?: Journal(c.applicationContext).also { instance=it }
        }
    }
    override fun onCreate(d:SQLiteDatabase) {
        d.execSQL("CREATE TABLE jobs(lease TEXT PRIMARY KEY,id TEXT NOT NULL,state TEXT NOT NULL,peer TEXT,at INTEGER NOT NULL)")
        d.execSQL("CREATE UNIQUE INDEX pending_job ON jobs(id) WHERE state='claiming'")
        d.execSQL("CREATE TABLE events(k TEXT PRIMARY KEY,path TEXT NOT NULL,payload TEXT NOT NULL,state TEXT NOT NULL DEFAULT 'pending',at INTEGER NOT NULL)")
        d.execSQL("CREATE INDEX event_queue ON events(state,at)")
        d.execSQL("CREATE TABLE logs(id INTEGER PRIMARY KEY,at INTEGER NOT NULL,detail TEXT NOT NULL)")
    }
    override fun onUpgrade(db:SQLiteDatabase,old:Int,new:Int) { error("Unsupported journal upgrade") }
    fun begin(id:String):Attempt {
        val lease=UUID.randomUUID().toString()
        writableDatabase.execSQL("INSERT INTO jobs VALUES(?,?,'claiming',NULL,?)",arrayOf<Any>(lease,id,System.currentTimeMillis()))
        return Attempt(id,lease)
    }
    fun pending():Attempt?=readableDatabase.rawQuery("SELECT id,lease FROM jobs WHERE state='claiming' ORDER BY at LIMIT 1",null).use {
        if(it.moveToFirst()) Attempt(it.getString(0),it.getString(1)) else null
    }
    fun state(lease:String,state:String){writableDatabase.execSQL("UPDATE jobs SET state=? WHERE lease=?",arrayOf(state,lease))}
    fun guard(lease:String,peer:String):Boolean {
        val values=ContentValues().apply { put("state","dispatching");put("peer",peer) }
        return writableDatabase.update("jobs",values,"lease=? AND state='acknowledging'",arrayOf(lease))==1
    }
    fun queue(key:String,path:String,body:JSONObject) {
        writableDatabase.execSQL("INSERT OR IGNORE INTO events(k,path,payload,at) VALUES(?,?,?,?)",
            arrayOf<Any>(key,path,body.toString(),System.currentTimeMillis()))
    }
    fun events():List<Event> = readableDatabase.rawQuery("SELECT k,path,payload FROM events WHERE state='pending' ORDER BY at,k LIMIT 32",null).use { cursor ->
        buildList { while(cursor.moveToNext()) add(Event(cursor.getString(0),cursor.getString(1),JSONObject(cursor.getString(2)))) }
    }
    fun finish(event:Event,result:String?,rejected:Boolean=false){
        val db=writableDatabase
        db.beginTransaction()
        try {
            db.execSQL("UPDATE events SET state=? WHERE k=?",arrayOf(if(rejected)"rejected" else "synced",event.key))
            if(result!=null && event.body.has("lease")) state(event.body.getString("lease"),result)
            db.setTransactionSuccessful()
        } finally {db.endTransaction()}
    }
    fun log(message:String){
        writableDatabase.execSQL("INSERT INTO logs(at,detail) VALUES(?,?)",arrayOf<Any>(System.currentTimeMillis(),message.take(160)))
        writableDatabase.execSQL("DELETE FROM logs WHERE id < (SELECT max(id)-199 FROM logs)")
    }
    fun count(sql:String):Int = readableDatabase.rawQuery(sql,null).use { it.moveToFirst();it.getInt(0) }
    fun history(section:String):List<String>{
        val sql=when(section){
            "Errors" -> "SELECT at,detail FROM logs ORDER BY id DESC"
            "Received" -> "SELECT at,payload,state FROM events WHERE path='gateway/incoming-sms' ORDER BY at DESC"
            "Queue" -> "SELECT at,id || ' · ' || state FROM jobs WHERE state IN ('claiming','dispatching','unknown') ORDER BY at DESC"
            else -> "SELECT at,coalesce(peer,id) || ' · ' || state FROM jobs ORDER BY at DESC"
        }
        return readableDatabase.rawQuery("$sql LIMIT 80",null).use { c ->
            buildList { while(c.moveToNext()){
                val text=if(section=="Received"){
                    val body=JSONObject(c.getString(1))
                    body.getString("sender")+" · "+c.getString(2)+"\n"+body.getString("body")
                }else c.getString(1)
                add(java.text.DateFormat.getDateTimeInstance().format(java.util.Date(c.getLong(0)))+"\n"+text)
            }}
        }
    }
}
