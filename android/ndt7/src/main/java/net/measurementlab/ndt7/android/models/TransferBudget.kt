package net.measurementlab.ndt7.android.models

/** Shared across download/upload. Queued uploads are conservatively charged. */
class TransferBudget(val limit: Long) {
    init { require(limit > 0) }
    @Volatile var charged: Long = 0
        private set
    @Synchronized fun receive(bytes: Long): Boolean {
        require(bytes >= 0)
        charged += bytes
        return charged < limit
    }
    @Synchronized fun reserveSend(bytes: Long): Boolean {
        require(bytes >= 0)
        if (charged + bytes > limit) return false
        charged += bytes
        return true
    }
    val exhausted: Boolean get() = charged >= limit
}
