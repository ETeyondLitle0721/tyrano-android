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
import android.widget.Toast
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject
import java.io.BufferedReader
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStreamReader
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketException
import java.nio.charset.StandardCharsets
import java.util.Locale
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

class MainActivity : Activity() {
    private data class PendingPostRequest(
        val targetUri: Uri,
        val fields: List<Pair<String, String>>,
        val createdAtElapsedRealtime: Long
    )

    private data class PendingFileBridgeRequest(
        val id: Int,
        val action: String,
        val fileName: String,
        val content: String,
        val replyProxy: JavaScriptReplyProxy,
        val createdAtElapsedRealtime: Long
    )

    private lateinit var container: FrameLayout
    private lateinit var webView: WebView
    private var customView: View? = null
    private var customViewCallback: WebChromeClient.CustomViewCallback? = null
    private var currentPageUrl: String = LAUNCHER_URL
    private var lastBackPressTime = 0L
    private var exitDialog: AlertDialog? = null
    private var externalNavigationDialog: AlertDialog? = null
    private val pendingExternalPosts = ConcurrentHashMap<String, PendingPostRequest>()
    private val postBridgeServerLock = Any()
    private val fileBridgeLock = Any()
    private var pendingFileBridgeRequest: PendingFileBridgeRequest? = null

    @Volatile
    private var postBridgeServer: ServerSocket? = null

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

            // Expose the bridges only to the bundled game's exact HTTPS origin.
            // Subframes are rejected again in the callback as a defense in depth.
            if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
                WebViewCompat.addWebMessageListener(
                    this,
                    POST_BRIDGE_JS_OBJECT,
                    setOf(ASSET_ORIGIN)
                ) { _, message, sourceOrigin, isMainFrame, _ ->
                    if (isMainFrame && isTrustedAssetOrigin(sourceOrigin)) {
                        val payload = message.data
                        runOnUiThread { handlePostBridgeMessage(payload) }
                    } else {
                        Log.w(TAG, "Ignored POST bridge message from $sourceOrigin (mainFrame=$isMainFrame)")
                    }
                }

