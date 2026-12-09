package ai.hermes.mobile.next

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.util.Log
import org.json.JSONObject
import java.security.KeyStore
import java.util.concurrent.ConcurrentHashMap
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Persistent, Android Keystore AES-256-GCM encrypted vault for Hermes Gateway
 * credentials and merged CookieJars.
 *
 * Solves two root causes of auto-logout on Android:
 * 1. Partial `Set-Cookie` responses (e.g. rotating only `hermes_session_at`) are MERGED
 *    by cookie name instead of overwriting `hermes_session_rt` and `hermes_session_provider`.
 * 2. When sessions expire server-side after sleep/restart, encrypted credentials allow
 *    HermesLocalProxy to silently re-authenticate on HTTP 401 and transparently replay
 *    the request without kicking the user out to the login screen.
 */
class AuthVault(context: Context) {

    data class SavedSession(
        val baseUrl: String,
        val mode: String, // "password" | "token"
        val username: String,
        val password: String,
        val provider: String,
        val token: String,
        val autoRenew: Boolean,
        val cookies: MutableMap<String, String>,
    )

    companion object {
        private const val TAG = "HermesAuthVault"
        private const val PREFS_NAME = "hermes_mobile_vault_v1"
        private const val KEY_PAYLOAD = "encrypted_session"
        private const val KEY_ALIAS = "hermes_mobile_aes_key_v1"
        private const val ANDROID_KEYSTORE = "AndroidKeyStore"
        private const val AES_GCM = "AES/GCM/NoPadding"
    }

    private val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    private val lock = Any()
    @Volatile
    private var cached: SavedSession? = null

    init {
        cached = loadFromDisk()
    }

    fun getSession(): SavedSession? = synchronized(lock) {
        cached?.let { s ->
            s.copy(cookies = ConcurrentHashMap(s.cookies))
        }
    }

    fun getBaseUrl(): String? = synchronized(lock) { cached?.baseUrl }

    fun getCookieJar(baseUrl: String): String = synchronized(lock) {
        val s = cached ?: return ""
        if (!sameBase(s.baseUrl, baseUrl)) return ""
        formatCookies(s.cookies)
    }

    fun canAutoReauth(baseUrl: String): Boolean = synchronized(lock) {
        val s = cached ?: return false
        s.autoRenew &&
            s.mode == "password" &&
            sameBase(s.baseUrl, baseUrl) &&
            s.username.isNotBlank() &&
            s.password.isNotBlank()
    }

    fun savePasswordLogin(
        baseUrl: String,
        username: String,
        password: String,
        provider: String,
        remember: Boolean,
        setCookies: List<String>,
    ): String = synchronized(lock) {
        val cleanBase = normalizeBase(baseUrl)
        val cookieMap = ConcurrentHashMap<String, String>()
        // Preserve existing cookies for the same base before merging fresh login cookies
        val prev = cached
        if (prev != null && sameBase(prev.baseUrl, cleanBase)) {
            cookieMap.putAll(prev.cookies)
        }
        applySetCookies(cookieMap, setCookies)

        val next = SavedSession(
            baseUrl = cleanBase,
            mode = "password",
            username = username,
            password = if (remember) password else "",
            provider = provider.ifBlank { "basic" },
            token = "",
            autoRenew = remember,
            cookies = cookieMap,
        )
        cached = next
        persistToDisk(next)
        formatCookies(cookieMap)
    }

    fun saveTokenLogin(
        baseUrl: String,
        token: String,
        remember: Boolean,
    ) = synchronized(lock) {
        val cleanBase = normalizeBase(baseUrl)
        val next = SavedSession(
            baseUrl = cleanBase,
            mode = "token",
            username = "token",
            password = "",
            provider = "token",
            token = token.trim(),
            autoRenew = remember,
            cookies = ConcurrentHashMap(),
        )
        cached = next
        if (remember) {
            persistToDisk(next)
        } else {
            prefs.edit().remove(KEY_PAYLOAD).apply()
        }
    }

    /** Merge `Set-Cookie` headers into the persisted cookie jar for [baseUrl]. */
    fun mergeSetCookies(baseUrl: String, setCookies: List<String>, replaceAll: Boolean = false): String =
        synchronized(lock) {
            if (setCookies.isEmpty()) return getCookieJar(baseUrl)
            val cleanBase = normalizeBase(baseUrl)
            val cur = cached
            if (cur == null || !sameBase(cur.baseUrl, cleanBase)) {
                val tmp = LinkedHashMap<String, String>()
                applySetCookies(tmp, setCookies)
                return formatCookies(tmp)
            }
            if (replaceAll) {
                cur.cookies.clear()
            }
            applySetCookies(cur.cookies, setCookies)
            persistToDisk(cur)
            formatCookies(cur.cookies)
        }

    /** Merge an incoming raw `k=v; k2=v2` jar string if Vault currently has no cookies for [baseUrl]. */
    fun seedJarIfEmpty(baseUrl: String, rawJar: String) = synchronized(lock) {
        if (rawJar.isBlank()) return
        val cur = cached ?: return
        if (!sameBase(cur.baseUrl, baseUrl) || cur.cookies.isNotEmpty()) return
        rawJar.split(";").forEach { part ->
            val trimmed = part.trim()
            val eq = trimmed.indexOf('=')
            if (eq > 0) {
                val name = trimmed.substring(0, eq).trim()
                val value = trimmed.substring(eq + 1).trim()
                if (name.isNotEmpty()) cur.cookies[name] = value
            }
        }
        persistToDisk(cur)
    }

