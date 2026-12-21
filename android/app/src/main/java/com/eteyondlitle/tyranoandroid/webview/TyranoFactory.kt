package com.eteyondlitle.tyranoandroid.webview

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.graphics.Color
import android.net.Uri
import android.util.Log
import android.view.View
import android.webkit.ConsoleMessage
import android.webkit.JsResult
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature

import com.eteyondlitle.tyranoandroid.BuildConfig

/** Creates a WebView and wires its platform callbacks to the owning Activity. */
internal class TyranoFactory(
    private val activity: Activity,
    private val assetLoader: WebViewAssetLoader,
    private val callbacks: Callbacks
) {
    internal data class Callbacks(
        val onPostBridgeMessage: (String?) -> Unit,
        val onFileBridgeMessage: (String?, JavaScriptReplyProxy) -> Unit,
        val isTrustedAssetOrigin: (Uri) -> Boolean,
        val isTrustedAssetUrl: (Uri) -> Boolean,
        val onExternalNavigation: (Uri) -> Unit,
        val onPageFinished: (String) -> Unit,
        val onRendererGone: (WebView, RenderProcessGoneDetail) -> Boolean,
        val jsDialogTitle: (String?) -> String,
        val onShowCustomView: (View, WebChromeClient.CustomViewCallback) -> Unit,
        val onHideCustomView: () -> Unit
    )

    @SuppressLint("SetJavaScriptEnabled")
    fun create(): WebView {
        return WebView(activity).apply {
            setBackgroundColor(Color.BLACK)
            isVerticalScrollBarEnabled = false
            isHorizontalScrollBarEnabled = false
            overScrollMode = View.OVER_SCROLL_NEVER

            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = true
                mediaPlaybackRequiresUserGesture = false
                allowFileAccess = false
                allowContentAccess = false
                javaScriptCanOpenWindowsAutomatically = false
                setSupportMultipleWindows(false)
                setSupportZoom(false)
                builtInZoomControls = false
                displayZoomControls = false
                useWideViewPort = true
                loadWithOverviewMode = true
                textZoom = 100
                cacheMode = WebSettings.LOAD_DEFAULT
                mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            }

            WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)

            // Expose the bridges only to the bundled game's exact HTTPS origin.
            // Subframes are rejected again in the callback as a defense in depth.
            if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
                WebViewCompat.addWebMessageListener(
                    this,
                    POST_BRIDGE_JS_OBJECT,
                    setOf(PagePolicy.ASSET_ORIGIN)
                ) { _, message, sourceOrigin, isMainFrame, _ ->
                    if (isMainFrame && callbacks.isTrustedAssetOrigin(sourceOrigin)) {
                        val payload = message.data
                        activity.runOnUiThread { callbacks.onPostBridgeMessage(payload) }
                    } else {
                        Log.w(TAG, "Ignored POST bridge message from $sourceOrigin (mainFrame=$isMainFrame)")
                    }
                }

                WebViewCompat.addWebMessageListener(
                    this,
                    FILE_BRIDGE_JS_OBJECT,
                    setOf(PagePolicy.ASSET_ORIGIN)
                ) { _, message, sourceOrigin, isMainFrame, replyProxy ->
                    if (isMainFrame && callbacks.isTrustedAssetOrigin(sourceOrigin)) {
                        val payload = message.data
                        activity.runOnUiThread {
                            callbacks.onFileBridgeMessage(payload, replyProxy)
                        }
                    } else {
                        Log.w(TAG, "Ignored FileBridge message from $sourceOrigin (mainFrame=$isMainFrame)")
                    }
                }
            } else {
                Log.e(TAG, "This Android System WebView does not support the secure JS bridges")
            }

            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView,
                    request: WebResourceRequest
                ) = assetLoader.shouldInterceptRequest(request.url)

                override fun shouldOverrideUrlLoading(
                    view: WebView,
                    request: WebResourceRequest
                ): Boolean {
                    // Only apply the external-navigation policy to top-level page navigations.
                    // Images, scripts, stylesheets, and iframe/subframe requests stay in WebView.
                    // Android WebView does not invoke this callback for POST navigations.
                    if (!request.isForMainFrame) return false

                    val uri = request.url
                    if (callbacks.isTrustedAssetUrl(uri)) return false

                    callbacks.onExternalNavigation(uri)
                    // Cancel the WebView navigation until the user explicitly approves it.
                    return true
                }

                override fun onPageFinished(view: WebView, url: String) {
                    callbacks.onPageFinished(url)
                }

                override fun onRenderProcessGone(
                    view: WebView,
                    detail: RenderProcessGoneDetail
                ): Boolean = callbacks.onRendererGone(view, detail)
            }

            webChromeClient = object : WebChromeClient() {
                override fun onConsoleMessage(message: ConsoleMessage): Boolean {
                    val level = when (message.messageLevel()) {
                        ConsoleMessage.MessageLevel.ERROR -> Log.ERROR
                        ConsoleMessage.MessageLevel.WARNING -> Log.WARN
                        else -> Log.DEBUG
                    }
                    Log.println(
                        level,
                        WEB_TAG,
                        "${message.message()} (${message.sourceId()}:${message.lineNumber()})"
                    )
                    return true
                }

                override fun onJsAlert(
                    view: WebView?,
                    url: String?,
                    message: String?,
                    result: JsResult
                ): Boolean {
                    AlertDialog.Builder(activity)
                        .setTitle(callbacks.jsDialogTitle(url))
                        .setMessage(message ?: "")
                        .setPositiveButton(android.R.string.ok) { _, _ -> result.confirm() }
                        .setOnCancelListener { result.cancel() }
                        .show()
                    return true
                }

                override fun onJsConfirm(
                    view: WebView?,
                    url: String?,
                    message: String?,
                    result: JsResult
                ): Boolean {
                    AlertDialog.Builder(activity)
                        .setTitle(callbacks.jsDialogTitle(url))
                        .setMessage(message ?: "")
                        .setPositiveButton(android.R.string.ok) { _, _ -> result.confirm() }
                        .setNegativeButton(android.R.string.cancel) { _, _ -> result.cancel() }
                        .setOnCancelListener { result.cancel() }
                        .show()
                    return true
                }

                override fun onJsBeforeUnload(
                    view: WebView?,
                    url: String?,
                    message: String?,
                    result: JsResult
                ): Boolean {
                    AlertDialog.Builder(activity)
                        .setTitle(callbacks.jsDialogTitle(url))
                        .setMessage(message ?: "")
                        .setPositiveButton(android.R.string.ok) { _, _ -> result.confirm() }
                        .setNegativeButton(android.R.string.cancel) { _, _ -> result.cancel() }
                        .setOnCancelListener { result.cancel() }
                        .show()
                    return true
                }

                override fun onShowCustomView(
                    view: View,
                    callback: WebChromeClient.CustomViewCallback
                ) = callbacks.onShowCustomView(view, callback)

                override fun onHideCustomView() = callbacks.onHideCustomView()
            }
        }
    }

    private companion object {
        const val TAG = "TyranoAndroid"
        const val WEB_TAG = "TyranoWebView"
        const val POST_BRIDGE_JS_OBJECT = "RequestBridge"
        const val FILE_BRIDGE_JS_OBJECT = "FileBridge"
    }
}
