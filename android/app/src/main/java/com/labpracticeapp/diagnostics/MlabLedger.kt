package com.labpracticeapp.diagnostics

import android.content.SharedPreferences
import net.measurementlab.ndt7.android.models.QuotaPolicy
import net.measurementlab.ndt7.android.models.QuotaRun
import org.json.JSONArray
import org.json.JSONObject

/** Installation-scoped frequency history. Bytes are observations, never admission criteria. */
class MlabLedger(private val prefs: SharedPreferences) {
    data class Limits(val maxRuns: Int, val spacingMs: Long, val directions: Int, val orphanAfterMs: Long = 120000,
        val initialSpacingRounds: Int = 0, val initialMinSpacingMs: Long = spacingMs)
    data class Window(val tripId: String, val roundIndex: Int) {
        init { require(tripId.isNotBlank() && tripId.length <= 256 && roundIndex in 0..10000) }
    }
    private fun save(rows: List<JSONObject>) {
        check(prefs.edit().putString("frequencyV3", JSONArray(rows).toString()).commit()) { "Cannot save frequency history" }
    }
    private fun rows(now: Long, activeIds: Set<String>): List<JSONObject> {
        val stored = prefs.getString("frequencyV3", null)
        val old = prefs.getString("runs", null)
        val starts = prefs.getString("starts", "[]")!!
        if (stored == null && !prefs.contains("ledgerBackupV2")) {
            check(prefs.edit().putString("ledgerBackupV2", JSONObject().put("runs", old ?: JSONObject.NULL).put("starts", starts).toString()).commit())
        }
        val source = when { stored != null -> JSONArray(stored); old != null -> JSONArray(old); else ->
            JSONArray().apply { val a = JSONArray(starts); for (i in 0 until a.length()) put(JSONObject().put("id", "legacy:$i").put("at", a.getLong(i))) } }
        require(source.length() <= 4096)
        val result = (0 until source.length()).map { source.getJSONObject(it) }.map { entry ->
            require(entry.getLong("at") >= 0 && entry.getString("id").length <= 256)
            if (stored == null) {
                if (entry.has("charged")) entry.put("legacyChargedBytes", entry.getLong("charged"))
                entry.remove("charged")
                entry.put("migrated", true).put("status", if (entry.optBoolean("pending")) "pending" else "migrated")
                entry.put("observedDownloadBytes", JSONObject.NULL).put("observedUploadBytes", JSONObject.NULL)
            }
            entry.put("pending", entry.optBoolean("pending")).put("directionStarts", entry.optInt("directionStarts", 2))
            val isPending = entry.optBoolean("pending") || entry.optString("status") in listOf("pending", "running")
            if (isPending && entry.getString("id") !in activeIds && now - entry.getLong("at") >= orphanAfterMs) {
                entry.put("pending", false).put("status", "orphaned").put("reason", "worker_unavailable")
            }
            entry
        }.filter { it.getLong("at") > now - 86400000L || it.getString("id") in activeIds }.sortedBy { it.getLong("at") }
        if (stored == null || JSONArray(result).toString() != stored) save(result)
        return result
    }
    private var orphanAfterMs: Long = 120000
    private fun spacing(rows: List<JSONObject>, l: Limits, at: Long, window: Window?): Long {
        val previous = rows.lastOrNull { it.getLong("at") > at - 86400000L } ?: return l.spacingMs
        return if (window != null && l.initialSpacingRounds > 0 && window.roundIndex == l.initialSpacingRounds &&
            previous.optString("tripId") == window.tripId && previous.optInt("roundIndex", -1) == 0 &&
            at - previous.getLong("at") <= 3600000L) l.initialMinSpacingMs else l.spacingMs
    }
    private fun reason(rows: List<JSONObject>, l: Limits, at: Long, window: Window?) = QuotaPolicy.reason(
        rows.map { QuotaRun(it.getLong("at"), it.optBoolean("pending"), it.optInt("directionStarts", 2)) }, at, l.maxRuns, spacing(rows,l,at,window), l.directions)
    @Synchronized fun check(l: Limits, profile: String, now: Long = System.currentTimeMillis(), activeIds: Set<String> = emptySet(), window: Window? = null): JSONObject {
        orphanAfterMs = l.orphanAfterMs
        val rows = rows(now, activeIds)
        val why = reason(rows, l, now, window)
        val candidates = (listOf(now) + rows.map { it.getLong("at") + 86400000L } + rows.flatMap { listOf(it.getLong("at") + l.spacingMs,it.getLong("at") + l.initialMinSpacingMs) }).distinct().sorted()
        val next = candidates.firstOrNull { it >= now && reason(rows, l, it, window) == "eligible" }
        val entries = rows.map { JSONObject(it.toString()).put("ageMs", (now - it.getLong("at")).coerceAtLeast(0)).put("expiresAt", it.getLong("at") + 86400000L) }
        return JSONObject().put("ledgerVersion", 3).put("capturedAt", now).put("profile", profile)
            .put("allowed", why == "eligible").put("reason", why).put("usedPairs", rows.size)
            .put("maxPairs", l.maxRuns).put("minSpacingMs", spacing(rows,l,now,window)).put("maxDirectionStarts", l.directions)
            .put("nextEligibleAt", next ?: JSONObject.NULL).put("entries", JSONArray(entries))
            .put("byteAccounting", "observed_application_payload_only")
    }
    @Synchronized fun reserve(id: String, l: Limits, profile: String, now: Long = System.currentTimeMillis(), activeIds: Set<String> = emptySet(), groundTest: Boolean? = null, window: Window? = null): JSONObject {
        val decision = check(l, profile, now, activeIds, window)
        if (!decision.getBoolean("allowed")) return decision
        val rows = rows(now, activeIds)
        if (rows.any { it.getString("id") == id }) return decision.put("allowed", false).put("reason", "DUPLICATE_RUN")
        val entry = JSONObject().put("id", id).put("at", now).put("pending", true).put("status", "pending")
            .put("profile", profile).put("groundTest", groundTest ?: JSONObject.NULL).put("directionStarts", 2).put("migrated", false)
            .put("observedDownloadBytes", JSONObject.NULL).put("observedUploadBytes", JSONObject.NULL)
        if (window != null) entry.put("tripId",window.tripId).put("roundIndex",window.roundIndex)
        save(rows + entry)
        return decision
    }
    @Synchronized fun observe(id: String, download: Long?, upload: Long?, now: Long = System.currentTimeMillis()) {
        val rows = rows(now, setOf(id))
        val entry = rows.firstOrNull { it.getString("id") == id } ?: return
        for ((key, value) in listOf("observedDownloadBytes" to download, "observedUploadBytes" to upload)) {
            if (value != null) { require(value >= 0); entry.put(key, maxOf(value, entry.optLong(key, 0))) }
        }
        entry.put("observedAt", now).put("status", "running")
        save(rows)
    }
    @Synchronized fun finish(id: String, complete: Boolean, why: String, now: Long = System.currentTimeMillis()) {
        val rows = rows(now, setOf(id))
        rows.firstOrNull { it.getString("id") == id }?.put("pending", false)?.put("status", if (complete) "completed" else "interrupted")
            ?.put("finishedAt", now)?.put("reason", why)
        save(rows)
    }
}
