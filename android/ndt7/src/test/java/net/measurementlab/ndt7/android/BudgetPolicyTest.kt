package net.measurementlab.ndt7.android

import org.junit.Assert.*
import org.junit.Test
import net.measurementlab.ndt7.android.models.*

class BudgetPolicyTest {
    @Test fun oneAllowanceCoversBothDirectionsAndReceiveOvershootIsRetained() {
        val budget = TransferBudget(100)
        assertTrue(budget.receive(60))
        assertTrue(budget.reserveSend(30))
        assertFalse(budget.reserveSend(11))
        assertEquals(90L, budget.charged)
        assertFalse(budget.receive(20))
        assertEquals(110L, budget.charged)
    }
    @Test fun rollingHistorySurvivesClockRollbackAndExpiresWithoutCalendarReset() {
        val run = QuotaRun(100000000L,100,false)
        assertEquals("QUOTA_SPACING", QuotaPolicy.reason(listOf(run),99999999,4,1000,10000,300,36))
        assertEquals("eligible", QuotaPolicy.reason(listOf(run),186400001,4,1000,10000,300,36))
    }
    @Test fun countAndUncertainByteReservationsPreventNewTraffic() {
        val now=1000000000L
        val runs=(1..4).map { QuotaRun(now-it*100000L,100,false) }
        assertEquals("QUOTA_COUNT",QuotaPolicy.reason(runs,now,4,1000,10000,300,36))
        assertEquals("QUOTA_BYTES",QuotaPolicy.reason(listOf(QuotaRun(now-100000,10000,true)),now,4,1000,10000,300,36))
        assertEquals("QUOTA_DIRECTIONS",QuotaPolicy.reason(listOf(QuotaRun(now-100000,1,false,directions=36)),now,16,1000,10000,300,36))
    }
}
