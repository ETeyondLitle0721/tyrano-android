package com.eteyondlitle.tyranoandroid

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.res.Configuration
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.util.Log
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.webkit.ConsoleMessage
import android.webkit.JsResult
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.TextView
import androidx.webkit.WebViewAssetLoader

class MainActivity : Activity() {
    private lateinit var container: FrameLayout
    private lateinit var webView: WebView
    private var customView: View? = null
    private var customViewCallback: WebChromeClient.CustomViewCallback? = null
    private var currentPageUrl: String = LAUNCHER_URL
    private var lastBackPressTime = 0L
    private var exitDialog: AlertDialog? = null

    private val assetLoader: WebViewAssetLoader by lazy {
        WebViewAssetLoader.Builder()
            .setDomain(ASSET_DOMAIN)
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        window.statusBarColor = Color.BLACK
        window.navigationBarColor = Color.BLACK

        container = FrameLayout(this).apply {
            setBackgroundColor(Color.BLACK)
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }

        webView = createWebView()
        container.addView(
            webView,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        )
        setContentView(container)
        hideSystemBars()

        if (hasBundledGame()) {
            loadGamePage()
        } else {
            showMissingAssetsMessage()
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun createWebView(): WebView {
        return WebView(this).apply {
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

            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView,
                    request: WebResourceRequest
                ) = assetLoader.shouldInterceptRequest(request.url)

                override fun shouldOverrideUrlLoading(
                    view: WebView,
                    request: WebResourceRequest
                ): Boolean {
                    val uri = request.url
                    if (uri.scheme == "https" && uri.host == ASSET_DOMAIN) {
                        return false
                    }

                    if (request.isForMainFrame &&
                        (uri.scheme == "https" || uri.scheme == "http" || uri.scheme == "mailto" || uri.scheme == "tel")
                    ) {
                        return openExternalLink(uri)
                    }
                    return uri.scheme != "https" && uri.scheme != "http"
                }

                override fun onPageFinished(view: WebView, url: String) {
                    currentPageUrl = url
                    applyPageOrientation(url)
                    hideSystemBars()
                }

                override fun onRenderProcessGone(
                    view: WebView,
                    detail: RenderProcessGoneDetail
                ): Boolean {
                    Log.e(TAG, "WebView renderer exited (crashed=${detail.didCrash()})")
                    recoverFromRendererExit(view)
                    return true
                }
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
                        "TyranoWeb",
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
                    AlertDialog.Builder(this@MainActivity)
                        .setTitle(jsDialogTitle(url))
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
                    AlertDialog.Builder(this@MainActivity)
                        .setTitle(jsDialogTitle(url))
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
                    AlertDialog.Builder(this@MainActivity)
                        .setTitle(jsDialogTitle(url))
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
                ) {
                    if (customView != null) {
                        callback.onCustomViewHidden()
                        return
                    }
                    customView = view
                    customViewCallback = callback
                    this@MainActivity.webView.visibility = View.GONE
                    container.addView(
                        view,
                        FrameLayout.LayoutParams(
                            ViewGroup.LayoutParams.MATCH_PARENT,
                            ViewGroup.LayoutParams.MATCH_PARENT,
                            Gravity.CENTER
                        )
                    )
                    hideSystemBars()
                }

                override fun onHideCustomView() {
                    hideCustomView()
                }
            }
        }
    }

    private fun hasBundledGame(): Boolean {
        return try {
            assets.open("index.html").use { }
            assets.open("game.html").use { }
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun loadGamePage() {
        currentPageUrl = LAUNCHER_URL
        webView.loadUrl(LAUNCHER_URL)
    }

    private fun currentWebViewUrl(): String =
        if (::webView.isInitialized) webView.url ?: currentPageUrl else currentPageUrl

    private fun isGamePage(url: String?): Boolean {
        if (url.isNullOrBlank()) return false
        return try {
            val uri = Uri.parse(url)
            val path = uri.path.orEmpty()
            uri.host == ASSET_DOMAIN &&
                (path == "/assets/game.html" || path.endsWith("/game.html"))
        } catch (_: Exception) {
            url.contains("game.html", ignoreCase = true)
        }
    }

    private fun isLauncherPage(url: String?): Boolean {
        if (url.isNullOrBlank()) return false
        return try {
            val uri = Uri.parse(url)
            val path = uri.path.orEmpty()
            uri.host == ASSET_DOMAIN &&
                (path == "/assets/index.html" || path.endsWith("/index.html"))
        } catch (_: Exception) {
            url.contains("index.html", ignoreCase = true)
        }
    }

    private fun jsDialogTitle(url: String?): String =
        if (isGamePage(url ?: currentWebViewUrl())) {
            getString(R.string.dialog_source_game)
        } else {
            getString(R.string.dialog_source_launcher)
        }

    private fun applyPageOrientation(url: String?) {
        requestedOrientation = when {
            isGamePage(url) -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
            isLauncherPage(url) -> ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
            else -> ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        }
    }

    private fun returnToLauncher() {
        lastBackPressTime = 0L
        currentPageUrl = LAUNCHER_URL
        applyPageOrientation(LAUNCHER_URL)
        webView.loadUrl(LAUNCHER_URL)
    }

    private fun showExitConfirmationDialog() {
        exitDialog?.dismiss()
        exitDialog = AlertDialog.Builder(this)
            .setTitle(getString(R.string.exit_confirm_title))
            .setMessage(getString(R.string.exit_confirm_message))
            .setPositiveButton(getString(R.string.return_to_launcher)) { _, _ -> returnToLauncher() }
            .setNegativeButton(getString(R.string.exit_app)) { _, _ -> finish() }
            .setOnCancelListener { lastBackPressTime = 0L }
            .create()
        exitDialog?.show()
    }

    private fun showMissingAssetsMessage() {
        val message = TextView(this).apply {
            setTextColor(Color.WHITE)
            textSize = 16f
            gravity = Gravity.CENTER
            setPadding(32, 32, 32, 32)
            text = getString(R.string.missing_assets_message)
        }
        container.addView(
            message,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        )
    }

    private fun openExternalLink(uri: Uri): Boolean {
        return try {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
            true
        } catch (error: Exception) {
            Log.w(TAG, "No activity can open $uri", error)
            true
        }
    }

    private fun recoverFromRendererExit(oldWebView: WebView) {
        val restoreUrl = oldWebView.url ?: currentPageUrl
        if (customView != null) hideCustomView()
        container.removeView(oldWebView)
        oldWebView.destroy()

        webView = createWebView()
        container.addView(
            webView,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        )
        webView.loadUrl(restoreUrl)
    }

    private fun hideCustomView() {
        val view = customView ?: return
        container.removeView(view)
        customView = null
        customViewCallback?.onCustomViewHidden()
        customViewCallback = null
        webView.visibility = View.VISIBLE
        hideSystemBars()
    }

    @Suppress("DEPRECATION")
    private fun hideSystemBars() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.insetsController?.let { controller ->
                controller.hide(WindowInsets.Type.statusBars() or WindowInsets.Type.navigationBars())
                controller.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            }
        } else {
            window.decorView.systemUiVisibility = (
                View.SYSTEM_UI_FLAG_FULLSCREEN or
                    View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or
                    View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or
                    View.SYSTEM_UI_FLAG_LAYOUT_STABLE or
                    View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or
                    View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                )
        }
    }

    override fun onResume() {
        super.onResume()
        applyPageOrientation(currentWebViewUrl())
        hideSystemBars()
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        hideSystemBars()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) hideSystemBars()
    }

    @Deprecated("Deprecated in Android API; kept for compatibility with the platform back button")
    override fun onBackPressed() {
        if (exitDialog?.isShowing == true) {
            exitDialog?.dismiss()
            lastBackPressTime = 0L
            return
        }

        if (customView != null) {
            hideCustomView()
            return
        }

        if (isGamePage(currentWebViewUrl())) {
            val now = SystemClock.elapsedRealtime()
            if (now - lastBackPressTime <= BACK_PRESS_CONFIRM_WINDOW_MS) {
                lastBackPressTime = 0L
                showExitConfirmationDialog()
            } else {
                lastBackPressTime = now
            }
            return
        }

        if (::webView.isInitialized && webView.canGoBack()) {
            webView.goBack()
        } else {
            super.onBackPressed()
        }
    }

    override fun onDestroy() {
        exitDialog?.dismiss()
        exitDialog = null
        requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        if (::webView.isInitialized) {
            container.removeView(webView)
            webView.stopLoading()
            webView.webChromeClient = null
            webView.webViewClient = WebViewClient()
            webView.destroy()
        }
        super.onDestroy()
    }

    companion object {
        private const val TAG = "TyranoAndroid"
        private const val ASSET_DOMAIN = "appassets.androidplatform.net"
        private const val LAUNCHER_URL = "https://appassets.androidplatform.net/assets/index.html"
        private const val BACK_PRESS_CONFIRM_WINDOW_MS = 2500L
    }
}
