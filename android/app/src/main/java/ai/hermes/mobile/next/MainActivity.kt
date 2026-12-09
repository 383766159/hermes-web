package ai.hermes.mobile.next

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.view.ViewGroup
import android.webkit.ConsoleMessage
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import org.json.JSONObject

class MainActivity : AppCompatActivity() {

    companion object {
        private const val TAG = "HermesMainActivity"
        const val EXTRA_SESSION_ID = "hermes_session_id"

        @Volatile
        private var sharedVault: AuthVault? = null
        @Volatile
        private var sharedProxy: HermesLocalProxy? = null

        @Synchronized
        private fun getRuntime(appContext: android.content.Context): Pair<AuthVault, HermesLocalProxy> {
            val v = sharedVault ?: AuthVault(appContext).also { sharedVault = it }
            val p = sharedProxy ?: HermesLocalProxy(appContext, v).also { sharedProxy = it }
            return v to p
        }
    }

    private lateinit var rootContainer: FrameLayout
    private lateinit var webView: WebView
    private lateinit var vault: AuthVault
    private lateinit var proxy: HermesLocalProxy
    private lateinit var bridge: HermesJsBridge

    private var proxyPort: Int = 0
    private var lastPausedAt: Long = 0L
    private var lastBackPressedAt: Long = 0L
    private var pendingFileCallback: ValueCallback<Array<Uri>>? = null
    private var pendingDeepLinkSessionId: String? = null
    private var lastInsetTopDp: Float = 0f
    private var lastInsetBottomDp: Float = 0f

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult(),
    ) { result ->
        val callback = pendingFileCallback
        pendingFileCallback = null
        if (callback == null) return@registerForActivityResult

        val uris = mutableListOf<Uri>()
        if (result.resultCode == RESULT_OK) {
            val data = result.data
            if (data != null) {
                val clip = data.clipData
                if (clip != null) {
                    for (i in 0 until clip.itemCount) {
                        clip.getItemAt(i)?.uri?.let { uris.add(it) }
                    }
                } else {
                    data.data?.let { uris.add(it) }
                }
            }
        }
        callback.onReceiveValue(if (uris.isEmpty()) null else uris.toTypedArray())
    }

    private val notifPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { /* optional */ }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        WindowCompat.setDecorFitsSystemWindows(window, false)
        if (BuildConfig.DEBUG) {
            WebView.setWebContentsDebuggingEnabled(true)
        }

        val (v, p) = getRuntime(applicationContext)
        vault = v
        proxy = p
        proxyPort = proxy.start()
        // Immediately warm upstream TLS/HTTP2 + prefetch bootstrap APIs in parallel with WebView startup!
        proxy.prewarmOnColdStart()
        bridge = HermesJsBridge(this)

        val uiPrefs = getSharedPreferences("hermes_ui_shell", MODE_PRIVATE)
        val initialBg = uiPrefs.getInt("bg_color", Color.WHITE)
        val initialDark = uiPrefs.getBoolean("is_dark", false)

        rootContainer = FrameLayout(this).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            )
            setBackgroundColor(initialBg)
        }

        webView = WebView(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            )
            setBackgroundColor(initialBg)
            setLayerType(android.view.View.LAYER_TYPE_HARDWARE, null)
            overScrollMode = WebView.OVER_SCROLL_NEVER
            isVerticalScrollBarEnabled = false
            isHorizontalScrollBarEnabled = false
        }
        rootContainer.addView(webView)
        setContentView(rootContainer)
        applySystemBarAppearance(initialDark, String.format("#%06X", 0xFFFFFF and initialBg), "")

        setupInsetsHandling()
        configureWebView()
        setupBackNavigation()
        requestNotificationPermissionIfNeeded()

        pendingDeepLinkSessionId = intent?.getStringExtra(EXTRA_SESSION_ID)
        webView.loadUrl("http://127.0.0.1:$proxyPort/")
    }

    private fun setupInsetsHandling() {
        val density = resources.displayMetrics.density.coerceAtLeast(1f)
        ViewCompat.setOnApplyWindowInsetsListener(rootContainer) { view, insets ->
            val sysBars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            val imeVisible = insets.isVisible(WindowInsetsCompat.Type.ime())

            // Push bottom padding directly when IME opens so the chat composer sits cleanly above the keyboard!
            val bottomImePad = if (imeVisible) ime.bottom else 0
            view.setPadding(0, 0, 0, bottomImePad)

            lastInsetTopDp = sysBars.top / density
            lastInsetBottomDp = if (imeVisible) 0f else (sysBars.bottom / density)
            injectSafeAreaCssVars()

            insets
        }
    }

    private fun injectSafeAreaCssVars() {
        val top = String.format(java.util.Locale.US, "%.1fpx", lastInsetTopDp)
        val bottom = String.format(java.util.Locale.US, "%.1fpx", lastInsetBottomDp)
        val js = """
            (function(){
              var r = document.documentElement;
              if (r) {
                r.style.setProperty('--safe-top', '$top');
                r.style.setProperty('--safe-bottom', '$bottom');
              }
            })();
        """.trimIndent()
        webView.evaluateJavascript(js, null)
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView() {
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = true
            allowContentAccess = true
            mediaPlaybackRequiresUserGesture = false
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            cacheMode = WebSettings.LOAD_DEFAULT
            useWideViewPort = true
            loadWithOverviewMode = true
            setSupportZoom(false)
            builtInZoomControls = false
            displayZoomControls = false
            textZoom = 100
            userAgentString = "$userAgentString HermesMobileAndroid/${BuildConfig.VERSION_NAME}"
        }

        webView.addJavascriptInterface(bridge, "HermesAndroid")

        webView.webViewClient = object : WebViewClient() {
            override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                super.onPageStarted(view, url, favicon)
                view?.evaluateJavascript(
                    "window.__HERMES_NATIVE_ANDROID__ = true; document.documentElement && document.documentElement.classList.add('is-android');",
                    null,
                )
                injectSafeAreaCssVars()
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                view?.evaluateJavascript(
                    "window.__HERMES_NATIVE_ANDROID__ = true; document.documentElement && document.documentElement.classList.add('is-android');",
                    null,
                )
                injectSafeAreaCssVars()
                consumePendingDeepLink()
            }

            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val uri = request?.url ?: return false
                val host = uri.host.orEmpty()
                if (host == "127.0.0.1" || host == "localhost") {
                    return false
                }
                if (uri.scheme == "http" || uri.scheme == "https" || uri.scheme == "mailto") {
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, uri))
                    } catch (_: Exception) {
                    }
                    return true
                }
                return false
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(consoleMessage: ConsoleMessage?): Boolean {
                if (consoleMessage != null && BuildConfig.DEBUG) {
                    Log.d("HermesWebConsole", "[${consoleMessage.messageLevel()}] ${consoleMessage.message()}")
                }
                return super.onConsoleMessage(consoleMessage)
            }

            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?,
            ): Boolean {
                pendingFileCallback?.onReceiveValue(null)
                pendingFileCallback = filePathCallback

                return try {
                    val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "*/*"
                        putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                        val accept = fileChooserParams?.acceptTypes?.filter { it.isNotBlank() }.orEmpty()
                        if (accept.isNotEmpty() && !(accept.size == 1 && accept[0] == "*/*")) {
                            putExtra(Intent.EXTRA_MIME_TYPES, accept.toTypedArray())
                        }
                    }
                    fileChooserLauncher.launch(Intent.createChooser(intent, "选择图片或文件"))
                    true
                } catch (e: Exception) {
                    Log.w(TAG, "File chooser error: ${e.message}")
                    pendingFileCallback?.onReceiveValue(null)
                    pendingFileCallback = null
                    false
                }
            }
        }
    }

    private fun setupBackNavigation() {
        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    webView.evaluateJavascript(
                        "(function(){ return Boolean(window.__hermesAndroidBack && window.__hermesAndroidBack()); })()",
                    ) { result ->
                        if (result == "true") return@evaluateJavascript
                        if (webView.canGoBack()) {
                            webView.goBack()
                            return@evaluateJavascript
                        }
                        val now = System.currentTimeMillis()
                        if (now - lastBackPressedAt < 2_000L) {
                            finish()
                        } else {
                            lastBackPressedAt = now
                            Toast.makeText(this@MainActivity, "再按一次退出 Hermes", Toast.LENGTH_SHORT).show()
                        }
                    }
                }
            },
        )
    }

    fun applySystemBarAppearance(isDark: Boolean, topColorHex: String, bottomColorHex: String) {
        try {
            val topColor = parseColorSafe(topColorHex, if (isDark) Color.parseColor("#121214") else Color.WHITE)
            rootContainer.setBackgroundColor(topColor)
            webView.setBackgroundColor(topColor)
            getSharedPreferences("hermes_ui_shell", MODE_PRIVATE)
                .edit()
                .putInt("bg_color", topColor)
                .putBoolean("is_dark", isDark)
                .apply()
            val controller = WindowInsetsControllerCompat(window, window.decorView)
            controller.isAppearanceLightStatusBars = !isDark
            controller.isAppearanceLightNavigationBars = !isDark
            @Suppress("DEPRECATION")
            run {
                window.statusBarColor = Color.TRANSPARENT
                window.navigationBarColor = Color.TRANSPARENT
            }
        } catch (_: Exception) {
        }
    }

    private fun parseColorSafe(hex: String, fallback: Int): Int =
        try {
            Color.parseColor(hex)
        } catch (_: Exception) {
            fallback
        }

    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.POST_NOTIFICATIONS,
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) {
                notifPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
        }
    }

    private fun consumePendingDeepLink() {
        val sid = pendingDeepLinkSessionId ?: return
        pendingDeepLinkSessionId = null
        val quoted = JSONObject.quote(sid)
        webView.evaluateJavascript(
            "window.__hermesOpenSession && window.__hermesOpenSession($quoted);",
            null,
        )
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val sid = intent.getStringExtra(EXTRA_SESSION_ID)
        if (!sid.isNullOrBlank()) {
            pendingDeepLinkSessionId = sid
            consumePendingDeepLink()
        }
    }

    override fun onPause() {
        super.onPause()
        lastPausedAt = System.currentTimeMillis()
    }

    override fun onResume() {
        super.onResume()
        val pausedDuration = if (lastPausedAt > 0L) System.currentTimeMillis() - lastPausedAt else 0L
        if (pausedDuration > 5_000L) {
            // Wake WebSockets immediately (zero blocking HTTP probe delay!), while checking cookies in parallel.
            webView.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('hermes:app-resume'));",
                null,
            )
            proxy.proactiveWakeCheck { renewed ->
                if (renewed) {
                    runOnUiThread {
                        webView.evaluateJavascript(
                            "window.dispatchEvent(new CustomEvent('hermes:app-resume'));",
                            null,
                        )
                    }
                }
            }
        }
    }

    override fun onDestroy() {
        pendingFileCallback?.onReceiveValue(null)
        pendingFileCallback = null
        // Keep process-scoped local proxy running across Activity recreations (rotation / permission dialog)
        webView.destroy()
        super.onDestroy()
    }
}
