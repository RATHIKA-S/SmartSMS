package dev.smartsms.gateway

import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.TimeUnit

fun obj(vararg fields: Pair<String, Any?>) = JSONObject().apply {
    fields.forEach { (key, value) -> put(key, value ?: JSONObject.NULL) }
}

fun origin(value: String, debug: Boolean): String {
    val u = value.trim().toHttpUrl()
    require(u.username.isEmpty() && u.password.isEmpty() && u.encodedPath == "/" && u.query == null && u.fragment == null)
    require(u.isHttps || (debug && u.host == "127.0.0.1")) { "HTTPS required (USB debug permits 127.0.0.1)." }
    return u.toString().removeSuffix("/")
}

class ApiFailure(val status: Int, code: String) : IOException("HTTP $status · $code")
class Api(val base: String, private val token: String = "") {
    companion object {
        private val http = OkHttpClient.Builder().followRedirects(false).followSslRedirects(false)
            .retryOnConnectionFailure(false).callTimeout(12, TimeUnit.SECONDS).build()
    }
    fun call(path: String, body: JSONObject? = null): JSONObject {
        val builder = Request.Builder().url("$base/api/$path")
        if (token.isNotEmpty()) builder.header("Authorization", "Bearer $token")
        if (body != null) builder.post(body.toString().toRequestBody("application/json".toMediaType()))
        http.newCall(builder.build()).execute().use { response ->
            val text = response.body?.string().orEmpty()
            if (!response.isSuccessful) {
                val code = runCatching { JSONObject(text).getJSONObject("error").getString("code") }.getOrDefault("request_failed")
                throw ApiFailure(response.code, code)
            }
            return JSONObject(text)
        }
    }
    fun pair(code: String) = call("devices/pair", obj("code" to code))
}
