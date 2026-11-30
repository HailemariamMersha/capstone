package com.labpracticeapp.diagnostics
import android.content.SharedPreferences
import java.lang.reflect.Proxy
import org.json.JSONArray
import org.junit.Assert.*
import org.junit.Test

class MlabLedgerTest {
    private fun prefs(initial:Map<String,Any> = emptyMap()):SharedPreferences {
        val values=initial.toMutableMap()
        return Proxy.newProxyInstance(javaClass.classLoader,arrayOf(SharedPreferences::class.java)){_,method,args->
            val a=args?:emptyArray()
            when(method.name){
                "getString","getLong","getInt","getFloat","getBoolean","getStringSet" -> values[a[0]]?:a[1]
                "contains"->values.containsKey(a[0]);"getAll"->values.toMap()
                "edit"->{val staged=mutableMapOf<String,Any?>();var clear=false
                    Proxy.newProxyInstance(javaClass.classLoader,arrayOf(SharedPreferences.Editor::class.java)){proxy,m,b->
                        when(m.name){"clear"->{clear=true;proxy};"remove"->{staged[b!![0] as String]=null;proxy}
                            "commit","apply"->{if(clear)values.clear();for((k,v)in staged)if(v==null)values.remove(k)else values[k]=v; if(m.name=="commit")true else null}
                            else->{staged[b!![0] as String]=b[1];proxy}}
                    }}
                else->null
            }
        } as SharedPreferences
    }
    private val limits=MlabLedger.Limits(16,3300000,36)
    private val now=1000000000L
    @Test fun migrationIgnoresOldByteChargesAndPreservesUnknownUsage() {
        val p=prefs(mapOf("runs" to "[{\"id\":\"legacy:0\",\"at\":${now-4000000},\"charged\":2500000000,\"pending\":false}]"))
        val ledger=MlabLedger(p)
        val first=ledger.check(limits,"hourly",now)
        assertTrue(first.getBoolean("allowed"));val entry=first.getJSONArray("entries").getJSONObject(0)
        assertTrue(entry.getBoolean("migrated"));assertTrue(entry.isNull("observedDownloadBytes"));assertEquals(2500000000L,entry.getLong("legacyChargedBytes"))
        assertTrue(p.contains("ledgerBackupV2"));assertEquals(1,ledger.check(limits,"hourly",now).getInt("usedPairs"))
    }
    @Test fun pendingRecoveryKeepsCountAndSpacingUntilRollingExpiry() {
        val ledger=MlabLedger(prefs());assertTrue(ledger.reserve("a",limits,"hourly",now).getBoolean("allowed"))
        assertEquals("pending",ledger.check(limits,"hourly",now+180000,setOf("a")).getJSONArray("entries").getJSONObject(0).getString("status"))
        val orphan=ledger.check(limits,"hourly",now+180000)
        assertEquals("orphaned",orphan.getJSONArray("entries").getJSONObject(0).getString("status"))
        assertEquals("QUOTA_SPACING",orphan.getString("reason"));assertEquals(1,orphan.getInt("usedPairs"))
        assertTrue(ledger.check(limits,"hourly",now+3300000).getBoolean("allowed"))
        assertEquals(0,ledger.check(limits,"hourly",now+86400000).getInt("usedPairs"))
    }
    @Test fun observedBytesAreVisibilityOnlyAndCannotMoveBackwards() {
        val ledger=MlabLedger(prefs());ledger.reserve("a",limits,"hourly",now)
        ledger.observe("a",5000000000,3000000000,now+1000);ledger.observe("a",1,null,now+2000)
        ledger.finish("a",false,"timeout",now+3000)
        val snapshot=ledger.check(limits,"hourly",now+3300000)
        assertTrue(snapshot.getBoolean("allowed"));val entry=snapshot.getJSONArray("entries").getJSONObject(0)
        assertEquals(5000000000L,entry.getLong("observedDownloadBytes"));assertEquals("interrupted",entry.getString("status"))
    }
    @Test fun malformedHistoryFailsClosedInsteadOfGrantingFreshSlots(){
        val ledger=MlabLedger(prefs(mapOf("runs" to "broken")))
        assertThrows(Exception::class.java){ledger.check(limits,"hourly",now)}
    }
}
