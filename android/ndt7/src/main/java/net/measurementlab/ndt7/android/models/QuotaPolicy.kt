package net.measurementlab.ndt7.android.models

data class QuotaRun(val at: Long, val charged: Long, val pending: Boolean, val partial: Boolean = false, val directions: Int = 2)
object QuotaPolicy {
    fun reason(runs: List<QuotaRun>, now: Long, maxRuns: Int, spacing: Long, byteBudget: Long, estimate: Long, maxDirections: Int): String {
        val recent = runs.filter { it.at > now - 86400000L }
        val last = recent.filter { !it.pending && !it.partial }.takeLast(3)
        val predicted = last.maxOfOrNull { it.charged.coerceAtLeast(1) } ?: estimate
        return when {
            recent.size >= maxRuns -> "QUOTA_COUNT"
            recent.sumOf { it.directions } + 2 > maxDirections -> "QUOTA_DIRECTIONS"
            recent.any { now - it.at < spacing } -> "QUOTA_SPACING"
            recent.sumOf { it.charged } + predicted > byteBudget -> "QUOTA_BYTES"
            else -> "eligible"
        }
    }
}
