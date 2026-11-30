package net.measurementlab.ndt7.android
import org.junit.Assert.*
import org.junit.Test
import net.measurementlab.ndt7.android.models.*
class FrequencyPolicyTest {
    @Test fun rollingHistorySurvivesClockRollbackAndExpiresWithoutCalendarReset() {
        val run=QuotaRun(100000000L)
        assertEquals("CLOCK_ROLLBACK",QuotaPolicy.reason(listOf(run),99999999,16,3300000,36))
        assertEquals("eligible",QuotaPolicy.reason(listOf(run),186400001,16,3300000,36))
    }
    @Test fun orphanedSlotsCountButHaveNoByteBasedRefusal() {
        val now=1000000000L
        val runs=(1..16).map {QuotaRun(now-it*4000000L,true)}
        assertEquals("QUOTA_COUNT",QuotaPolicy.reason(runs,now,16,3300000,36))
        assertEquals("eligible",QuotaPolicy.reason(listOf(QuotaRun(now-4000000,true)),now,16,3300000,36))
        assertEquals("QUOTA_SPACING",QuotaPolicy.reason(listOf(QuotaRun(now-3299999)),now,16,3300000,36))
        assertEquals("eligible",QuotaPolicy.reason(listOf(QuotaRun(now-3300000)),now,16,3300000,36))
        assertEquals("QUOTA_DIRECTIONS",QuotaPolicy.reason(listOf(QuotaRun(now-4000000,directions=36)),now,16,3300000,36))
    }
}