                WebViewCompat.addWebMessageListener(
                    this,
                    FILE_BRIDGE_JS_OBJECT,
                    setOf(ASSET_ORIGIN)
                ) { _, message, sourceOrigin, isMainFrame, replyProxy ->
                    if (isMainFrame && isTrustedAssetOrigin(sourceOrigin)) {
                        val payload = message.data
                        runOnUiThread { handleFileBridgeMessage(payload, replyProxy) }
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
                    if (isTrustedAssetUrl(uri)) return false

                    showExternalNavigationConfirmation(uri)
                    // Cancel the WebView navigation until the user explicitly approves it.
                    return true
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

    private fun isManagerPage(url: String?): Boolean {
        if (url.isNullOrBlank()) return false
        return try {
            val uri = Uri.parse(url)
            val path = uri.path.orEmpty()
            uri.host == ASSET_DOMAIN &&
                (path == "/assets/manager.html" || path.endsWith("/manager.html"))
        } catch (_: Exception) {
            url.contains("manager.html", ignoreCase = true)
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
            isLauncherPage(url) || isManagerPage(url) -> ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
            else -> ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        }
    }

    private fun returnToLauncher() {
        lastBackPressTime = 0L
        currentPageUrl = LAUNCHER_RETURN_URL
        applyPageOrientation(LAUNCHER_RETURN_URL)
        webView.loadUrl(LAUNCHER_RETURN_URL)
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

    private fun showManagerExitConfirmationDialog() {
        exitDialog?.dismiss()
        exitDialog = AlertDialog.Builder(this)
            .setTitle(getString(R.string.exit_confirm_title))
            .setMessage(getString(R.string.manager_exit_confirm_message))
            .setPositiveButton(getString(R.string.return_to_launcher)) { _, _ -> returnToLauncher() }
            .setNegativeButton(getString(R.string.exit_app)) { _, _ -> finish() }
            .setOnCancelListener { lastBackPressTime = 0L }
            .create()
        exitDialog?.show()
    }

    private fun showLauncherExitConfirmationDialog() {
        exitDialog?.dismiss()
        exitDialog = AlertDialog.Builder(this)
            .setTitle(getString(R.string.exit_confirm_title))
            .setMessage(getString(R.string.launcher_exit_confirm_message))
            .setPositiveButton(getString(R.string.exit_app)) { _, _ -> finish() }
            .setNegativeButton(android.R.string.cancel, null)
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

    private fun isTrustedAssetUrl(uri: Uri): Boolean {
        return uri.scheme?.equals("https", ignoreCase = true) == true &&
            uri.host?.equals(ASSET_DOMAIN, ignoreCase = true) == true &&
            (uri.port == -1 || uri.port == 443) &&
            uri.userInfo == null
    }

    private fun showExternalNavigationConfirmation(uri: Uri) {
        // Avoid stacking dialogs if a page emits several navigation requests at once.
        if (externalNavigationDialog?.isShowing == true) return

        val dialog = AlertDialog.Builder(this)
            .setTitle(getString(R.string.external_navigation_title))
            .setMessage(getString(R.string.external_navigation_message) + "\n" + uri.toString())
            .setPositiveButton(getString(R.string.external_navigation_allow)) { _, _ ->
                openExternalLink(uri)
            }
            .setNegativeButton(getString(R.string.external_navigation_cancel), null)
            .create()

        externalNavigationDialog = dialog
        dialog.setOnDismissListener {
            if (externalNavigationDialog === dialog) {
                externalNavigationDialog = null
            }
        }
        dialog.show()
    }

    private fun openExternalLink(uri: Uri) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
        } catch (error: Exception) {
            Log.w(TAG, "No external activity can open $uri", error)
            Toast.makeText(
                this,
                getString(R.string.external_navigation_unavailable),
                Toast.LENGTH_LONG
            ).show()
        }
    }

    private fun isTrustedAssetOrigin(uri: Uri): Boolean {
        return uri.scheme?.equals("https", ignoreCase = true) == true &&
            uri.host?.equals(ASSET_DOMAIN, ignoreCase = true) == true &&
            (uri.port == -1 || uri.port == 443) &&
            uri.userInfo == null
    }

    private fun handlePostBridgeMessage(rawMessage: String?) {
        if (rawMessage.isNullOrBlank() || rawMessage.toByteArray(StandardCharsets.UTF_8).size > MAX_POST_BRIDGE_MESSAGE_BYTES) {
            showPostBridgeError(getString(R.string.external_post_invalid_message))
            return
        }

        try {
            val payload = JSONObject(rawMessage)
            val targetUrl = payload.optString("url").trim()
            val method = payload.optString("method", "POST").uppercase(Locale.ROOT)
            if (method != "POST") {
                throw IllegalArgumentException("Only POST requests are supported")
            }
            if (targetUrl.isBlank() || targetUrl.length > MAX_EXTERNAL_URL_LENGTH) {
                throw IllegalArgumentException("Invalid target URL")
            }

            val targetUri = Uri.parse(targetUrl)
            val scheme = targetUri.scheme?.lowercase(Locale.ROOT)
            if (!targetUri.isHierarchical || scheme !in setOf("http", "https") ||
                targetUri.host.isNullOrBlank() || targetUri.userInfo != null ||
                targetUri.host.equals(ASSET_DOMAIN, ignoreCase = true)
            ) {
                throw IllegalArgumentException("POST target must be an external HTTP(S) URL")
            }

            val data = payload.optJSONObject("data")
                ?: throw IllegalArgumentException("POST data must be a JSON object")
            val fields = mutableListOf<Pair<String, String>>()
            val keys = data.keys()
            var totalFieldBytes = 0
            while (keys.hasNext()) {
                val key = keys.next()
                if (key.isBlank() || key.length > MAX_POST_FIELD_NAME_LENGTH || fields.size >= MAX_POST_FIELD_COUNT) {
                    throw IllegalArgumentException("Invalid POST field name or too many fields")
                }

                val rawValue = data.get(key)
                val value = when (rawValue) {
                    JSONObject.NULL -> ""
                    is String, is Number, is Boolean -> rawValue.toString()
                    else -> throw IllegalArgumentException("POST field values must be strings, numbers, booleans, or null")
                }
                if (value.length > MAX_POST_FIELD_VALUE_LENGTH) {
                    throw IllegalArgumentException("POST field value is too long")
                }
                totalFieldBytes += key.toByteArray(StandardCharsets.UTF_8).size
                totalFieldBytes += value.toByteArray(StandardCharsets.UTF_8).size
                if (totalFieldBytes > MAX_POST_BODY_BYTES) {
                    throw IllegalArgumentException("POST data is too large")
                }
                fields += key to value
            }

            showExternalPostConfirmation(targetUri, fields)
        } catch (error: Exception) {
            Log.w(TAG, "Rejected POST bridge message", error)
            showPostBridgeError(getString(R.string.external_post_invalid_message))
        }
    }

    private fun showExternalPostConfirmation(uri: Uri, fields: List<Pair<String, String>>) {
        // Use the same confirmation surface as ordinary external page navigations.
        if (externalNavigationDialog?.isShowing == true) return

        val message = getString(R.string.external_post_navigation_message) + "\n" + uri.toString()
        val dialog = AlertDialog.Builder(this)
            .setTitle(getString(R.string.external_navigation_title))
            .setMessage(message)
            .setPositiveButton(getString(R.string.external_navigation_allow)) { _, _ ->
                openExternalPost(uri, fields)
            }
            .setNegativeButton(getString(R.string.external_navigation_cancel), null)
            .create()

        externalNavigationDialog = dialog
        dialog.setOnDismissListener {
            if (externalNavigationDialog === dialog) {
                externalNavigationDialog = null
            }
        }
        dialog.show()
    }

    private fun openExternalPost(uri: Uri, fields: List<Pair<String, String>>) {
        var token: String? = null
        try {
            cleanupExpiredPostRequests()
            if (pendingExternalPosts.size >= MAX_PENDING_POST_REQUESTS) {
                throw IllegalStateException("Too many pending POST requests")
            }

            val port = ensurePostBridgeServer()
            token = UUID.randomUUID().toString().replace("-", "")
            pendingExternalPosts[token] = PendingPostRequest(
                targetUri = uri,
                fields = fields,
                createdAtElapsedRealtime = SystemClock.elapsedRealtime()
            )

            val bridgeUri = Uri.parse("http://127.0.0.1:$port/post/$token")
            startActivity(Intent(Intent.ACTION_VIEW, bridgeUri))
        } catch (error: Exception) {
            token?.let { pendingExternalPosts.remove(it) }
            Log.w(TAG, "Unable to launch external POST bridge for $uri", error)
            showPostBridgeError(getString(R.string.external_navigation_unavailable))
        }
    }

    private fun ensurePostBridgeServer(): Int {
        synchronized(postBridgeServerLock) {
            val current = postBridgeServer
            if (current != null && !current.isClosed) return current.localPort

            val server = ServerSocket()
            server.reuseAddress = true
            server.bind(InetSocketAddress(InetAddress.getByName(LOOPBACK_ADDRESS), 0))
            postBridgeServer = server

            Thread({
                while (!server.isClosed) {
                    try {
                        val client = server.accept()
                        Thread({ handlePostBridgeClient(client) }, "RequestBridgeClient").apply {
                            isDaemon = true
                            start()
                        }
                    } catch (error: SocketException) {
                        if (!server.isClosed) Log.w(TAG, "POST bridge server socket error", error)
                        break
                    } catch (error: Exception) {
                        if (!server.isClosed) Log.w(TAG, "POST bridge server error", error)
                    }
                }
            }, "RequestBridgeServer").apply {
                isDaemon = true
                start()
            }

            return server.localPort
        }
    }

    private fun handlePostBridgeClient(socket: Socket) {
        socket.use { client ->
            try {
                client.soTimeout = POST_BRIDGE_SOCKET_TIMEOUT_MS
                val reader = BufferedReader(
                    InputStreamReader(client.getInputStream(), StandardCharsets.ISO_8859_1)
                )
                val requestLine = reader.readLine() ?: return
                var headerBytes = requestLine.length
                var headerLine = reader.readLine()
                while (!headerLine.isNullOrEmpty()) {
                    headerBytes += headerLine.length
                    if (headerBytes > MAX_POST_BRIDGE_HEADER_BYTES) {
                        writePostBridgeResponse(client, "431 Request Header Fields Too Large", errorPageHtml())
                        return
                    }
                    headerLine = reader.readLine()
                }

                val requestParts = requestLine.split(' ', limit = 3)
                val method = requestParts.getOrNull(0).orEmpty()
                val path = requestParts.getOrNull(1).orEmpty().substringBefore('?')
                val token = POST_BRIDGE_PATH_REGEX.matchEntire(path)?.groupValues?.get(1)
                val pending = if (method == "GET" && token != null) {
                    pendingExternalPosts.remove(token)
                } else {
                    null
                }

                if (pending == null ||
                    SystemClock.elapsedRealtime() - pending.createdAtElapsedRealtime > POST_BRIDGE_TOKEN_TTL_MS
                ) {
                    writePostBridgeResponse(client, "404 Not Found", errorPageHtml())
                    return
                }

                writePostBridgeResponse(client, "200 OK", buildPostFormHtml(pending))
            } catch (error: Exception) {
                Log.w(TAG, "Failed to handle POST bridge request", error)
                try {
                    writePostBridgeResponse(client, "500 Internal Server Error", errorPageHtml())
                } catch (_: Exception) {
                    // The client may already have disconnected.
                }
            }
        }
    }

    private fun buildPostFormHtml(pending: PendingPostRequest): String = buildString {
        append("<!doctype html><html><head><meta charset=\"utf-8\">")
        append("<meta name=\"referrer\" content=\"no-referrer\">")
        append("<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">")
        append("<title>Opening external page</title>")
        append("<style>body{font-family:sans-serif;padding:24px;line-height:1.5}button{padding:10px 18px}</style>")
        append("</head><body><p>")
        append(escapeHtmlAttribute(getString(R.string.external_post_submitting_message)))
        append("</p>")
        append("<form id=\"postForm\" method=\"POST\" accept-charset=\"UTF-8\" action=\"")
        append(escapeHtmlAttribute(pending.targetUri.toString()))
        append("\">")
        for ((name, value) in pending.fields) {
            append("<input type=\"hidden\" name=\"")
            append(escapeHtmlAttribute(name))
            append("\" value=\"")
            append(escapeHtmlAttribute(value))
            append("\">")
        }
        append("<noscript><button type=\"submit\">继续</button></noscript>")
        append("</form><script>document.getElementById('postForm').submit();</script>")
        append("</body></html>")
    }

    private fun errorPageHtml(): String =
        "<!doctype html><html><head><meta charset=\"utf-8\"><meta name=\"referrer\" content=\"no-referrer\"></head>" +
            "<body><p>此跳转链接已失效或已使用，请返回游戏重试。</p></body></html>"

    private fun escapeHtmlAttribute(value: String): String = value
        .replace("&", "&amp;")
        .replace("\"", "&quot;")
        .replace("'", "&#39;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")

    private fun writePostBridgeResponse(socket: Socket, status: String, html: String) {
        val body = html.toByteArray(StandardCharsets.UTF_8)
        val headers = buildString {
            append("HTTP/1.1 ").append(status).append("\r\n")
            append("Content-Type: text/html; charset=utf-8\r\n")
            append("Content-Length: ").append(body.size).append("\r\n")
            append("Cache-Control: no-store, no-cache, must-revalidate\r\n")
            append("Pragma: no-cache\r\n")
            append("X-Content-Type-Options: nosniff\r\n")
            append("Connection: close\r\n\r\n")
        }.toByteArray(StandardCharsets.US_ASCII)
        socket.getOutputStream().apply {
            write(headers)
            write(body)
            flush()
        }
    }

    private fun cleanupExpiredPostRequests() {
        val now = SystemClock.elapsedRealtime()
        val iterator = pendingExternalPosts.entries.iterator()
        while (iterator.hasNext()) {
            val entry = iterator.next()
            if (now - entry.value.createdAtElapsedRealtime > POST_BRIDGE_TOKEN_TTL_MS) {
                pendingExternalPosts.remove(entry.key, entry.value)
            }
        }
    }

    private fun showPostBridgeError(message: String) {
        Toast.makeText(this, message, Toast.LENGTH_LONG).show()
    }

    private fun handleFileBridgeMessage(rawMessage: String?, replyProxy: JavaScriptReplyProxy) {
        var id = 0
        if (rawMessage.isNullOrBlank() ||
            rawMessage.toByteArray(StandardCharsets.UTF_8).size > MAX_FILE_BRIDGE_MESSAGE_BYTES
        ) {
            replyFileBridge(replyProxy, 0, error = "Invalid FileBridge message")
            return
        }

        try {
            val payload = JSONObject(rawMessage)
            if (payload.optString("bridge") != FILE_BRIDGE_JS_OBJECT) {
                throw IllegalArgumentException("Invalid bridge name")
            }
            id = payload.optInt("id", 0)
            if (id <= 0) throw IllegalArgumentException("Invalid request id")

            when (payload.optString("action")) {
                FILE_BRIDGE_ACTION_IMPORT -> startFileBridgeImport(id, replyProxy)
                FILE_BRIDGE_ACTION_EXPORT -> startFileBridgeExport(
                    id,
                    payload.optString("fileName"),
                    payload.optString("content"),
                    replyProxy
                )
                else -> throw IllegalArgumentException("Unsupported FileBridge action")
            }
        } catch (error: Exception) {
            Log.w(TAG, "Rejected FileBridge message", error)
            replyFileBridge(replyProxy, id, error = "Invalid FileBridge request")
        }
    }

    private fun startFileBridgeImport(id: Int, replyProxy: JavaScriptReplyProxy) {
        val request = PendingFileBridgeRequest(
            id = id,
            action = FILE_BRIDGE_ACTION_IMPORT,
            fileName = "",
            content = "",
            replyProxy = replyProxy,
            createdAtElapsedRealtime = SystemClock.elapsedRealtime()
        )
        if (!setPendingFileBridgeRequest(request)) {
            replyFileBridge(replyProxy, id, error = "Another file operation is in progress")
            return
        }

        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            type = "*/*"
            addCategory(Intent.CATEGORY_OPENABLE)
            putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("application/json", "text/plain"))
            putExtra(Intent.EXTRA_TITLE, "novelgame-backup.json")
        }
        try {
            startActivityForResult(intent, FILE_BRIDGE_IMPORT_REQUEST_CODE)
        } catch (error: Exception) {
            clearPendingFileBridgeRequest()
            Log.w(TAG, "Unable to open backup file picker", error)
            replyFileBridge(replyProxy, id, error = "Unable to open file picker")
        }
    }

    private fun startFileBridgeExport(
        id: Int,
        fileName: String,
        content: String,
        replyProxy: JavaScriptReplyProxy
    ) {
        if (content.toByteArray(StandardCharsets.UTF_8).size > MAX_FILE_BRIDGE_EXPORT_BYTES) {
            replyFileBridge(replyProxy, id, error = "Backup file is too large")
            return
        }

        val safeName = sanitizeFileBridgeName(fileName)
        val request = PendingFileBridgeRequest(
            id = id,
            action = FILE_BRIDGE_ACTION_EXPORT,
            fileName = safeName,
            content = content,
            replyProxy = replyProxy,
            createdAtElapsedRealtime = SystemClock.elapsedRealtime()
        )
        if (!setPendingFileBridgeRequest(request)) {
            replyFileBridge(replyProxy, id, error = "Another file operation is in progress")
            return
        }

        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            type = "application/json"
            addCategory(Intent.CATEGORY_OPENABLE)
            putExtra(Intent.EXTRA_TITLE, safeName)
        }
        try {
            startActivityForResult(intent, FILE_BRIDGE_EXPORT_REQUEST_CODE)
        } catch (error: Exception) {
            clearPendingFileBridgeRequest()
            Log.w(TAG, "Unable to open backup file saver", error)
            replyFileBridge(replyProxy, id, error = "Unable to open file saver")
        }
    }

