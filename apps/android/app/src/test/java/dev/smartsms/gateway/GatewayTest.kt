package dev.smartsms.gateway

import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.Assert.*
import org.junit.Test
import java.io.IOException
import java.util.concurrent.atomic.AtomicBoolean

class GatewayTest {
    @Test fun pairsWithSingleUseCodeAndUsesDeviceBearer() {
        MockWebServer().use { server ->
            server.enqueue(MockResponse().setBody("""{"id":"phone","token":"sample-token"}"""))
            server.enqueue(MockResponse().setBody("""{"items":[]}"""))
            server.start()
            val base=server.url("/").toString().trimEnd('/')
            val id=Api(base).pair("sample-code")
            val req=server.takeRequest()
            assertEquals("/api/devices/pair",req.path)
            assertTrue(req.body.readUtf8().contains("sample-code"))
            Api(base,id.getString("token")).call("gateway/jobs")
            val poll=server.takeRequest()
            assertEquals("/api/gateway/jobs",poll.path)
            assertEquals("Bearer sample-token",poll.getHeader("Authorization"))
        }
    }
    @Test fun noReplayAfterCrashingBetweenGuardAndModemResult() {
        val written=AtomicBoolean(false)
        var calls=0
        fun guard()=written.compareAndSet(false,true)
        assertThrows(IllegalStateException::class.java) {
            Dispatch().once(true,::guard){calls++;error("simulated process interruption")}
        }
        assertFalse(Dispatch().once(true,::guard){calls++})
        assertFalse(Dispatch().once(false,::guard){calls++})
        assertEquals(1,calls)
    }
    @Test fun lostAckResponseCannotAuthorizeAnotherModemCall(){
        assertFalse(Dispatch().once(false,{error("guard should not run")},{error("unexpected modem call")}))
    }
    @Test fun missingGrantInactiveSimAndStopDisableSending(){
        assertFalse(canSend(false,true,true));assertFalse(canSend(true,false,true))
        assertFalse(canSend(true,true,false));assertTrue(canSend(true,true,true))
    }
    @Test fun onlyConfirmedGsmDeliveryProducesSuccess(){
        assertEquals("ok",deliveryOutcome("3gpp",0))
        assertEquals("failed",deliveryOutcome("3gpp",0x40))
        assertNull(deliveryOutcome("3gpp",1));assertNull(deliveryOutcome("3gpp",0x20))
        assertNull(deliveryOutcome("3gpp2",0))
    }
    @Test fun productionRequiresHttpsAndDebugRestrictsHttpToUsbLoopback(){
        assertThrows(IllegalArgumentException::class.java){origin("http://127.0.0.1:8787",false)}
        assertThrows(IllegalArgumentException::class.java){origin("http://192.168.1.2",true)}
        assertThrows(IllegalArgumentException::class.java){origin("https://server.test/api",false)}
        assertEquals("http://127.0.0.1:8787",origin("http://127.0.0.1:8787/",true))
    }
    @Test fun networkLossDuringPairingRemainsAnError(){
        val server=MockWebServer();server.start()
        val url=server.url("/").toString().trimEnd('/');server.shutdown()
        assertThrows(IOException::class.java){Api(url).pair("code")}
    }
    @Test fun expiredCodeIsReportedAndRedirectCannotForwardBearer(){
        MockWebServer().use { s ->
            s.enqueue(MockResponse().setResponseCode(409).setBody("""{"error":{"code":"pairing_invalid_or_expired"}}"""))
            s.enqueue(MockResponse().setResponseCode(302).setHeader("Location","https://other.invalid"))
            s.start();val api=Api(s.url("/").toString().trimEnd('/'),"fake")
            assertEquals(409,assertThrows(ApiFailure::class.java){api.pair("used")}.status)
            assertEquals(302,assertThrows(ApiFailure::class.java){api.call("gateway/jobs")}.status)
            assertEquals(2,s.requestCount)
        }
    }
}
