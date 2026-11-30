package net.measurementlab.ndt7.android
import net.measurementlab.ndt7.android.models.*
import okhttp3.*
import okhttp3.mockwebserver.*
import okio.ByteString
import org.junit.Assert.*
import org.junit.Test
import java.util.concurrent.*
import java.util.concurrent.atomic.AtomicInteger

class BoundedClientTest {
    private fun exercise(upload: Boolean, action: (WebSocket) -> Unit): Pair<ClientResponse, Throwable?> {
        val server = MockWebServer()
        val client = OkHttpClient()
        val worker = Executors.newSingleThreadExecutor()
        val done = CountDownLatch(1)
        val count = AtomicInteger()
        var result: ClientResponse? = null
        var error: Throwable? = null
        val registry = CallbackRegistry({}, {}, { r, e, _ -> result = r; error = e; count.incrementAndGet(); done.countDown() }, {})
        server.enqueue(MockResponse().withWebSocketUpgrade(object : WebSocketListener() {
            override fun onOpen(ws: WebSocket, response: Response) { action(ws) }
            override fun onClosing(ws: WebSocket, code: Int, reason: String) { ws.close(code, null) }
        }))
        server.start()
        val url = server.url("/ndt/v7/${if (upload) "upload" else "download"}").toString()
        val down = Downloader(registry, worker, Semaphore(0))
        val up = Uploader(registry, worker, Semaphore(0))
        try {
            if (upload) up.beginUpload(url, client) else down.beginDownload(url, client)
            assertTrue("client must finish", done.await(5, TimeUnit.SECONDS))
            val request = server.takeRequest(1, TimeUnit.SECONDS)
            assertEquals("SkyMeasure/1 ndt7-android/0.2.2-skymeasure.5", request?.getHeader("User-Agent"))
            assertEquals("net.measurementlab.ndt.v7", request?.getHeader("Sec-WebSocket-Protocol"))
            if (upload) up.cancel() else down.cancel()
            assertEquals(1, count.get())
            assertNotNull(result)
            return Pair(result!!, error)
        } finally {
            client.dispatcher.cancelAll(); client.connectionPool.evictAll(); client.dispatcher.executorService.shutdownNow()
            worker.shutdownNow(); server.close()
        }
    }
    @Test fun cleanDownloadCountsOnlyBinaryPayload() {
        val (result, error) = exercise(false) {
            it.send("{\"AppInfo\":{\"ElapsedTime\":1000000,\"NumBytes\":2048}}")
            it.send(ByteString.of(*ByteArray(2048))); it.close(1000, null)
        }
        assertNull(error); assertEquals(2048.0, result.appInfo.numBytes, 0.0)
    }
    @Test fun uploadWaitsForPeerCloseInsteadOfAByteThreshold() {
        val (_, error) = exercise(true) { ws -> Thread { Thread.sleep(100);ws.close(1000,null) }.start() }
        assertNull(error)
    }
    @Test fun downloadHasNoApplicationByteLimit() {
        val (result, error) = exercise(false) {
            it.send(ByteString.of(*ByteArray(16384))); it.close(1000, null)
        }
        assertNull(error); assertEquals(16384.0, result.appInfo.numBytes, 0.0)
    }
    @Test fun downloadBeyondFiveGigabytesDoesNotStopEarly() {
        val worker=Executors.newSingleThreadExecutor(); var result:ClientResponse?=null;var calls=0
        val socket=object:WebSocket {
            override fun request()=Request.Builder().url("https://example.invalid").build()
            override fun queueSize()=0L
            override fun send(text:String)=true
            override fun send(bytes:ByteString)=true
            override fun close(code:Int,reason:String?)=true
            override fun cancel(){}
        }
        try {
            val d=Downloader(CallbackRegistry({},{},{r,_,_->result=r;calls++},{}),worker,Semaphore(0))
            d.onOpen(socket,Response.Builder().request(socket.request()).protocol(Protocol.HTTP_1_1).code(101).message("ok").build())
            val payload=ByteString.of(*ByteArray(1048576))
            repeat(5000){d.onMessage(socket,payload)}
            assertEquals(0,calls)
            d.onClosed(socket,1000,"")
            assertEquals(1,calls);assertEquals(5242880000.0,result!!.appInfo.numBytes,0.0)
        }finally{worker.shutdownNow()}
    }
    @Test fun abnormalCloseIsNotSuccess() {
        val (_, error) = exercise(false) { it.close(1008, "test") }
        assertEquals("network", error?.message)
    }
}

class TransportDiagnosticTest {
    @Test fun failureDiagnosticsDoNotExposeSignedUrlsOrExceptionText() {
        val observations = mutableListOf<TransportObservation>()
        var error: Throwable? = null
        val registry = CallbackRegistry({}, {}, { _, e, _ -> error=e }, {}, { observations.add(it) })
        val worker = Executors.newSingleThreadExecutor()
        val socket = object : WebSocket {
            override fun request() = Request.Builder().url("https://example.invalid").build()
            override fun queueSize() = 128L
            override fun send(text: String) = true
            override fun send(bytes: ByteString) = true
            override fun close(code: Int, reason: String?) = true
            override fun cancel() {}
        }
        try {
            Uploader(registry,worker,Semaphore(0)).onFailure(socket,java.io.EOFException("SECRET_SIGNED_URL"),null)
            assertEquals("network",error?.message)
            assertEquals("eof",observations.single().failureCategory)
            assertEquals("connecting",observations.single().phase)
            assertEquals(128L,observations.single().queuedBytes)
            assertFalse(observations.toString().contains("SECRET"))
        } finally { worker.shutdownNow() }
    }
}
