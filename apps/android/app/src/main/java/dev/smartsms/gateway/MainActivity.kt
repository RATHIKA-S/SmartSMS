package dev.smartsms.gateway

import android.Manifest
import android.os.Bundle
import android.widget.*
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import com.google.android.material.button.MaterialButton
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import kotlinx.coroutines.*
import org.json.JSONObject

class MainActivity:ComponentActivity(){
    private lateinit var content:LinearLayout
    private lateinit var scroll:ScrollView
    private lateinit var cfg:Settings
    private lateinit var journal:Journal
    private var page="Welcome"
    private var baseDraft=if(BuildConfig.DEBUG)"http://127.0.0.1:8787" else ""
    private var codeDraft=""
    private var peerDraft:String?=null
    private var subDraft:Int?=null
    private var incomingDraft:Boolean?=null
    private var baseEdit:EditText?=null
    private var codeEdit:EditText?=null
    private var peerEdit:EditText?=null
    private var pairing=false
    private val permissions=registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()){
        toast("Permission choices saved");remember();render()
    }
    private val scanner=registerForActivityResult(ScanContract()){r->
        r.contents?.let { raw->
            runCatching {
                val v=JSONObject(raw)
                require(v.getInt("v")==1)
                val dest=origin(v.getString("origin"),BuildConfig.DEBUG)
                val code=v.getString("code");require(code.matches(Regex("[a-f0-9]{24}")))
                baseDraft=dest;codeDraft=code;page="Pair";render()
            }.onFailure { toast("Unrecognized SmartSMS pairing QR") }
        }
    }
    override fun onCreate(savedInstanceState:Bundle?){
        super.onCreate(savedInstanceState)
        cfg=Settings(this);journal=Journal.get(this)
        page=savedInstanceState?.getString("page")?:if(cfg.paired)"Gateway" else "Welcome"
        baseDraft=savedInstanceState?.getString("base")?:baseDraft
        codeDraft=savedInstanceState?.getString("code").orEmpty()
        peerDraft=savedInstanceState?.getString("peers")
        if(savedInstanceState?.containsKey("sub")==true)subDraft=savedInstanceState.getInt("sub")
        if(savedInstanceState?.containsKey("receive")==true)incomingDraft=savedInstanceState.getBoolean("receive")
        scroll=ScrollView(this)
        content=LinearLayout(this).apply {orientation=LinearLayout.VERTICAL;setPadding(dp(20),dp(16),dp(20),dp(24))}
        scroll.addView(content);setContentView(scroll)
        ViewCompat.setOnApplyWindowInsetsListener(scroll){v,insets->
            val p=insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            v.setPadding(p.left,p.top,p.right,p.bottom);insets
        }
        render()
        lifecycleScope.launch {
            repeatOnLifecycle(Lifecycle.State.STARTED){
                while(isActive){
                    if(cfg.running){
                        runCatching { Engine.sync(applicationContext,true) }
                        if(page in listOf("Gateway","Connection","Queue","Sent","Received","Errors"))render()
                    }
                    delay(8000)
                }
            }
        }
    }
    private fun remember(){
        baseEdit?.let { baseDraft=it.text.toString() };codeEdit?.let { codeDraft=it.text.toString() }
        peerEdit?.let { peerDraft=it.text.toString() }
    }
    override fun onSaveInstanceState(outState:Bundle){
        remember();super.onSaveInstanceState(outState)
        outState.putString("page",page);outState.putString("base",baseDraft);outState.putString("code",codeDraft)
        outState.putString("peers",peerDraft);subDraft?.let {outState.putInt("sub",it)}
        incomingDraft?.let {outState.putBoolean("receive",it)}
    }
    private fun dp(n:Int)=(resources.displayMetrics.density*n).toInt()
    private fun toast(msg:String)=Toast.makeText(this,msg,Toast.LENGTH_LONG).show()
    private fun label(text:String,size:Int=16){
        content.addView(TextView(this).apply {this.text=text;textSize=size.toFloat();setPadding(0,dp(5),0,dp(6));setTextIsSelectable(true)})
    }
    private fun button(text:String,action:()->Unit){
        content.addView(MaterialButton(this).apply {this.text=text;isAllCaps=false;setOnClickListener {action()} })
    }
    private fun field(hint:String,value:String,multi:Boolean=false)=EditText(this).apply {
        this.hint=hint;setText(value);setSingleLine(!multi);content.addView(this)
    }
    private fun go(name:String){remember();page=name;render();scroll.scrollTo(0,0)}
    private fun render(){
        baseEdit=null;codeEdit=null;peerEdit=null;content.removeAllViews()
        if(cfg.paired && page in listOf("Welcome","Pair")) page="Gateway"
        label("SmartSMS",16);label(page,30)
        when(page){
            "Welcome"->{label("Connect this SIM to your private gateway.");button("Pair this device"){go("Pair")}}
            "Pair"->pairForm()
            "Settings"->settingsForm()
            "Connection"->{
                label(cfg.prefs.getString("connection","Awaiting first sync").orEmpty())
                label("Last successful sync · "+lastSync())
                label("Selected SIM · "+(sims().find{it.subscriptionId==cfg.subscription}?.displayName?:"Unavailable"))
                button("Check connection"){syncOnce()}
            }
            "Gateway"->home()
            else->{
                val rows=journal.history(page)
                if(rows.isEmpty())label("No records yet.") else rows.forEach { label(it) }
            }
        }
        if(cfg.paired && page!="Gateway")button("Back to gateway"){go("Gateway")}
    }
    private fun lastSync():String {
        val t=cfg.prefs.getLong("lastSync",0);return if(t==0L)"Never" else java.text.DateFormat.getDateTimeInstance().format(java.util.Date(t))
    }
    private fun syncOnce(){
        lifecycleScope.launch {
            runCatching { Engine.sync(applicationContext,cfg.running) }.onFailure { toast("Sync failed. See Connection or Errors.") }
            if(page!="Settings" && page!="Pair")render()
        }
    }
    private fun home(){
        label("Registered · "+if(cfg.running)"Running" else "Stopped")
        label(cfg.prefs.getString("connection","Awaiting first sync").orEmpty())
        label("SIM · "+(sims().find {it.subscriptionId==cfg.subscription}?.displayName?:"Select in Settings"))
        val pending=journal.count("SELECT count(*) FROM jobs WHERE state IN ('claiming','acknowledging','dispatching','unknown')")
        val sent=journal.count("SELECT count(*) FROM jobs WHERE state IN ('submitted','delivered')")
        val received=journal.count("SELECT count(*) FROM events WHERE path='gateway/incoming-sms'")
        label("Local pending or uncertain · $pending\nSubmitted or delivered · $sent\nReceived · $received\nLast sync · "+lastSync())
        button(if(cfg.running)"Stop gateway" else "Start gateway"){
            if(cfg.running){
                cfg.prefs.edit().putBoolean("running",false).commit();GatewayWork.stop(this);render()
            }else if(cfg.peers.isEmpty() || !granted(Manifest.permission.SEND_SMS) || sims().none { it.subscriptionId==cfg.subscription }){
                toast("Grant permissions, choose your SIM and save a consenting number.");go("Settings")
            }else{
                cfg.prefs.edit().putBoolean("running",true).commit();GatewayWork.schedule(this);syncOnce();render()
            }
        }
        listOf("Connection","Queue","Sent","Received","Settings","Errors").forEach {dest->button(dest){go(dest)}}
    }
    private fun pairForm(){
        baseEdit=field("Backend origin",baseDraft);codeEdit=field("Pairing code",codeDraft)
        button("Scan pairing QR"){remember();scanner.launch(ScanOptions().setDesiredBarcodeFormats(ScanOptions.QR_CODE).setPrompt("Scan SmartSMS pairing code").setBeepEnabled(false))}
        button("Review and pair"){
            if(pairing)return@button
            remember()
            val dest=runCatching { origin(baseDraft,BuildConfig.DEBUG) }.getOrElse {toast("Enter a valid HTTPS origin or the USB debug address.");return@button}
            val code=codeDraft.trim();if(!code.matches(Regex("[a-f0-9]{24}"))){toast("Enter the 24-character pairing code.");return@button}
            MaterialAlertDialogBuilder(this).setTitle("Pair with this server?").setMessage(dest)
                .setNegativeButton("Cancel",null).setPositiveButton("Pair"){_,_->pair(dest,code)}.show()
        }
    }
    private fun pair(dest:String,code:String){
        if(pairing)return
        pairing=true
        lifecycleScope.launch {
            try{
                withContext(Dispatchers.IO){
                    val result=Api(dest).pair(code)
                    cfg.save(Identity(dest,result.getString("id"),result.getString("token")))
                }
                codeDraft="";page="Gateway";render();syncOnce()
            }catch(e:Exception){toast("Pairing failed · "+(if(e is ApiFailure)e.message else e.javaClass.simpleName))}
            finally{pairing=false}
        }
    }
    private fun settingsForm(){
        label("Stop the gateway before changing SIM or recipient settings.")
        label("SMS permission · "+if(granted(Manifest.permission.SEND_SMS))"Granted" else "Required")
        button("Grant sending and SIM permissions"){
            permissions.launch(arrayOf(Manifest.permission.SEND_SMS,Manifest.permission.READ_PHONE_STATE))
        }
        val sims=sims()
        label("Gateway SIM")
        val selected=Spinner(this)
        selected.adapter=ArrayAdapter(this,android.R.layout.simple_spinner_dropdown_item,sims.map{"SIM ${it.simSlotIndex+1} · ${it.displayName}"})
        selected.setSelection(sims.indexOfFirst { it.subscriptionId==(subDraft?:cfg.subscription) }.coerceAtLeast(0))
        selected.onItemSelectedListener=object:AdapterView.OnItemSelectedListener{
            override fun onNothingSelected(parent:AdapterView<*>?){}
            override fun onItemSelected(parent:AdapterView<*>?,v:android.view.View?,pos:Int,id:Long){subDraft=sims.getOrNull(pos)?.subscriptionId}
        };content.addView(selected)
        label("Consenting phone numbers · E.164, one per line")
        peerEdit=field("+919…",peerDraft?:cfg.peers.joinToString("\n"),true)
        val receive=CheckBox(this).apply {text="Forward new SMS from these numbers";isChecked=incomingDraft?:cfg.incoming}
        receive.setOnCheckedChangeListener {_,checked->incomingDraft=checked};content.addView(receive)
        button("Grant incoming SMS permission"){remember();permissions.launch(arrayOf(Manifest.permission.RECEIVE_SMS))}
        button("Save settings"){
            if(cfg.running){toast("Stop gateway first.");return@button}
            val sub=sims.getOrNull(selected.selectedItemPosition)?.subscriptionId
            val peers=peerEdit!!.text.toString().lines().map{it.trim()}.filter{it.isNotEmpty()}.toSet()
            if(sub==null || peers.isEmpty() || peers.any{!it.matches(Regex("\\+[1-9][0-9]{1,14}"))}){toast("Choose an active SIM and enter full international numbers.");return@button}
            if(receive.isChecked && !granted(Manifest.permission.RECEIVE_SMS)){toast("Incoming SMS permission is required for forwarding.");return@button}
            cfg.prefs.edit().putInt("subscription",sub).putStringSet("peers",peers).putBoolean("incoming",receive.isChecked).commit()
            toast("Settings saved");go("Gateway")
        }
    }
}
