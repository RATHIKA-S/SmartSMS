package dev.smartsms.gateway

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.util.UUID

@RunWith(AndroidJUnit4::class)
class JournalTest {
    @Test fun reopeningDatabasePreservesLeaseGuardAndUnuploadedEvent(){
        val ctx=InstrumentationRegistry.getInstrumentation().targetContext
        val name="test-"+UUID.randomUUID()+".db"
        try {
            val job=Journal(ctx,name).use { j ->
                j.begin("job-id").also {
                    j.queue("event","gateway/incoming-sms",obj("body" to "fixture"))
                    j.queue("event","gateway/incoming-sms",obj("body" to "fixture"))
                }
            }
            Journal(ctx,name).use { j ->
                assertEquals(job,j.pending())
                j.state(job.lease,"acknowledging")
                assertTrue(j.guard(job.lease,"test-peer"))
                assertEquals(1,j.events().size)
            }
            Journal(ctx,name).use { j ->
                assertNull(j.pending())
                assertFalse(j.guard(job.lease,"test-peer"))
                val event=j.events().single();j.finish(event,null)
                assertTrue(j.events().isEmpty())
            }
        } finally {ctx.deleteDatabase(name)}
    }
}
