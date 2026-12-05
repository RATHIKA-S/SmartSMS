package dev.smartsms.gateway

import android.Manifest
import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.BatteryManager
import androidx.work.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.io.IOException
import java.util.concurrent.TimeUnit

object Engine {
    private val lock=Mutex()
    fun ready(c:Context,s:Settings)=canSend(c.granted(Manifest.permission.SEND_SMS),c.sims().any { it.subscriptionId==s.subscription },s.running)
    suspend fun sync(context:Context,poll:Boolean) = withContext(Dispatchers.IO) {
        lock.withLock {
            val c=context.applicationContext
            val s=Settings(c)
            if(!s.paired)return@withLock
            val identity=s.identity()
            val api=Api(identity.base,identity.token)
            val j=Journal.get(c)
            try{
                // Any prior acknowledgement interrupted before the guard needs human reconciliation.
                j.writableDatabase.execSQL("UPDATE jobs SET state='unknown' WHERE state='acknowledging'")
                j.writableDatabase.execSQL("UPDATE jobs SET state='unknown' WHERE state='dispatching' AND at<?",arrayOf(System.currentTimeMillis()-900_000))
                flush(j,api)
                val cm=requireNotNull(c.getSystemService(ConnectivityManager::class.java))
                val network=cm.getNetworkCapabilities(cm.activeNetwork)
                val transport=when {
                    network==null -> "unknown"
                    network.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)->"wifi"
                    network.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)->"cellular"
                    else -> "other"
                }
                val battery=(c.getSystemService(BatteryManager::class.java)?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) ?: -1)
                api.call("devices/${identity.id}/heartbeat",obj("enabled" to (s.running && c.granted(Manifest.permission.SEND_SMS)),"simReady" to c.sims().any { it.subscriptionId==s.subscription },
                    "network" to transport,"battery" to battery.takeIf { it in 0..100 }))
                if(poll && ready(c,s)) process(c,s,j,api,identity.id)
                s.prefs.edit().putString("connection","Connected").putLong("lastSync",System.currentTimeMillis()).apply()
            }catch(e:Exception){
                val revoked=e is ApiFailure && e.status==401
                val detail=if(e is ApiFailure)e.message.orEmpty() else e.javaClass.simpleName
                val edit=s.prefs.edit().putString("connection",if(revoked)"Credential rejected" else "Sync failed · $detail")
                if(revoked)edit.putBoolean("running",false)
                edit.apply()
                j.log(detail)
                throw e
            }
        }
    }
    private fun flush(j:Journal,api:Api){
        for(event in j.events()){
            try {
                val response=api.call(event.path,event.body)
                j.finish(event,response.optString("state").takeIf { it.isNotEmpty() })
            }catch(e:ApiFailure){
                if(e.status !in listOf(400,403,404,409,413,415))throw e
                j.log("Upload rejected · ${e.status}");j.finish(event,null,true)
            }
        }
    }
    private fun process(c:Context,s:Settings,j:Journal,api:Api,device:String){
        val job=j.pending() ?: run {
            val list=api.call("gateway/jobs").getJSONArray("items")
            if(list.length()==0)return
            j.begin(list.getJSONObject(0).getString("id"))
        }
        val path="gateway/jobs/${job.id}"
        val claim=try {api.call("$path/claim",obj("lease" to job.lease))}
            catch(e:ApiFailure){if(e.status!=409)throw e;j.state(job.lease,"claim ended");return}
        val to=claim.getString("recipient")
        val sub=s.subscription
        fun allowed()=s.subscription==sub && ready(c,s) && to in s.peers
        fun decline(){
            j.queue(job.lease+":preflight","$path/result",obj("lease" to job.lease,"kind" to "preflight","retryable" to false))
            j.state(job.lease,"preflight declined")
            flush(j,api)
        }
        if(!allowed()){decline();return}
        val radio=Radio(c,sub)
        val parts=radio.split(claim.getString("body"))
        if(parts.size !in 1..32){decline();return}
        j.state(job.lease,"acknowledging")
        val ack=api.call("devices/$device/acknowledge",obj("messageId" to job.id,"lease" to job.lease,"parts" to parts.size))
        try {
            val invoked=Dispatch().once(ack.getBoolean("fresh"),{allowed() && j.guard(job.lease,to)}) { radio.send(job,to,parts) }
            if(!invoked)j.state(job.lease,"unknown")
        }catch(e:RuntimeException){
            j.state(job.lease,"unknown");j.log("Modem invocation uncertain · "+e.javaClass.simpleName)
        }
    }
}
class GatewayWork(context:Context,params:WorkerParameters):CoroutineWorker(context,params){
    override suspend fun doWork():Result = try{
        Engine.sync(applicationContext,inputData.getBoolean("poll",true));Result.success()
    }catch(e:ApiFailure){if(e.status==429 || e.status>=500)Result.retry() else Result.failure()}
    catch(e:IOException){Result.retry()}
    catch(e:RuntimeException){Result.failure()}
    companion object{
        private val net=Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
        fun schedule(c:Context){
            val work=PeriodicWorkRequestBuilder<GatewayWork>(15,TimeUnit.MINUTES).setConstraints(net).build()
            WorkManager.getInstance(c).enqueueUniquePeriodicWork("gateway",ExistingPeriodicWorkPolicy.KEEP,work)
        }
        fun stop(c:Context){WorkManager.getInstance(c).cancelUniqueWork("gateway");flush(c)}
        fun flush(c:Context){
            val w=OneTimeWorkRequestBuilder<GatewayWork>().setConstraints(net).setInputData(workDataOf("poll" to false)).build()
            WorkManager.getInstance(c).enqueueUniqueWork("gateway-flush",ExistingWorkPolicy.APPEND_OR_REPLACE,w)
        }
    }
}
