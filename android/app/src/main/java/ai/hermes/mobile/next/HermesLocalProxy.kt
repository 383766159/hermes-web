package ai.hermes.mobile.next

import android.content.Context
import android.util.Log
import okhttp3.ConnectionPool
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketTimeoutException
import java.net.URI
import java.net.URLDecoder
import java.net.URLEncoder
import java.util.Locale
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.locks.ReentrantLock
import javax.net.ssl.SNIHostName
import javax.net.ssl.SSLSocket
import javax.net.ssl.SSLSocketFactory
import kotlin.concurrent.withLock

/**
 * Embedded localhost-only HTTP & WebSocket proxy + SPA static file server.
 *
 * Binds strictly to 127.0.0.1:<ephemeralPort> so WebView loads the Vite bundle
 * same-origin while bridging to any remote self-hosted Hermes Gateway without
 * CORS, __Host- cookie, or WebSocket Origin rejection issues.
 *
 * Built-in anti-auto-logout engine:
 * - Persists merged CookieJar in AuthVault on every login & Set-Cookie refresh
 * - Intercepts HTTP 401 (or auth-failure 403), runs single-flight silent re-login
 *   using Keystore-encrypted credentials, and transparently retries the request!
 */
class HermesLocalProxy(
    private val context: Context,
    private val vault: AuthVault,
) {
    companion object {
        private const val TAG = "HermesLocalProxy"
        private const val WEB_ASSET_ROOT = "web"
        /** Deterministic loopback port so WebView origin & localStorage persist across app restarts. */
        private const val PREFERRED_PORT = 18919
        private const val PORT_FALLBACK_RANGE = 10

        private val SKIP_REQ_HEADERS = setOf(
            "host",
            "origin",
            "referer",
            "cookie",
            "x-hermes-base",
            "x-hermes-jar",
            "accept-encoding",
            "connection",
            "content-length",
            "transfer-encoding",
            "sec-fetch-site",
            "sec-fetch-mode",
            "sec-fetch-dest",
            "sec-ch-ua",
            "sec-ch-ua-mobile",
            "sec-ch-ua-platform",
        )
    }

    private val running = AtomicBoolean(false)
    private var serverSocket: ServerSocket? = null
    private val executor = Executors.newCachedThreadPool()
    private val reauthLock = ReentrantLock()

    // In-memory cache of APK web assets -> serves JS/CSS/HTML in <0.1ms without repeated Zip I/O
    private val staticAssetCache = ConcurrentHashMap<String, ByteArray>()

    // Short-lived cold-start prefetch futures (populated while WebView Chromium boots in parallel!)
    private data class PrefetchEntry(
        val createdAtMs: Long,
        val future: CompletableFuture<UpstreamResult?>,
    )
    private val prefetchMap = ConcurrentHashMap<String, PrefetchEntry>()

    private val httpClient: OkHttpClient = OkHttpClient.Builder()
        .connectionPool(ConnectionPool(10, 5, TimeUnit.MINUTES))
        .protocols(listOf(Protocol.HTTP_2, Protocol.HTTP_1_1))
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .writeTimeout(60, TimeUnit.SECONDS)
        .pingInterval(25, TimeUnit.SECONDS)
        .followRedirects(false)
        .followSslRedirects(false)
        .retryOnConnectionFailure(true)
        .build()

    @Volatile
    var port: Int = 0
        private set

    @Synchronized
    fun start(): Int {
        if (running.get() && port > 0 && serverSocket?.isClosed == false) return port
        val loop = InetAddress.getByName("127.0.0.1")
        var ss: ServerSocket? = null
        for (candidate in PREFERRED_PORT until (PREFERRED_PORT + PORT_FALLBACK_RANGE)) {
            try {
                ss = ServerSocket().apply {
                    reuseAddress = true
                    bind(java.net.InetSocketAddress(loop, candidate), 64)
                }
                break
            } catch (_: IOException) {
                // try next port
            }
        }
        if (ss == null) {
            ss = ServerSocket(0, 64, loop)
        }
        serverSocket = ss
        port = ss.localPort
        running.set(true)

        executor.execute {
            Log.i(TAG, "Hermes local proxy listening on http://127.0.0.1:$port")
            while (running.get()) {
                try {
                    val client = ss.accept()
                    client.tcpNoDelay = true
                    executor.execute { handleClient(client) }
                } catch (e: IOException) {
                    if (running.get()) {
                        Log.w(TAG, "Accept error: ${e.message}")
                    }
                }
            }
        }
        return port
    }

    fun stop() {
        running.set(false)
        try {
            serverSocket?.close()
        } catch (_: Exception) {
        }
        serverSocket = null
    }

    /**
     * Fires immediately during Activity.onCreate() BEFORE WebView finishes booting Chromium:
     * warms DNS + TLS 1.3 + HTTP/2 socket and prefetches initial bootstrap endpoints in parallel
     * so React's first fetches hit RAM on 127.0.0.1 in ~1ms!
     */
    fun prewarmOnColdStart() {
        executor.execute {
            val session = vault.getSession() ?: return@execute
            val base = session.baseUrl
            if (base.isBlank()) return@execute

            val isTokenMode = session.mode == "token" && session.token.isNotBlank()
            var jar = if (isTokenMode) "" else vault.getCookieJar(base)
            if (!isTokenMode && jar.isBlank() && vault.canAutoReauth(base)) {
                jar = performSingleFlightReauth(base, "") ?: ""
            }
            if (!isTokenMode && jar.isBlank()) return@execute

            fun launchPrefetch(method: String, path: String, body: ByteArray? = null) {
                val key = "$base|$method|$path"
                val fut = CompletableFuture<UpstreamResult?>()
                prefetchMap[key] = PrefetchEntry(System.currentTimeMillis(), fut)
                executor.execute {
                    try {
                        val hdrs = LinkedHashMap<String, String>()
                        hdrs["accept"] = "application/json"
                        if (body != null) hdrs["content-type"] = "application/json"
                        if (isTokenMode) {
                            hdrs["x-hermes-session-token"] = session.token
                        } else {
                            val activeJar = vault.getCookieJar(base).ifBlank { jar }
                            if (activeJar.isNotBlank()) hdrs["cookie"] = activeJar
                        }
                        var out = executeUpstream(base, path, method, hdrs, body)
                        if (out.setCookies.isNotEmpty()) {
                            vault.mergeSetCookies(base, out.setCookies)
                        }
                        if (!isTokenMode && isAuthFailure(out.status, out.body) && vault.canAutoReauth(base)) {
                            val renewed = performSingleFlightReauth(base, hdrs["cookie"].orEmpty())
                            if (!renewed.isNullOrBlank()) {
                                hdrs["cookie"] = renewed
                                out = executeUpstream(base, path, method, hdrs, body)
                                if (out.setCookies.isNotEmpty()) vault.mergeSetCookies(base, out.setCookies)
                            }
                        }
                        fut.complete(if (out.status in 200..299) out else null)
                    } catch (_: Exception) {
                        fut.complete(null)
                    }
                }
            }

            // First establish HTTP/2 socket & prefetch critical cold-start endpoints
            launchPrefetch("GET", "/api/profiles")
            launchPrefetch("GET", "/api/sessions?limit=100&order=recent&archived=exclude")
            launchPrefetch("GET", "/api/model/info")
            if (!isTokenMode) {
                launchPrefetch("POST", "/api/auth/ws-ticket", "{}".toByteArray(Charsets.UTF_8))
            }
        }
    }

    private fun consumePrefetch(base: String, method: String, path: String): UpstreamResult? {
        val key = "$base|${method.uppercase(Locale.ROOT)}|$path"
        val entry = prefetchMap.remove(key) ?: return null
        if (System.currentTimeMillis() - entry.createdAtMs > 12_000L) return null
        return try {
            entry.future.get(4, TimeUnit.SECONDS)
        } catch (_: Exception) {
            null
        }
    }

    /**
     * Triggered when Android returns from background sleep: verifies the persisted session
     * and silently re-authenticates if cookies expired while the screen was off.
     * Callback receives `true` ONLY when cookies actually had to be renewed.
     */
    fun proactiveWakeCheck(onComplete: (Boolean) -> Unit = {}) {
        executor.execute {
            val session = vault.getSession()
            if (session == null || session.mode != "password") {
                onComplete(false)
                return@execute
            }
            try {
                val base = session.baseUrl
                val jar = vault.getCookieJar(base)
                if (jar.isBlank()) {
                    val renewed = performSingleFlightReauth(base, "")
                    onComplete(renewed != null)
                    return@execute
                }
                val probe = executeUpstream(
                    base = base,
                    path = "/api/sessions?limit=1",
                    method = "GET",
                    headers = mapOf("accept" to "application/json", "cookie" to jar),
                    body = null,
                )
                if (probe.setCookies.isNotEmpty()) {
                    vault.mergeSetCookies(base, probe.setCookies)
                }
                if (isAuthFailure(probe.status, probe.body)) {
                    val renewed = performSingleFlightReauth(base, jar)
                    onComplete(renewed != null)
                } else {
                    onComplete(false)
                }
            } catch (e: Exception) {
                Log.w(TAG, "proactiveWakeCheck failed: ${e.message}")
                onComplete(false)
            }
        }
    }

    // -------------------------------------------------------------------------
    // Client HTTP / WebSocket Dispatch
    // -------------------------------------------------------------------------

    private data class ParsedHttpRequest(
        val method: String,
        val target: String,
        val path: String,
        val query: String,
        val headers: Map<String, String>,
        val body: ByteArray,
    )

    private fun handleClient(socket: Socket) {
        var handedOffToWs = false
        try {
            socket.soTimeout = 15_000
            val input = BufferedInputStream(socket.getInputStream(), 16 * 1024)
            val output = socket.getOutputStream()

            // HTTP/1.1 Keep-Alive loop: reuses the same localhost TCP socket across multiple requests!
            var requestsHandled = 0
            while (running.get() && requestsHandled < 100) {
                val req = try {
                    readHttpRequest(input)
                } catch (_: SocketTimeoutException) {
                    break
                } ?: break
                requestsHandled++

                // WebSocket upgrade tunnel
                if (req.path == "/__gw/ws" &&
                    req.headers["upgrade"]?.equals("websocket", ignoreCase = true) == true
                ) {
                    handedOffToWs = true
                    socket.soTimeout = 0
                    handleWsTunnel(req, socket, input, output)
                    return
                }

                val clientWantsClose = req.headers["connection"]?.contains("close", ignoreCase = true) == true
                val keepAlive = !clientWantsClose && requestsHandled < 100

                // Local CORS preflight
                if (req.method.equals("OPTIONS", ignoreCase = true) && req.path.startsWith("/__gw/")) {
                    writeResponse(output, 204, "No Content", emptyMap(), ByteArray(0), keepAlive = keepAlive)
                    if (!keepAlive) break
                    continue
                }

                when {
                    req.path == "/__gw/login" && req.method.equals("POST", ignoreCase = true) -> {
                        prefetchMap.clear()
                        handleLogin(req, output, keepAlive)
                    }
                    req.path == "/__gw/native/token-login" && req.method.equals("POST", ignoreCase = true) -> {
                        prefetchMap.clear()
                        handleTokenLogin(req, output, keepAlive)
                    }
                    req.path == "/__gw/native/session" && req.method.equals("GET", ignoreCase = true) -> {
                        handleNativeSession(output, keepAlive)
                    }
                    req.path == "/__gw/native/reauth" && req.method.equals("POST", ignoreCase = true) -> {
                        handleNativeReauth(output, keepAlive)
                    }
                    req.path == "/__gw/native/logout" && req.method.equals("POST", ignoreCase = true) -> {
                        prefetchMap.clear()
                        handleNativeLogout(output, keepAlive)
                    }
                    req.path.startsWith("/__gw/api/") || req.path.startsWith("/__gw/auth/") -> {
                        handleApiProxy(req, output, keepAlive)
                    }
                    else -> {
                        serveStaticAsset(req.path, req.method, output, keepAlive)
                    }
                }

                if (!keepAlive) break
            }
        } catch (e: Exception) {
            if (!handedOffToWs) {
                Log.w(TAG, "Client handler error: ${e.message}")
            }
        } finally {
            if (!handedOffToWs) {
                try {
                    socket.close()
                } catch (_: Exception) {
                }
            }
        }
    }

    // -------------------------------------------------------------------------
    // Native Auth & Session Vault Endpoints
    // -------------------------------------------------------------------------

    private fun handleLogin(req: ParsedHttpRequest, output: OutputStream, keepAlive: Boolean = true) {
        try {
            val json = JSONObject(String(req.body, Charsets.UTF_8).ifBlank { "{}" })
            val base = normalizeBase(json.optString("base", ""))
            val username = json.optString("username", "")
            val password = json.optString("password", "")
            val provider = json.optString("provider", "basic").ifBlank { "basic" }
            val remember = json.optBoolean("remember", true)

            if (base == null) {
                writeJson(output, 400, JSONObject().put("ok", false).put("error", "无效的网关地址"), keepAlive)
                return
            }
            if (username.isBlank() || password.isBlank()) {
                writeJson(output, 400, JSONObject().put("ok", false).put("error", "请填写用户名和密码"), keepAlive)
                return
            }

            val loginPayload = JSONObject().apply {
                put("provider", provider)
                put("username", username)
                put("password", password)
                put("next", "/")
            }.toString().toByteArray(Charsets.UTF_8)

            val out = executeUpstream(
                base = base,
                path = "/auth/password-login",
                method = "POST",
                headers = mapOf(
                    "content-type" to "application/json",
                    "accept" to "application/json",
                ),
                body = loginPayload,
            )

            if (out.status != 200) {
                val hint = when (out.status) {
                    401, 403 -> "用户名或密码错误"
                    422 -> "该网关不接受账号密码登录（provider 不匹配）"
                    else -> "登录失败 (HTTP ${out.status})"
                }
                writeJson(
                    output,
                    200,
                    JSONObject()
                        .put("ok", false)
                        .put("status", out.status)
                        .put("error", hint)
                        .put("detail", String(out.body, Charsets.UTF_8).take(300)),
                    keepAlive,
                )
                return
            }

            if (out.setCookies.isEmpty()) {
                writeJson(
                    output,
                    200,
                    JSONObject()
                        .put("ok", false)
                        .put("status", out.status)
                        .put("error", "登录成功但网关未下发会话 Cookie"),
                    keepAlive,
                )
                return
            }

            val mergedJar = vault.savePasswordLogin(
                baseUrl = base,
                username = username,
                password = password,
                provider = provider,
                remember = remember,
                setCookies = out.setCookies,
            )

            writeJson(
                output,
                200,
                JSONObject()
                    .put("ok", true)
                    .put("base", base)
                    .put("jar", mergedJar)
                    .put("username", username)
                    .put("persistent", remember),
                keepAlive,
            )
        } catch (e: Exception) {
            writeJson(
                output,
                200,
                JSONObject().put("ok", false).put("error", "无法连接网关：${e.message}"),
                keepAlive,
            )
        }
    }

    private fun handleTokenLogin(req: ParsedHttpRequest, output: OutputStream, keepAlive: Boolean = true) {
        try {
            val json = JSONObject(String(req.body, Charsets.UTF_8).ifBlank { "{}" })
            val base = normalizeBase(json.optString("base", ""))
            val token = json.optString("token", "").trim()
            val remember = json.optBoolean("remember", true)
            if (base == null || token.isBlank()) {
                writeJson(output, 400, JSONObject().put("ok", false).put("error", "参数无效"), keepAlive)
                return
            }
            vault.saveTokenLogin(base, token, remember)
            writeJson(output, 200, JSONObject().put("ok", true).put("persistent", remember), keepAlive)
        } catch (e: Exception) {
            writeJson(output, 500, JSONObject().put("ok", false).put("error", e.message ?: "error"), keepAlive)
        }
    }

    private fun handleNativeSession(output: OutputStream, keepAlive: Boolean = true) {
        val session = vault.getSession()
        if (session == null || session.baseUrl.isBlank()) {
            writeJson(output, 200, JSONObject().put("ok", true).put("authenticated", false), keepAlive)
            return
        }

        if (session.mode == "token" && session.token.isNotBlank()) {
            writeJson(
                output,
                200,
                JSONObject()
                    .put("ok", true)
                    .put("authenticated", true)
                    .put("base", session.baseUrl)
                    .put("token", session.token)
                    .put("username", "token")
                    .put("persistent", session.autoRenew),
                keepAlive,
            )
            return
        }

        var jar = vault.getCookieJar(session.baseUrl)
        if (jar.isBlank() && vault.canAutoReauth(session.baseUrl)) {
            jar = performSingleFlightReauth(session.baseUrl, "") ?: ""
        }

        if (jar.isBlank() && !session.autoRenew) {
            writeJson(output, 200, JSONObject().put("ok", true).put("authenticated", false), keepAlive)
            return
        }

        writeJson(
            output,
            200,
            JSONObject()
                .put("ok", true)
                .put("authenticated", true)
                .put("base", session.baseUrl)
                .put("jar", jar)
                .put("username", session.username.ifBlank { "admin" })
                .put("persistent", session.autoRenew),
            keepAlive,
        )
    }

    private fun handleNativeReauth(output: OutputStream, keepAlive: Boolean = true) {
        val session = vault.getSession()
        if (session == null || !vault.canAutoReauth(session.baseUrl)) {
            writeJson(output, 200, JSONObject().put("ok", false).put("error", "no_saved_credentials"), keepAlive)
            return
        }
        val currentJar = vault.getCookieJar(session.baseUrl)
        val freshJar = performSingleFlightReauth(session.baseUrl, currentJar)
        if (freshJar != null) {
            writeJson(
                output,
                200,
                JSONObject()
                    .put("ok", true)
                    .put("base", session.baseUrl)
                    .put("jar", freshJar)
                    .put("username", session.username)
                    .put("persistent", true),
                keepAlive,
            )
        } else {
            writeJson(output, 200, JSONObject().put("ok", false).put("error", "reauth_failed"), keepAlive)
        }
    }

    private fun handleNativeLogout(output: OutputStream, keepAlive: Boolean = true) {
        val session = vault.getSession()
        if (session != null && session.baseUrl.isNotBlank()) {
            val jar = vault.getCookieJar(session.baseUrl)
            if (jar.isNotBlank()) {
                // Best-effort upstream logout in background
                executor.execute {
                    try {
                        executeUpstream(
                            base = session.baseUrl,
                            path = "/auth/logout",
                            method = "POST",
                            headers = mapOf("cookie" to jar, "accept" to "application/json"),
                            body = ByteArray(0),
                        )
                    } catch (_: Exception) {
                    }
                }
            }
        }
        vault.clear()
        writeJson(output, 200, JSONObject().put("ok", true), keepAlive)
    }

    // -------------------------------------------------------------------------
    // Upstream API Proxy with Transparent Single-Flight 401 Auto-Relogin
    // -------------------------------------------------------------------------

    private fun handleApiProxy(req: ParsedHttpRequest, output: OutputStream, keepAlive: Boolean = true) {
        val base = normalizeBase(req.headers["x-hermes-base"] ?: vault.getBaseUrl() ?: "")
        if (base == null) {
            writeJson(output, 400, JSONObject().put("error", "missing x-hermes-base"), keepAlive)
            return
        }

        val clientJar = req.headers["x-hermes-jar"].orEmpty()
        val token = req.headers["x-hermes-session-token"].orEmpty()
        if (clientJar.isNotBlank()) {
            vault.seedJarIfEmpty(base, clientJar)
        }

        val upstreamPath = req.target.removePrefix("/__gw")

        // Instant hit from cold-start parallel prefetch (started during Activity.onCreate while WebView booted!)
        val prefetched = consumePrefetch(base, req.method, upstreamPath)
        if (prefetched != null) {
            val respHeaders = LinkedHashMap<String, String>()
            respHeaders["Content-Type"] = prefetched.contentType ?: "application/json; charset=utf-8"
            respHeaders["Cache-Control"] = "no-store"
            if (!prefetched.contentDisposition.isNullOrBlank()) {
                respHeaders["Content-Disposition"] = prefetched.contentDisposition
            }
            val currentJar = vault.getCookieJar(base)
            if (currentJar.isNotBlank()) {
                respHeaders["x-hermes-jar"] = currentJar
            }
            writeResponse(output, prefetched.status, prefetched.message, respHeaders, prefetched.body, keepAlive = keepAlive)
            return
        }

        val forwardHeaders = LinkedHashMap<String, String>()
        for ((k, v) in req.headers) {
            val lk = k.lowercase(Locale.ROOT)
            if (lk in SKIP_REQ_HEADERS) continue
            forwardHeaders[lk] = v
        }
        if (token.isNotBlank()) {
            forwardHeaders["x-hermes-session-token"] = token
        }

        // Authoritative cookie jar from AuthVault (prevents stale JS jar from overriding renewed cookies!)
        val activeJar = vault.getCookieJar(base).ifBlank { clientJar }
        if (activeJar.isNotBlank()) {
            forwardHeaders["cookie"] = activeJar
        }

        val reqBody = if (req.method.equals("GET", true) || req.method.equals("HEAD", true)) null else req.body

        try {
            var out = executeUpstream(base, upstreamPath, req.method, forwardHeaders, reqBody)
            var updatedJar: String? = null

            if (out.setCookies.isNotEmpty()) {
                updatedJar = vault.mergeSetCookies(base, out.setCookies)
            }

            // Transparent single-flight auto-relogin on 401 / session_expired!
            if (token.isBlank() && isAuthFailure(out.status, out.body) && vault.canAutoReauth(base)) {
                Log.i(TAG, "Upstream returned ${out.status} on $upstreamPath; triggering silent re-login")
                val renewedJar = performSingleFlightReauth(base, activeJar)
                if (!renewedJar.isNullOrBlank()) {
                    val retryHeaders = LinkedHashMap(forwardHeaders)
                    retryHeaders["cookie"] = renewedJar
                    out = executeUpstream(base, upstreamPath, req.method, retryHeaders, reqBody)
                    updatedJar = if (out.setCookies.isNotEmpty()) {
                        vault.mergeSetCookies(base, out.setCookies)
                    } else {
                        renewedJar
                    }
                }
            }

            val respHeaders = LinkedHashMap<String, String>()
            respHeaders["Content-Type"] = out.contentType ?: "application/json; charset=utf-8"
            respHeaders["Cache-Control"] = "no-store"
            if (!out.contentDisposition.isNullOrBlank()) {
                respHeaders["Content-Disposition"] = out.contentDisposition
            }
            if (!updatedJar.isNullOrBlank()) {
                respHeaders["x-hermes-jar"] = updatedJar
            }

            writeResponse(output, out.status, out.message, respHeaders, out.body, keepAlive = keepAlive)
        } catch (e: Exception) {
            writeJson(output, 502, JSONObject().put("error", "上游不可达：${e.message}"), keepAlive)
        }
    }

    private fun isAuthFailure(status: Int, body: ByteArray): Boolean {
        if (status == 401) return true
        if (status == 403) {
            val txt = String(body, Charsets.UTF_8).lowercase(Locale.ROOT)
            if (txt.contains("session_expired") ||
                txt.contains("unauthenticated") ||
                txt.contains("signed_out") ||
                txt.contains("no_cookie")
            ) {
                return true
            }
        }
        return false
    }

    /**
     * Single-flight re-login: if multiple parallel API calls hit 401 after sleep,
     * only ONE `/auth/password-login` executes and the rest immediately reuse its fresh cookies!
     */
    private fun performSingleFlightReauth(base: String, failedJarSnapshot: String): String? {
        return reauthLock.withLock {
            // Did another thread already refresh the cookies while we waited on reauthLock?
            val currentJar = vault.getCookieJar(base)
            if (currentJar.isNotBlank() && failedJarSnapshot.isNotBlank() && currentJar != failedJarSnapshot) {
                return@withLock currentJar
            }

            val session = vault.getSession() ?: return@withLock null
            if (!session.autoRenew || session.mode != "password" || session.password.isBlank()) {
                return@withLock null
            }

            try {
                val payload = JSONObject().apply {
                    put("provider", session.provider.ifBlank { "basic" })
                    put("username", session.username)
                    put("password", session.password)
                    put("next", "/")
                }.toString().toByteArray(Charsets.UTF_8)

                val out = executeUpstream(
                    base = base,
                    path = "/auth/password-login",
                    method = "POST",
                    headers = mapOf(
                        "content-type" to "application/json",
                        "accept" to "application/json",
                    ),
                    body = payload,
                )

                if (out.status == 200 && out.setCookies.isNotEmpty()) {
                    val fresh = vault.mergeSetCookies(base, out.setCookies, replaceAll = true)
                    Log.i(TAG, "Silent re-login succeeded for $base (${out.setCookies.size} cookies)")
                    return@withLock fresh
                }
                Log.w(TAG, "Silent re-login rejected with HTTP ${out.status}")
                null
            } catch (e: Exception) {
                Log.w(TAG, "Silent re-login exception: ${e.message}")
                null
            }
        }
    }

    private data class UpstreamResult(
        val status: Int,
        val message: String,
        val contentType: String?,
        val contentDisposition: String?,
        val setCookies: List<String>,
        val body: ByteArray,
    )

    private fun executeUpstream(
        base: String,
        path: String,
        method: String,
        headers: Map<String, String>,
        body: ByteArray?,
    ): UpstreamResult {
        val normalizedPath = if (path.startsWith("/")) path else "/$path"
        val fullUrl = base + normalizedPath
        val uri = URI(fullUrl)
        val origin = buildOrigin(uri)

        val builder = Request.Builder().url(fullUrl)
        builder.header("Origin", origin)
        for ((k, v) in headers) {
            if (k.equals("origin", ignoreCase = true)) continue
            builder.header(k, v)
        }

        val upper = method.uppercase(Locale.ROOT)
        val reqBody = when (upper) {
            "GET", "HEAD" -> null
            "DELETE" -> body?.takeIf { it.isNotEmpty() }?.toRequestBody(
                headers["content-type"]?.toMediaTypeOrNull() ?: "application/json".toMediaTypeOrNull(),
            )
            else -> (body ?: ByteArray(0)).toRequestBody(
                headers["content-type"]?.toMediaTypeOrNull(),
            )
        }
        builder.method(upper, reqBody)

        httpClient.newCall(builder.build()).execute().use { resp ->
            val bytes = resp.body?.bytes() ?: ByteArray(0)
            return UpstreamResult(
                status = resp.code,
                message = resp.message.ifBlank { statusReason(resp.code) },
                contentType = resp.header("Content-Type"),
                contentDisposition = resp.header("Content-Disposition"),
                setCookies = resp.headers("Set-Cookie"),
                body = bytes,
            )
        }
    }

    // -------------------------------------------------------------------------
    // Byte-Level TLS / TCP WebSocket Tunnel (strips Origin header!)
    // -------------------------------------------------------------------------

    private fun handleWsTunnel(
        req: ParsedHttpRequest,
        clientSocket: Socket,
        clientIn: InputStream,
        clientOut: OutputStream,
    ) {
        val qs = parseQuery(req.query)
        val base = normalizeBase(qs["base"] ?: vault.getBaseUrl() ?: "")
        val ticket = qs["ticket"].orEmpty()
        val token = qs["token"].orEmpty()
        val profile = qs["profile"].orEmpty()
        val wsKey = req.headers["sec-websocket-key"].orEmpty()
        val wsProto = req.headers["sec-websocket-protocol"].orEmpty()

        if (base == null || wsKey.isBlank() || (ticket.isBlank() && token.isBlank())) {
            try {
                clientOut.write("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n".toByteArray())
                clientOut.flush()
            } catch (_: Exception) {
            }
            try {
                clientSocket.close()
            } catch (_: Exception) {
            }
            return
        }

        var upstreamSocket: Socket? = null
        try {
            val target = URI(base)
            val isTls = target.scheme.equals("https", ignoreCase = true)
            val host = target.host ?: throw IOException("invalid host")
            val port = if (target.port > 0) target.port else if (isTls) 443 else 80
            val hostHeader = if ((isTls && port == 443) || (!isTls && port == 80)) host else "$host:$port"
            val prefix = (target.rawPath ?: "").trimEnd('/')

            val params = ArrayList<String>()
            if (token.isNotBlank()) {
                params.add("token=${urlEncode(token)}")
            } else {
                params.add("native_dial=browser")
                if (wsProto.isBlank()) {
                    params.add("ticket=${urlEncode(ticket)}")
                }
            }
            if (profile.isNotBlank()) {
                params.add("profile=${urlEncode(profile)}")
            }
            val wsPath = "$prefix/api/ws?${params.joinToString("&")}"

            upstreamSocket = if (isTls) {
                val ssl = SSLSocketFactory.getDefault().createSocket(host, port) as SSLSocket
                try {
                    val sslParams = ssl.sslParameters
                    sslParams.serverNames = listOf(SNIHostName(host))
                    ssl.sslParameters = sslParams
                } catch (_: Exception) {
                }
                ssl.tcpNoDelay = true
                ssl.keepAlive = true
                ssl.startHandshake()
                ssl
            } else {
                Socket(host, port).apply {
                    tcpNoDelay = true
                    keepAlive = true
                }
            }

            val upOut = upstreamSocket.getOutputStream()
            val upIn = upstreamSocket.getInputStream()

            val sb = StringBuilder()
            sb.append("GET ").append(wsPath).append(" HTTP/1.1\r\n")
            sb.append("Host: ").append(hostHeader).append("\r\n")
            sb.append("Upgrade: websocket\r\n")
            sb.append("Connection: Upgrade\r\n")
            sb.append("Sec-WebSocket-Key: ").append(wsKey).append("\r\n")
            sb.append("Sec-WebSocket-Version: 13\r\n")
            if (wsProto.isNotBlank()) {
                sb.append("Sec-WebSocket-Protocol: ").append(wsProto).append("\r\n")
            } else if (ticket.isNotBlank()) {
                sb.append("Sec-WebSocket-Protocol: hermes-gateway-v1, hermes-gateway-ticket.")
                    .append(ticket).append("\r\n")
            }
            sb.append("\r\n")
            upOut.write(sb.toString().toByteArray(Charsets.ISO_8859_1))
            upOut.flush()

            // Bidirectional raw byte pump
            val upSock = upstreamSocket
            val c2u = executor.submit {
                pipeStreams(clientIn, upOut)
                closeQuietly(upSock)
                closeQuietly(clientSocket)
            }
            pipeStreams(upIn, clientOut)
            c2u.cancel(true)
        } catch (e: Exception) {
            Log.w(TAG, "WS tunnel error: ${e.message}")
            try {
                clientOut.write(
                    "HTTP/1.1 502 Bad Gateway\r\nContent-Type: text/plain\r\nConnection: close\r\n\r\n${e.message}"
                        .toByteArray(),
                )
                clientOut.flush()
            } catch (_: Exception) {
            }
        } finally {
            closeQuietly(upstreamSocket)
            closeQuietly(clientSocket)
        }
    }

    private fun pipeStreams(src: InputStream, dst: OutputStream) {
        val buf = ByteArray(16 * 1024)
        try {
            while (true) {
                val n = src.read(buf)
                if (n <= 0) break
                dst.write(buf, 0, n)
                dst.flush()
            }
        } catch (_: Exception) {
        }
    }

    // -------------------------------------------------------------------------
    // Embedded Static SPA Asset Server (assets/web/*)
    // -------------------------------------------------------------------------

    private fun serveStaticAsset(rawPath: String, method: String, output: OutputStream, keepAlive: Boolean = true) {
        val decoded = try {
            URLDecoder.decode(rawPath, "UTF-8")
        } catch (_: Exception) {
            rawPath
        }
        val clean = decoded.trimStart('/').replace("..", "")
        val assetPath = if (clean.isEmpty()) "$WEB_ASSET_ROOT/index.html" else "$WEB_ASSET_ROOT/$clean"

        var bytes = readAssetBytes(assetPath)
        var resolvedPath = assetPath

        // SPA history fallback: serve index.html for client-side routes (/chat/*, /groups/*, /tools/*, /settings/*)
        if (bytes == null) {
            val looksLikeFile = clean.substringAfterLast('/').contains('.')
            if (!looksLikeFile) {
                resolvedPath = "$WEB_ASSET_ROOT/index.html"
                bytes = readAssetBytes(resolvedPath)
            }
        }

        if (bytes == null) {
            writeResponse(
                output,
                404,
                "Not Found",
                mapOf("Content-Type" to "text/plain; charset=utf-8"),
                "Not Found".toByteArray(),
                keepAlive = keepAlive,
            )
            return
        }

        val mime = guessMimeType(resolvedPath)
        // Vite hashed assets (/assets/*) are immutable -> allow Chromium V8 bytecode disk caching across restarts!
        // Keep index.html as no-store so APK upgrades always load the newest asset manifest immediately.
        val isHashedAsset = resolvedPath.startsWith("$WEB_ASSET_ROOT/assets/")
        val cacheControl = if (isHashedAsset) "public, max-age=31536000, immutable" else "no-store"
        val headers = mapOf("Content-Type" to mime, "Cache-Control" to cacheControl)
        val bodyOut = if (method.equals("HEAD", ignoreCase = true)) ByteArray(0) else bytes
        writeResponse(output, 200, "OK", headers, bodyOut, contentLengthOverride = bytes.size, keepAlive = keepAlive)
    }

    private fun readAssetBytes(assetPath: String): ByteArray? {
        staticAssetCache[assetPath]?.let { return it }
        return try {
            val data = context.assets.open(assetPath).use { it.readBytes() }
            if (staticAssetCache.size < 96) {
                staticAssetCache[assetPath] = data
            }
            data
        } catch (_: IOException) {
            null
        }
    }

    private fun guessMimeType(path: String): String {
        val ext = path.substringAfterLast('.', "").lowercase(Locale.ROOT)
        return when (ext) {
            "html", "htm" -> "text/html; charset=utf-8"
            "js", "mjs" -> "application/javascript; charset=utf-8"
            "css" -> "text/css; charset=utf-8"
            "json", "webmanifest" -> "application/json; charset=utf-8"
            "svg" -> "image/svg+xml"
            "png" -> "image/png"
            "jpg", "jpeg" -> "image/jpeg"
            "webp" -> "image/webp"
            "gif" -> "image/gif"
            "ico" -> "image/x-icon"
            "woff2" -> "font/woff2"
            "woff" -> "font/woff"
            "ttf" -> "font/ttf"
            "otf" -> "font/otf"
            "wasm" -> "application/wasm"
            else -> "application/octet-stream"
        }
    }

    // -------------------------------------------------------------------------
    // Minimal HTTP/1.1 Reader / Writer
    // -------------------------------------------------------------------------

    private fun readHttpRequest(input: BufferedInputStream): ParsedHttpRequest? {
        val headerBytes = readUntilCrlfCrlf(input) ?: return null
        val headerText = String(headerBytes, Charsets.ISO_8859_1)
        val lines = headerText.split("\r\n")
        if (lines.isEmpty()) return null

        val reqLine = lines[0].trim().split(" ")
        if (reqLine.size < 2) return null
        val method = reqLine[0].uppercase(Locale.ROOT)
        val target = reqLine[1]
        val qIdx = target.indexOf('?')
        val path = if (qIdx >= 0) target.substring(0, qIdx) else target
        val query = if (qIdx >= 0) target.substring(qIdx + 1) else ""

        val headers = LinkedHashMap<String, String>()
        for (i in 1 until lines.size) {
            val line = lines[i]
            val colon = line.indexOf(':')
            if (colon <= 0) continue
            val k = line.substring(0, colon).trim().lowercase(Locale.ROOT)
            val v = line.substring(colon + 1).trim()
            val prev = headers[k]
            headers[k] = if (prev == null) v else "$prev, $v"
        }

        val transferEncoding = headers["transfer-encoding"].orEmpty().lowercase(Locale.ROOT)
        val body = when {
            transferEncoding.contains("chunked") -> readChunkedBody(input)
            else -> {
                val len = headers["content-length"]?.toIntOrNull() ?: 0
                if (len > 0) readExact(input, len) else ByteArray(0)
            }
        }

        return ParsedHttpRequest(method, target, path, query, headers, body)
    }

    private fun readUntilCrlfCrlf(input: InputStream): ByteArray? {
        val out = ByteArrayOutputStream(1024)
        var state = 0
        while (true) {
            val b = input.read()
            if (b == -1) return if (out.size() == 0) null else out.toByteArray()
            out.write(b)
            state = when {
                state == 0 && b == '\r'.code -> 1
                state == 1 && b == '\n'.code -> 2
                state == 2 && b == '\r'.code -> 3
                state == 3 && b == '\n'.code -> return out.toByteArray()
                b == '\r'.code -> 1
                else -> 0
            }
            if (out.size() > 128 * 1024) return null
        }
    }

    private fun readExact(input: InputStream, length: Int): ByteArray {
        val buf = ByteArray(length)
        var offset = 0
        while (offset < length) {
            val n = input.read(buf, offset, length - offset)
            if (n <= 0) break
            offset += n
        }
        return if (offset == length) buf else buf.copyOf(offset)
    }

    private fun readChunkedBody(input: InputStream): ByteArray {
        val out = ByteArrayOutputStream()
        while (true) {
            val sizeLine = readLine(input)?.trim() ?: break
            val hex = sizeLine.substringBefore(';').trim()
            val chunkSize = hex.toIntOrNull(16) ?: break
            if (chunkSize <= 0) {
                readLine(input) // trailing CRLF
                break
            }
            out.write(readExact(input, chunkSize))
            readLine(input) // chunk trailing CRLF
        }
        return out.toByteArray()
    }

    private fun readLine(input: InputStream): String? {
        val out = ByteArrayOutputStream(64)
        var prevCr = false
        while (true) {
            val b = input.read()
            if (b == -1) return if (out.size() == 0) null else String(out.toByteArray(), Charsets.ISO_8859_1)
            if (b == '\n'.code) {
                val arr = out.toByteArray()
                val len = if (prevCr && arr.isNotEmpty()) arr.size - 1 else arr.size
                return String(arr, 0, len, Charsets.ISO_8859_1)
            }
            prevCr = (b == '\r'.code)
            out.write(b)
        }
    }

    private fun writeJson(output: OutputStream, status: Int, json: JSONObject, keepAlive: Boolean = true) {
        val bytes = json.toString().toByteArray(Charsets.UTF_8)
        writeResponse(
            output,
            status,
            statusReason(status),
            mapOf(
                "Content-Type" to "application/json; charset=utf-8",
                "Cache-Control" to "no-store",
            ),
            bytes,
            keepAlive = keepAlive,
        )
    }

    private fun writeResponse(
        output: OutputStream,
        status: Int,
        reason: String,
        headers: Map<String, String>,
        body: ByteArray,
        contentLengthOverride: Int? = null,
        keepAlive: Boolean = false,
    ) {
        val sb = StringBuilder()
        sb.append("HTTP/1.1 ").append(status).append(' ').append(reason.ifBlank { statusReason(status) }).append("\r\n")
        for ((k, v) in headers) {
            sb.append(k).append(": ").append(v).append("\r\n")
        }
        sb.append("Content-Length: ").append(contentLengthOverride ?: body.size).append("\r\n")
        if (keepAlive) {
            sb.append("Connection: keep-alive\r\n")
            sb.append("Keep-Alive: timeout=15, max=100\r\n")
        } else {
            sb.append("Connection: close\r\n")
        }
        sb.append("\r\n")
        output.write(sb.toString().toByteArray(Charsets.ISO_8859_1))
        if (body.isNotEmpty()) {
            output.write(body)
        }
        output.flush()
    }

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------

    private fun normalizeBase(raw: String): String? {
        var s = raw.trim().trimEnd('/')
        if (s.isBlank()) return null
        if (!s.startsWith("http://", ignoreCase = true) && !s.startsWith("https://", ignoreCase = true)) {
            s = "https://$s"
        }
        return try {
            val u = URI(s)
            val scheme = u.scheme?.lowercase(Locale.ROOT) ?: return null
            if (scheme != "http" && scheme != "https") return null
            val host = u.host ?: return null
            val portPart = if (u.port > 0) ":${u.port}" else ""
            val path = (u.rawPath ?: "").trimEnd('/')
            "$scheme://$host$portPart${if (path == "/") "" else path}"
        } catch (_: Exception) {
            null
        }
    }

    private fun buildOrigin(uri: URI): String {
        val scheme = uri.scheme?.lowercase(Locale.ROOT) ?: "https"
        val host = uri.host ?: ""
        val defaultPort = if (scheme == "https") 443 else 80
        val portPart = if (uri.port > 0 && uri.port != defaultPort) ":${uri.port}" else ""
        return "$scheme://$host$portPart"
    }

    private fun parseQuery(query: String): Map<String, String> {
        if (query.isBlank()) return emptyMap()
        val map = LinkedHashMap<String, String>()
        for (pair in query.split("&")) {
            val eq = pair.indexOf('=')
            if (eq <= 0) continue
            val k = try {
                URLDecoder.decode(pair.substring(0, eq), "UTF-8")
            } catch (_: Exception) {
                pair.substring(0, eq)
            }
            val v = try {
                URLDecoder.decode(pair.substring(eq + 1), "UTF-8")
            } catch (_: Exception) {
                pair.substring(eq + 1)
            }
            map[k] = v
        }
        return map
    }

    private fun urlEncode(v: String): String = URLEncoder.encode(v, "UTF-8")

    private fun statusReason(code: Int): String = when (code) {
        200 -> "OK"
        201 -> "Created"
        204 -> "No Content"
        400 -> "Bad Request"
        401 -> "Unauthorized"
        403 -> "Forbidden"
        404 -> "Not Found"
        422 -> "Unprocessable Entity"
        500 -> "Internal Server Error"
        502 -> "Bad Gateway"
        else -> "Status"
    }

    private fun closeQuietly(s: Socket?) {
        try {
            s?.close()
        } catch (_: Exception) {
        }
    }
}
