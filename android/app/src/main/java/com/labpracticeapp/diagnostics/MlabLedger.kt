package com.labpracticeapp.diagnostics

import android.content.SharedPreferences
import org.json.JSONArray
import net.measurementlab.ndt7.android.models.QuotaPolicy
import net.measurementlab.ndt7.android.models.QuotaRun
import org.json.JSONObject

/** Installation-scoped, independent of anonymous-account resets and trip rotation. */
class MlabLedger(private val prefs: SharedPreferences) {
    data class Limits(val maxRuns: Int, val spacingMs: Long, val bytes: Long, val estimate: Long, val directions: Int)
    private fun rows(now: Long, budget: Long): List<JSONObject> {
        val stored = prefs.getString("runs", null)
        val source = if (stored != null) JSONArray(stored) else {
            // Legacy starts have unknown bytes. Do not silently grant fresh allowance.
            val old = JSONArray(prefs.getString("starts", "[]"))
            JSONArray().apply { for (i in 0 until old.length()) put(JSONObject().put("id", "legacy:$i").put("at", old.getLong(i)).put("charged", budget).put("pending", false)) }
        }
        return (0 until source.length()).map { source.getJSONObject(it) }.filter { it.getLong("at") > now - 86400000L }
    }
    @Synchronized fun check(l: Limits, now: Long = System.currentTimeMillis()): JSONObject {
        val runs = rows(now, l.bytes)
        val charged = runs.sumOf { it.getLong("charged") }
        val estimate = runs.filter { !it.optBoolean("pending") && !it.optBoolean("partial") }.takeLast(3)
            .maxOfOrNull { it.getLong("charged") }?.coerceAtLeast(1) ?: l.estimate
        val reason = QuotaPolicy.reason(runs.map { QuotaRun(it.getLong("at"),it.getLong("charged"),it.optBoolean("pending"),it.optBoolean("partial"),it.optInt("directionStarts",2)) }, now, l.maxRuns, l.spacingMs, l.bytes, l.estimate, l.directions)
        return JSONObject().put("allowed", reason == "eligible").put("reason", reason)
            .put("remainingBytes", (l.bytes - charged).coerceAtLeast(0)).put("estimateBytes", estimate)
    }
    @Synchronized fun reserve(id: String, l: Limits, now: Long = System.currentTimeMillis()): JSONObject {
        val check = check(l, now)
        if (!check.getBoolean("allowed")) return check
        val runs = rows(now, l.bytes)
        val entry = JSONObject().put("id", id).put("at", now).put("charged", check.getLong("remainingBytes"))
            .put("pending", true).put("directionStarts", 2)
        // A killed run retains its unknown reservation, preventing under-accounting.
        if (!prefs.edit().putString("runs", JSONArray(runs + entry).toString()).commit()) error("Cannot reserve M-Lab allowance")
        return check
    }
    @Synchronized fun settle(id: String, charged: Long, partial: Boolean, budget: Long) {
        val runs = rows(System.currentTimeMillis(), budget)
        runs.firstOrNull { it.optString("id") == id }?.apply {
            put("charged", charged.coerceAtLeast(0)); put("pending", false); put("partial", partial)
        }
        if (!prefs.edit().putString("runs", JSONArray(runs).toString()).commit()) error("Cannot settle M-Lab allowance")
    }
}
