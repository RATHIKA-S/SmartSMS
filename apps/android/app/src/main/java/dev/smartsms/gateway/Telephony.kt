package dev.smartsms.gateway

import android.Manifest
import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Telephony
import android.telephony.SmsManager
import android.telephony.SmsMessage
import android.telephony.SubscriptionManager
import java.security.MessageDigest

fun Context.granted(p:String)=checkSelfPermission(p)==PackageManager.PERMISSION_GRANTED
fun Context.sims()=if(granted(Manifest.permission.READ_PHONE_STATE))
    runCatching { getSystemService(SubscriptionManager::class.java)?.activeSubscriptionInfoList.orEmpty() }.getOrDefault(emptyList())
    else emptyList()

class Radio(private val ctx:Context,val sub:Int) {
    private val manager=requireNotNull(ctx.getSystemService(SmsManager::class.java)).createForSubscriptionId(sub)
    fun split(body:String):ArrayList<String> = manager.divideMessage(body)
    private fun callback(job:Attempt,kind:String,index:Int):PendingIntent {
        val data=Uri.Builder().scheme("smartsms").authority("callback").appendPath(job.id)
            .appendPath(job.lease).appendPath(kind).appendPath(index.toString()).build()
        val intent=Intent(ctx,SmsResultReceiver::class.java).setAction("dev.smartsms.gateway.RESULT").setData(data)
        // The telephony framework fills in PDU/format extras for delivery reports.
        val flag=if(kind=="delivery")PendingIntent.FLAG_MUTABLE else PendingIntent.FLAG_IMMUTABLE
        return PendingIntent.getBroadcast(ctx,0,intent,flag or PendingIntent.FLAG_UPDATE_CURRENT)
    }
    fun send(job:Attempt,to:String,parts:ArrayList<String>){
        val sent=ArrayList(parts.indices.map { callback(job,"sent",it) })
        val delivered=ArrayList(parts.indices.map { callback(job,"delivery",it) })
        if(parts.size==1) manager.sendTextMessage(to,null,parts[0],sent[0],delivered[0])
        else manager.sendMultipartTextMessage(to,null,parts,sent,delivered)
    }
}

class SmsResultReceiver:BroadcastReceiver() {
    override fun onReceive(context:Context,intent:Intent){
        val p=intent.data?.pathSegments ?: return
        if(p.size!=4 || intent.action!="dev.smartsms.gateway.RESULT") return
        val (id,lease,kind,idx)=p
        val part=idx.toIntOrNull()?:return
        val outcome=when(kind){
            "sent" -> if(resultCode==Activity.RESULT_OK)"ok" else "failed"
            "delivery" -> {
                val pdu=intent.getByteArrayExtra("pdu") ?: return
                val format=intent.getStringExtra("format") ?: return
                val sms=runCatching { SmsMessage.createFromPdu(pdu,format) }.getOrNull() ?: return
                deliveryOutcome(format,sms.status) ?: return
            }
            else -> return
        }
        val journal=Journal.get(context)
        journal.queue("$lease:$kind:$part","gateway/jobs/$id/result",obj("lease" to lease,"kind" to kind,"part" to part,"outcome" to outcome))
        GatewayWork.flush(context)
    }
}

class IncomingReceiver:BroadcastReceiver() {
    override fun onReceive(context:Context,intent:Intent){
        if(intent.action!=Telephony.Sms.Intents.SMS_RECEIVED_ACTION)return
        val s=Settings(context)
        if(!s.paired || !s.running || !s.incoming || !context.granted(Manifest.permission.RECEIVE_SMS))return
        val active=context.sims()
        val sub=intent.getIntExtra(SubscriptionManager.EXTRA_SUBSCRIPTION_INDEX,
            intent.getIntExtra("subscription",-1))
        if(sub!=s.subscription && !(sub<0 && active.size==1 && active[0].subscriptionId==s.subscription))return
        val parts=Telephony.Sms.Intents.getMessagesFromIntent(intent).orEmpty()
        val sender=parts.firstOrNull()?.originatingAddress ?: return
        if(sender !in s.peers || parts.any { it.originatingAddress!=sender })return
        val body=parts.joinToString(""){it.messageBody.orEmpty()}
        if(body.isBlank() || body.length>4000)return
        val digest=MessageDigest.getInstance("SHA-256")
        digest.update(s.subscription.toString().toByteArray())
        parts.forEach { digest.update(it.pdu) }
        val key=digest.digest().joinToString(""){"%02x".format(it)}
        Journal.get(context).queue(key,"gateway/incoming-sms",obj("eventKey" to key,"sender" to sender,
            "body" to body,"receivedAt" to parts.first().timestampMillis/1000))
        GatewayWork.flush(context)
    }
}
