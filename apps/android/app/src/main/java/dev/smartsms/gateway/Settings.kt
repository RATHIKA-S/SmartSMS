package dev.smartsms.gateway

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONObject
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

data class Identity(val base: String, val id: String, val token: String)
class Settings(context: Context) {
    val prefs = context.getSharedPreferences("gateway", Context.MODE_PRIVATE)
    val paired get() = prefs.contains("credential")
    val running get() = prefs.getBoolean("running", false)
    val subscription get() = prefs.getInt("subscription", -1)
    val peers get() = prefs.getStringSet("peers", emptySet()).orEmpty()
    val incoming get() = prefs.getBoolean("incoming", false)
    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey("gateway-token", null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance("AES","AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder("gateway-token", KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
        }.generateKey()
    }
    fun save(id: Identity) {
        check(!paired)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE,key())
        val data = obj("id" to id.id,"base" to id.base,"token" to id.token).toString().toByteArray()
        fun encode(b: ByteArray) = Base64.encodeToString(b,Base64.NO_WRAP)
        check(prefs.edit().putString("credential",encode(cipher.doFinal(data))).putString("iv",encode(cipher.iv)).commit())
    }
    fun identity(): Identity {
        fun bytes(name: String) = Base64.decode(prefs.getString(name,null), Base64.NO_WRAP)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE,key(),GCMParameterSpec(128,bytes("iv")))
        val data = JSONObject(String(cipher.doFinal(bytes("credential")),Charsets.UTF_8))
        return Identity(data.getString("base"),data.getString("id"),data.getString("token"))
    }
}
