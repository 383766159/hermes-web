# Keep JS bridge methods exposed to WebView
-keepclassmembers class ai.hermes.mobile.next.HermesJsBridge {
    @android.webkit.JavascriptInterface <methods>;
}
