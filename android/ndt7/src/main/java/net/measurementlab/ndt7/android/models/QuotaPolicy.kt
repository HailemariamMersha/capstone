package net.measurementlab.ndt7.android.models

data class QuotaRun(val at: Long, val pending: Boolean = false, val directions: Int = 2)
object QuotaPolicy {
    fun reason(runs: List<QuotaRun>, now: Long, maxRuns: Int, spacing: Long, maxDirections: Int): String {
        val recent = runs.filter { it.at > now - 86400000L }
        return when {
            recent.any { it.at > now } -> "CLOCK_ROLLBACK"
            recent.size >= maxRuns -> "QUOTA_COUNT"
            recent.sumOf { it.directions } + 2 > maxDirections -> "QUOTA_DIRECTIONS"
            recent.any { now - it.at < spacing } -> "QUOTA_SPACING"
            else -> "eligible"
        }
    }
}
