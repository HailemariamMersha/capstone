package com.labpracticeapp.diagnostics

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import com.facebook.react.bridge.*
import com.google.gson.Gson
import net.measurementlab.ndt7.android.NDTTest
import net.measurementlab.ndt7.android.models.ClientResponse
import net.measurementlab.ndt7.android.models.Measurement
import net.measurementlab.ndt7.android.models.receiverCounters
import okhttp3.OkHttpClient
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** React Native adapter to the pinned, patched M-Lab Android library. No WebView. */
class Ndt7Module(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
    private val worker = Executors.newSingleThreadExecutor()
    private val watchdog = Executors.newSingleThreadScheduledExecutor()
    @Volatile private var active: NDTTest? = null
    @Volatile private var runId: String? = null
    override fun getName() = "CapstoneNdt7"
    @Volatile private var externalRunId: String? = null
    private fun activeIds() = listOfNotNull(runId, externalRunId).toSet()
    private val suite by lazy { JSONObject(context.assets.open("paper-suite.json").bufferedReader().use { it.readText() }).getJSONObject("suite") }
    private val ledger by lazy { MlabLedger(context.getSharedPreferences("skymeasure.ndt7.frequency", Context.MODE_PRIVATE)) }
    private fun limits(profile: String): MlabLedger.Limits {
        val m = suite.getJSONObject("mlab")
        require(profile in listOf("spread4", "hourly"))
                val p = m.getJSONObject("profiles").getJSONObject(profile)
        return MlabLedger.Limits(p.getInt("maxRunsPer24h"), p.getLong("minSpacingMs"), m.getInt("maxDirectionStartsPer24h"), m.getLong("orphanAfterMs"),
            p.optInt("initialSpacingRounds",p.getInt("everyRounds")),p.optLong("initialMinSpacingMs",p.getLong("minSpacingMs")))
    }
    @ReactMethod fun admission(profile: String, promise: Promise) {
        try { promise.resolve(ledger.check(limits(profile), profile, activeIds = activeIds()).toString()) }
        catch (_: Exception) { promise.resolve(JSONObject().put("allowed", false).put("reason", "STORAGE_OR_POLICY").toString()) }
    }
    @ReactMethod fun admissionForWindow(profile: String, tripId: String, roundIndex: Double, promise: Promise) {
        try {
            require(roundIndex.isFinite() && roundIndex == roundIndex.toInt().toDouble())
            promise.resolve(ledger.check(limits(profile),profile,activeIds=activeIds(),window=MlabLedger.Window(tripId,roundIndex.toInt())).toString())
        } catch (_: Exception) { promise.resolve(JSONObject().put("allowed",false).put("reason","STORAGE_OR_POLICY").toString()) }
    }
    @ReactMethod @Synchronized fun reserveExternal(id: String, promise: Promise) {
        try {
            if (runId != null || externalRunId != null) { promise.reject("BUSY", "A reference test is running"); return }
            val profile = suite.getJSONObject("mlab").getString("profile")
            val result = ledger.reserve(id, limits(profile), profile, activeIds = activeIds())
            if (result.getBoolean("allowed")) externalRunId = id
            promise.resolve(result.toString())
        } catch (_: Exception) { promise.reject("STORAGE", "Reference history unavailable") }
    }
    @ReactMethod fun observeExternal(id: String, download: Double, upload: Double, promise: Promise) {
        try {
            require(externalRunId == id && download.isFinite() && upload.isFinite() && download >= -1 && upload >= -1)
            ledger.observe(id, download.takeIf { it >= 0 }?.toLong(), upload.takeIf { it >= 0 }?.toLong())
            promise.resolve(null)
        } catch (_: Exception) { promise.reject("STORAGE", "Reference observation unavailable") }
    }
    @ReactMethod @Synchronized fun finishExternal(id: String, complete: Boolean, reason: String, promise: Promise) {
        try {
            require(externalRunId == id)
            ledger.finish(id, complete, reason.takeIf { it in listOf("complete", "network", "cancelled", "timeout", "invalid_response", "rate_limit", "no_server") } ?: "interrupted")
            externalRunId = null
            val profile = suite.getJSONObject("mlab").getString("profile")
            promise.resolve(ledger.check(limits(profile), profile, activeIds = activeIds()).toString())
        } catch (_: Exception) { promise.reject("STORAGE", "Reference history unavailable") }
    }
    @ReactMethod @Synchronized fun runWithPolicy(id: String, consent: String, networkHandle: String, profile: String, endAt: Double, groundTest: Boolean, promise: Promise) {
        execute(id, consent, networkHandle, true, profile, endAt.toLong(), promise, groundTest)
    }
    @ReactMethod @Synchronized fun runScheduled(id: String, consent: String, networkHandle: String, profile: String, endAt: Double, groundTest: Boolean, tripId: String, roundIndex: Double, promise: Promise) {
        if (!roundIndex.isFinite() || roundIndex != roundIndex.toInt().toDouble()) { promise.reject("POLICY","Invalid round");return }
        val window = try { MlabLedger.Window(tripId,roundIndex.toInt()) } catch (_: Exception) { promise.reject("POLICY","Invalid trip window");return }
        execute(id,consent,networkHandle,true,profile,endAt.toLong(),promise,groundTest,window)
    }
    @ReactMethod @Synchronized fun run(id: String, consent: String, networkHandle: String, uncapped: Boolean, promise: Promise) {
        execute(id, consent, networkHandle, uncapped, suite.getJSONObject("mlab").getString("profile"), System.currentTimeMillis() + 60000, promise)
    }
    private fun execute(id: String, consent: String, networkHandle: String, uncapped: Boolean, profile: String, endAt: Long, promise: Promise, groundTest: Boolean? = null, window: MlabLedger.Window? = null) {
        if (consent !in listOf("skymeasure-flight-pilot-2026-11-14", suite.getString("consentVersion"))) { promise.reject("CONSENT", "Review M-Lab publication consent first"); return }
        if (profile == "hourly" && consent != suite.getString("consentVersion")) { promise.reject("CONSENT", "Hourly publication consent required"); return }
        if (runId != null || externalRunId != null) { promise.reject("BUSY", "A reference test is running"); return }
        val manager = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val network = manager.boundNetworkForProcess
        if (network == null || network.networkHandle.toString() != networkHandle) {
            promise.reject("ROUTE", "Selected research route is unavailable"); return
        }
        val policy = try { limits(profile) } catch (_: Exception) { promise.reject("POLICY", "Invalid M-Lab profile"); return }
        val quota = try { ledger.reserve(id, policy, profile, activeIds = activeIds(), groundTest = groundTest, window = window) } catch (_: Exception) { promise.reject("STORAGE", "Cannot reserve M-Lab allowance"); return }
        if (!quota.getBoolean("allowed")) { promise.reject(quota.getString("reason"), "M-Lab opportunity unavailable"); return }
        val watchdogMs = suite.getJSONObject("mlab").getJSONObject("window").getLong("watchdogMs").coerceIn(1000,60000)
        val client = OkHttpClient.Builder()
            .socketFactory(network.socketFactory).dns(object : okhttp3.Dns { override fun lookup(hostname: String) = network.getAllByName(hostname).toList() })
            .followRedirects(false).followSslRedirects(false)
            .connectTimeout(8, TimeUnit.SECONDS).readTimeout(15, TimeUnit.SECONDS)
            .writeTimeout(10, TimeUnit.SECONDS).callTimeout(watchdogMs, TimeUnit.MILLISECONDS).build()
        val results = JSONArray()
        val callbacks = mutableMapOf<String, JSONArray>()
        val clients = java.util.concurrent.ConcurrentHashMap<String, ClientResponse>()
        val servers = java.util.concurrent.ConcurrentHashMap<String, Measurement>()
        val dropped = mutableMapOf<String, Int>()
        val directionStarts = java.util.concurrent.ConcurrentHashMap<String, Long>()
        var overall = "complete"
        val started = System.nanoTime()
        val gson = Gson()
        fun log(direction: String, value: Any, terminal: Boolean = false) = synchronized(callbacks) {
            val rows = callbacks.getOrPut(direction) { JSONArray() }
            if (rows.length() >= 100) {
                dropped[direction] = (dropped[direction] ?: 0) + 1
                if (!terminal) return@synchronized
                rows.remove(0)
            }
            rows.put(JSONObject().put("observedAt", SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }.format(Date())).put("elapsedMs", (System.nanoTime() - started) / 1e6).put("value", JSONObject(gson.toJson(value))))
        }
        var lastCheckpointNs = 0L
        fun checkpoint(force: Boolean = false) {
            val at = System.nanoTime()
            if (!force && at - lastCheckpointNs < 1000000000L) return
            lastCheckpointNs = at
            try { ledger.observe(id, clients["download"]?.appInfo?.numBytes?.toLong(), clients["upload"]?.appInfo?.numBytes?.toLong()) } catch (_: Exception) { }
        }
        val test = object : NDTTest(client) {
            override fun onTransport(testType: TestType, observation: net.measurementlab.ndt7.android.models.TransportObservation) { if (observation.event == "opened") directionStarts[testType.value] = System.currentTimeMillis(); log(testType.value, observation, true) }
            override fun onDownloadProgress(clientResponse: ClientResponse) { clients["download"] = clientResponse; checkpoint(); log("download", clientResponse) }
            override fun onUploadProgress(clientResponse: ClientResponse) { clients["upload"] = clientResponse; checkpoint(); log("upload", clientResponse) }
            override fun onMeasurementDownloadProgress(measurement: Measurement) { servers["download"] = measurement; log("download", measurement) }
            override fun onMeasurementUploadProgress(measurement: Measurement) { servers["upload"] = measurement; log("upload", measurement) }
            override fun onFinished(clientResponse: ClientResponse?, error: Throwable?, testType: TestType) {
                val reason = error?.message?.takeIf { it in listOf("cancelled", "network", "timeout", "data_threshold", "invalid_response", "rate_limit", "no_server") } ?: if (error == null) "complete" else "network"
                if (reason != "complete") overall = reason
                if (host.isEmpty() || testType == TestType.DOWNLOAD_AND_UPLOAD) return
                val direction = testType.value
                if (clientResponse != null) clients[direction] = clientResponse
                checkpoint(true)
                val observedClient = clientResponse ?: clients[direction]
                val server = receiverCounters(servers[direction], direction == "upload")
                // Socket cancellation can deliver a later failure callback.
                // Freeze this direction's transcript under the writer lock so
                // a late callback cannot mutate results during serialization.
                val transcript = synchronized(callbacks) {
                    Pair(JSONArray(callbacks[direction]?.toString() ?: "[]"), dropped[direction] ?: 0)
                }
                results.put(JSONObject().put("startedAtMs", directionStarts[direction] ?: JSONObject.NULL).put("endedAtMs", System.currentTimeMillis()).put("direction", direction).put("reason", reason).put("host", host)
                    .put("measurementUuid", servers[direction]?.connectionInfo?.uuid ?: JSONObject.NULL)
                    .put("clientBytes", observedClient?.appInfo?.numBytes ?: JSONObject.NULL)
                    .put("clientSeconds", observedClient?.appInfo?.elapsedTime?.div(1e6) ?: JSONObject.NULL)
                    .put("serverBytes", server?.bytes ?: JSONObject.NULL)
                    .put("serverSeconds", server?.seconds ?: JSONObject.NULL)
                    .put("serverCounterSource", server?.source ?: JSONObject.NULL)
                    .put("opened", opened).put("cleanClose", error == null && opened)
                    .put("callbacks", transcript.first).put("droppedCallbacks", transcript.second))
            }
        }
        runId = id
        active = test
        val deadline = watchdog.schedule({ test.stopTest("timeout") }, (endAt - System.currentTimeMillis()).coerceIn(1, watchdogMs), TimeUnit.MILLISECONDS)
        worker.submit {
            try {
                test.startTest(NDTTest.TestType.DOWNLOAD_AND_UPLOAD)
                test.stopReason?.let { overall = it }
            } catch (_: Exception) { overall = "network" }
            finally {
                test.stopTest()
                deadline.cancel(false)
                client.dispatcher.cancelAll()
                client.connectionPool.evictAll()
                client.dispatcher.executorService.shutdown()
                synchronized(this) { active = null; runId = null }
                var ledgerError = false
                try { ledger.finish(id, overall == "complete" && results.length() == 2, overall) } catch (_: Exception) { ledgerError = true }
                promise.resolve(JSONObject().put("profile", profile).put("frequencyLedger", try { ledger.check(policy, profile) } catch (_: Exception) { JSONObject.NULL }).put("ledgerUncertain", ledgerError).put("version", 1).put("runId", id).put("type", "finished").put("reason", overall).put("results", results).toString())
            }
        }
    }
    @ReactMethod fun cancel(id: String) { if (runId == id) active?.stopTest() }
    override fun invalidate() { active?.stopTest(); worker.shutdown(); watchdog.shutdownNow(); super.invalidate() }
}