    fun clear() = synchronized(lock) {
        cached = null
        prefs.edit().remove(KEY_PAYLOAD).apply()
    }

    private fun applySetCookies(target: MutableMap<String, String>, setCookies: List<String>) {
        for (raw in setCookies) {
            val segments = raw.split(";")
            if (segments.isEmpty()) continue
            val pair = segments[0].trim()
            val eq = pair.indexOf('=')
            if (eq <= 0) continue
            val name = pair.substring(0, eq).trim()
            val value = pair.substring(eq + 1).trim()
            if (name.isEmpty()) continue

            var expired = false
            for (i in 1 until segments.size) {
                val attr = segments[i].trim()
                if (attr.equals("max-age=0", ignoreCase = true) ||
                    attr.startsWith("max-age=-", ignoreCase = true)
                ) {
                    expired = true
                }
            }
            if (expired || value.isEmpty()) {
                target.remove(name)
            } else {
                target[name] = value
            }
        }
    }

    private fun formatCookies(map: Map<String, String>): String =
        map.entries.joinToString("; ") { "${it.key}=${it.value}" }

    private fun sameBase(a: String, b: String): Boolean =
        normalizeBase(a).equals(normalizeBase(b), ignoreCase = true)

    private fun normalizeBase(raw: String): String =
        raw.trim().trimEnd('/')

    private fun persistToDisk(session: SavedSession) {
        try {
            val json = JSONObject().apply {
                put("baseUrl", session.baseUrl)
                put("mode", session.mode)
                put("username", session.username)
                put("password", session.password)
                put("provider", session.provider)
                put("token", session.token)
                put("autoRenew", session.autoRenew)
                val cookiesObj = JSONObject()
                session.cookies.forEach { (k, v) -> cookiesObj.put(k, v) }
                put("cookies", cookiesObj)
            }.toString()

            val encoded = encrypt(json)
            prefs.edit().putString(KEY_PAYLOAD, encoded).apply()
        } catch (e: Exception) {
            Log.e(TAG, "Failed to persist session vault", e)
        }
    }

    private fun loadFromDisk(): SavedSession? {
        val raw = prefs.getString(KEY_PAYLOAD, null) ?: return null
        return try {
            val jsonStr = decrypt(raw) ?: return null
            val obj = JSONObject(jsonStr)
            val baseUrl = obj.optString("baseUrl", "")
            if (baseUrl.isBlank()) return null
            val cookieMap = ConcurrentHashMap<String, String>()
            val cObj = obj.optJSONObject("cookies")
            if (cObj != null) {
                val keys = cObj.keys()
                while (keys.hasNext()) {
                    val k = keys.next()
                    val v = cObj.optString(k, "")
                    if (k.isNotEmpty() && v.isNotEmpty()) cookieMap[k] = v
                }
            }
            SavedSession(
                baseUrl = baseUrl,
                mode = obj.optString("mode", "password"),
                username = obj.optString("username", ""),
                password = obj.optString("password", ""),
                provider = obj.optString("provider", "basic"),
                token = obj.optString("token", ""),
                autoRenew = obj.optBoolean("autoRenew", true),
                cookies = cookieMap,
            )
        } catch (e: Exception) {
            Log.w(TAG, "Failed to load session vault, resetting", e)
            null
        }
    }

    private fun getOrCreateKey(): SecretKey? {
        return try {
            val ks = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
            val existing = ks.getKey(KEY_ALIAS, null) as? SecretKey
            if (existing != null) return existing

            val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
            val spec = KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
            gen.init(spec)
            gen.generateKey()
        } catch (e: Exception) {
            Log.w(TAG, "AndroidKeyStore unavailable on this device/emulator; falling back to private storage", e)
            null
        }
    }

    private fun encrypt(plaintext: String): String {
        val key = getOrCreateKey()
        if (key != null) {
            try {
                val cipher = Cipher.getInstance(AES_GCM)
                cipher.init(Cipher.ENCRYPT_MODE, key)
                val iv = cipher.iv
                val ct = cipher.doFinal(plaintext.toByteArray(Charsets.UTF_8))
                return "gcm:" + Base64.encodeToString(iv, Base64.NO_WRAP) + ":" +
                    Base64.encodeToString(ct, Base64.NO_WRAP)
            } catch (e: Exception) {
                Log.w(TAG, "GCM encrypt failed, using fallback", e)
            }
        }
        return "b64:" + Base64.encodeToString(plaintext.toByteArray(Charsets.UTF_8), Base64.NO_WRAP)
    }

    private fun decrypt(payload: String): String? {
        return when {
            payload.startsWith("gcm:") -> {
                val parts = payload.split(":")
                if (parts.size != 3) return null
                val key = getOrCreateKey() ?: return null
                val iv = Base64.decode(parts[1], Base64.NO_WRAP)
                val ct = Base64.decode(parts[2], Base64.NO_WRAP)
                val cipher = Cipher.getInstance(AES_GCM)
                cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, iv))
                String(cipher.doFinal(ct), Charsets.UTF_8)
            }
            payload.startsWith("b64:") -> {
                String(Base64.decode(payload.removePrefix("b64:"), Base64.NO_WRAP), Charsets.UTF_8)
            }
            else -> null
        }
    }
}