    private fun readFileBridgeText(uri: Uri): String {
        contentResolver.openInputStream(uri).use { input ->
            if (input == null) throw IOException("Unable to open input stream")
            val buffer = ByteArray(8192)
            val output = ByteArrayOutputStream()
            var total = 0
            while (true) {
                val read = input.read(buffer)
                if (read < 0) break
                total += read
                if (total > MAX_FILE_BRIDGE_IMPORT_BYTES) throw IOException("Backup file is too large")
                output.write(buffer, 0, read)
            }
            return String(output.toByteArray(), StandardCharsets.UTF_8)
        }
    }

    private fun writeFileBridgeText(uri: Uri, content: String) {
        contentResolver.openOutputStream(uri).use { output ->
            if (output == null) throw IOException("Unable to open output stream")
            output.write(content.toByteArray(StandardCharsets.UTF_8))
            output.flush()
        }
    }

    private fun setPendingFileBridgeRequest(request: PendingFileBridgeRequest): Boolean =
        synchronized(fileBridgeLock) {
            val current = pendingFileBridgeRequest
            if (current != null &&
                SystemClock.elapsedRealtime() - current.createdAtElapsedRealtime <= FILE_BRIDGE_REQUEST_TTL_MS
            ) {
                false
            } else {
                pendingFileBridgeRequest = request
                true
            }
        }

