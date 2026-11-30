package com.labpracticeapp.diagnostics

import android.net.ConnectivityManager
import android.content.Context
import android.util.Base64
import com.facebook.react.bridge.*
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

/** Library HTTP transport. Promise settles after body close/cancellation cleanup. */
class ResearchHttpModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
    private val active = ConcurrentHashMap<String, Call>()
    override fun getName() = "SkyMeasureResearchHttp"
    @ReactMethod fun request(id: String, url: String, method: String, headers: ReadableMap, bodyBase64: String?, promise: Promise) {
        try {
            val parsed = java.net.URI(url)
            require(parsed.scheme == "https" || (com.labpracticeapp.BuildConfig.DEBUG && parsed.scheme == "http"))
            require(parsed.userInfo == null && id.length in 1..128)
            val manager = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
            val route = manager.boundNetworkForProcess
            val builder = OkHttpClient.Builder().followRedirects(false).followSslRedirects(false)
                .retryOnConnectionFailure(false).cookieJar(CookieJar.NO_COOKIES)
                .callTimeout(15, TimeUnit.SECONDS).connectTimeout(10, TimeUnit.SECONDS)
            if (route != null) builder.socketFactory(route.socketFactory).dns(object : Dns { override fun lookup(hostname: String) = route.getAllByName(hostname).toList() })
            val client = builder.build()
            val bytes = bodyBase64?.let { require(it.length <= 12 * 1024 * 1024); Base64.decode(it, Base64.NO_WRAP) }
            require(bytes == null || bytes.size <= 8 * 1024 * 1024)
            val req = Request.Builder().url(url)
            val iterator = headers.keySetIterator()
            while (iterator.hasNextKey()) { val key = iterator.nextKey(); req.header(key, headers.getString(key) ?: "") }
            val body = bytes?.toRequestBody("application/json".toMediaType())
                ?: if (method in listOf("POST", "PUT", "PATCH")) ByteArray(0).toRequestBody(null) else null
            req.method(method, body)
            val call = client.newCall(req.build())
            require(active.putIfAbsent(id, call) == null)
            fun finish() { active.remove(id); client.connectionPool.evictAll(); client.dispatcher.executorService.shutdown() }
            call.enqueue(object : okhttp3.Callback {
                override fun onFailure(call: Call, e: IOException) {
                    finish(); promise.reject(if (call.isCanceled()) "CANCELLED" else "NETWORK", "Research request ended; saved records remain pending")
                }
                override fun onResponse(call: Call, response: Response) {
                    try {
                        val result = response.use { r ->
                            val source = r.body?.source()
                            source?.request(8L * 1024 * 1024 + 1)
                            val data = source?.buffer?.readByteArray() ?: ByteArray(0)
                            require(data.size <= 8 * 1024 * 1024)
                            Arguments.createMap().apply {
                                putInt("status", r.code); putString("text", data.toString(Charsets.UTF_8))
                                putMap("headers", Arguments.createMap().apply {
                                    for (name in r.headers.names()) if (!name.equals("set-cookie", true)) putString(name.lowercase(), r.header(name))
                                })
                            }
                        }
                        finish(); promise.resolve(result)
                    } catch (_: Exception) { finish(); promise.reject("RESPONSE", "Research response unavailable") }
                }
            })
        } catch (_: Exception) { promise.reject("CONFIG", "Research request configuration unavailable") }
    }
    @ReactMethod fun cancel(id: String) { active[id]?.cancel() }
    override fun invalidate() { active.values.forEach { it.cancel() }; super.invalidate() }
}
