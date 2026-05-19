package com.bikbok.tv

import android.content.Context
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient

class BikbokWebViewClient(private val context: Context) : WebViewClient() {

    private var injected = false

    override fun onPageFinished(view: WebView, url: String) {
        super.onPageFinished(view, url)

        if (!url.contains("www.bilibili.com")) return
        if (injected) return
        injected = true

        injectCSS(view)
        injectJS(view, "inject/state.js")
        injectJS(view, "inject/extract.js")
        injectJS(view, "inject/player.js")
        injectJS(view, "inject/ui.js")
        injectJS(view, "inject/input.js")
        injectJS(view, "inject/content.js")
        injectJS(view, "inject/tv-bridge.js")
    }

    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
        val url = request.url.toString()
        if (url.contains("bilibili.com")) {
            return false
        }
        return true
    }

    private fun injectCSS(view: WebView) {
        val css = loadAsset("inject/content.css")
            .replace("\\", "\\\\")
            .replace("'", "\\'")
            .replace("\n", "\\n")
            .replace("\r", "")

        view.evaluateJavascript(
            """
            (function() {
                var style = document.createElement('style');
                style.type = 'text/css';
                style.textContent = '$css';
                document.head.appendChild(style);
            })();
            """.trimIndent(),
            null
        )
    }

    private fun injectJS(view: WebView, assetPath: String) {
        val js = loadAsset(assetPath)
        view.evaluateJavascript(js, null)
    }

    private fun loadAsset(path: String): String {
        return context.assets.open(path).bufferedReader().use { it.readText() }
    }
}