    private fun takePendingFileBridgeRequest(): PendingFileBridgeRequest? =
        synchronized(fileBridgeLock) {
            val request = pendingFileBridgeRequest
            pendingFileBridgeRequest = null
            request
        }

    private fun clearPendingFileBridgeRequest() {
        synchronized(fileBridgeLock) { pendingFileBridgeRequest = null }
    }

    private fun sanitizeFileBridgeName(name: String): String {
        val cleaned = name.trim()
            .replace(Regex("[\\\\/:*?\"<>|\\r\\n\\t]"), "_")
            .take(120)
        return cleaned.ifEmpty { "novelgame-backup.json" }
    }

    private fun replyFileBridge(
        replyProxy: JavaScriptReplyProxy,
        id: Int,
        content: String? = null,
        cancelled: Boolean = false,
        error: String? = null
    ) {
        val reply = JSONObject().apply {
            put("bridge", FILE_BRIDGE_JS_OBJECT)
            put("id", id)
            put("ok", !cancelled && error == null)
            if (cancelled) put("cancelled", true)
            if (error != null) put("error", error)
            if (content != null) put("content", content)
        }
        try {
            replyProxy.postMessage(reply.toString())
        } catch (error: Exception) {
            Log.w(TAG, "Failed to reply to FileBridge", error)
        }
    }

