package dev.smartsms.gateway

import java.util.UUID
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test

/** Invoked by the browser integration test. The only transmission target is an in-memory list. */
class WorkerIntegrationTest {
    @Test fun exchangeWithWorker() {
        val code = System.getenv("SMARTSMS_TEST_PAIR")
        assumeTrue("Run the Part 5 browser harness to create an isolated account", !code.isNullOrBlank())
        val base = origin("http://127.0.0.1:4173", true)
        val paired = Api(base).pair(requireNotNull(code))
        val device = paired.getString("id")
        val api = Api(base, paired.getString("token"))
        fun heartbeat(enabled: Boolean) = api.call("devices/$device/heartbeat",
            obj("enabled" to enabled, "simReady" to true, "network" to "wifi"))
        fun jobs() = api.call("gateway/jobs").getJSONArray("items")
        heartbeat(false)
        assertEquals(0, jobs().length())
        heartbeat(true)
        val available = jobs()
        assertEquals(1, available.length())
        val id = available.getJSONObject(0).getString("id")
        val path = "gateway/jobs/$id"
        val lease = UUID.randomUUID().toString()
        fun claim() = api.call("$path/claim", obj("lease" to lease))
        claim()
        val msg = claim()
        assertEquals(1, msg.getInt("attempt"))
        assertEquals("+12025550100", msg.getString("recipient"))
        assertEquals("SmartSMS integration " + "A".repeat(160), msg.getString("body"))
        fun acknowledge() = api.call("devices/$device/acknowledge",
            obj("lease" to lease, "parts" to 2, "messageId" to id)).getBoolean("fresh")
        val sent = mutableListOf<String>()
        fun dispatch() = Dispatch().once(acknowledge(), { sent.isEmpty() }) { sent.add(id) }
        assertTrue(dispatch())
        assertFalse(dispatch())
        assertEquals(listOf(id), sent)
        assertEquals(0, jobs().length())
        fun result(kind: String, part: Int) = api.call("$path/result",
            obj("lease" to lease, "kind" to kind, "part" to part, "outcome" to "ok")).getString("state")
        result("delivery", 1)
        result("sent", 1)
        assertEquals("submitted", result("sent", 0))
        assertEquals("delivered", result("delivery", 0))
        assertEquals("delivered", result("delivery", 0))
        val reply = obj("sender" to msg.getString("recipient"), "eventKey" to UUID.randomUUID().toString(),
            "body" to "Simulated two-way integration reply", "receivedAt" to System.currentTimeMillis()/1000)
        fun upload() = api.call("gateway/incoming-sms", reply).getString("id")
        assertEquals(upload(), upload())
    }
}