    private fun recoverFromRendererExit(oldWebView: WebView) {
        val restoreUrl = oldWebView.url ?: currentPageUrl
        clearPendingFileBridgeRequest()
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

        val currentUrl = currentWebViewUrl()
        if (isGamePage(currentUrl) || isLauncherPage(currentUrl) || isManagerPage(currentUrl)) {
            val now = SystemClock.elapsedRealtime()
            if (now - lastBackPressTime <= BACK_PRESS_CONFIRM_WINDOW_MS) {
                lastBackPressTime = 0L
                when {
                    isGamePage(currentUrl) -> showExitConfirmationDialog()
                    isManagerPage(currentUrl) -> showManagerExitConfirmationDialog()
                    else -> showLauncherExitConfirmationDialog()
                }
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

    @Deprecated("Deprecated in Android API; kept for the system file picker")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != FILE_BRIDGE_IMPORT_REQUEST_CODE &&
            requestCode != FILE_BRIDGE_EXPORT_REQUEST_CODE
        ) return

        val request = takePendingFileBridgeRequest() ?: return
        val uri = if (resultCode == Activity.RESULT_OK) data?.data else null
        if (uri == null) {
            replyFileBridge(request.replyProxy, request.id, cancelled = true)
            return
        }

        when (requestCode) {
            FILE_BRIDGE_IMPORT_REQUEST_CODE -> try {
                val text = readFileBridgeText(uri)
                replyFileBridge(request.replyProxy, request.id, content = text)
            } catch (error: Exception) {
                Log.w(TAG, "Failed to read imported backup", error)
                replyFileBridge(request.replyProxy, request.id, error = "Unable to read file")
            }
            FILE_BRIDGE_EXPORT_REQUEST_CODE -> try {
                writeFileBridgeText(uri, request.content)
                replyFileBridge(request.replyProxy, request.id)
            } catch (error: Exception) {
                Log.w(TAG, "Failed to write exported backup", error)
                replyFileBridge(request.replyProxy, request.id, error = "Unable to write file")
            }
        }
    }

    override fun onDestroy() {
        exitDialog?.dismiss()
        exitDialog = null
        externalNavigationDialog?.dismiss()
        externalNavigationDialog = null
        pendingExternalPosts.clear()
        clearPendingFileBridgeRequest()
        synchronized(postBridgeServerLock) {
            try {
                postBridgeServer?.close()
            } catch (_: Exception) {
                // Ignore shutdown errors.
            }
            postBridgeServer = null
        }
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
        private const val ASSET_ORIGIN = "https://appassets.androidplatform.net"
        private const val LAUNCHER_URL = "https://appassets.androidplatform.net/assets/index.html"
        private const val LAUNCHER_RETURN_URL = LAUNCHER_URL + "?from_back=yes"
        private const val POST_BRIDGE_JS_OBJECT = "RequestBridge"
        private const val LOOPBACK_ADDRESS = "127.0.0.1"
        private const val MAX_POST_BRIDGE_MESSAGE_BYTES = 64 * 1024
        private const val MAX_EXTERNAL_URL_LENGTH = 4096
        private const val MAX_POST_FIELD_COUNT = 100
        private const val MAX_POST_FIELD_NAME_LENGTH = 512
        private const val MAX_POST_FIELD_VALUE_LENGTH = 8192
        private const val MAX_POST_BODY_BYTES = 48 * 1024
        private const val MAX_PENDING_POST_REQUESTS = 32
        private const val MAX_POST_BRIDGE_HEADER_BYTES = 16 * 1024
        private const val POST_BRIDGE_SOCKET_TIMEOUT_MS = 5000
        private const val POST_BRIDGE_TOKEN_TTL_MS = 2 * 60 * 1000L
        private val POST_BRIDGE_PATH_REGEX = Regex("^/post/([0-9a-f]{32})$")
        private const val FILE_BRIDGE_JS_OBJECT = "FileBridge"
        private const val FILE_BRIDGE_ACTION_IMPORT = "import"
        private const val FILE_BRIDGE_ACTION_EXPORT = "export"
        private const val FILE_BRIDGE_IMPORT_REQUEST_CODE = 4301
        private const val FILE_BRIDGE_EXPORT_REQUEST_CODE = 4302
        private const val MAX_FILE_BRIDGE_MESSAGE_BYTES = 6 * 1024 * 1024
        private const val MAX_FILE_BRIDGE_IMPORT_BYTES = 4 * 1024 * 1024
        private const val MAX_FILE_BRIDGE_EXPORT_BYTES = 4 * 1024 * 1024
        private const val FILE_BRIDGE_REQUEST_TTL_MS = 5 * 60 * 1000L
        private const val BACK_PRESS_CONFIRM_WINDOW_MS = 2500L
    }
}
