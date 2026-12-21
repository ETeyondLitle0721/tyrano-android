package com.eteyondlitle.tyranoandroid

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.res.Configuration
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.SystemClock
import android.util.Log
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.TextView
import android.widget.Toast
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewAssetLoader

import com.eteyondlitle.tyranoandroid.bridge.FileBridgeController
import com.eteyondlitle.tyranoandroid.bridge.LocalPostBridgeServer
import com.eteyondlitle.tyranoandroid.bridge.RequestBridgeController
import com.eteyondlitle.tyranoandroid.webview.NavigationPolicy
import com.eteyondlitle.tyranoandroid.webview.PagePolicy
import com.eteyondlitle.tyranoandroid.webview.TyranoFactory

class MainActivity : Activity() {
    private lateinit var container: FrameLayout
    private lateinit var webView: WebView
    private var customView: View? = null
    private var customViewCallback: WebChromeClient.CustomViewCallback? = null
    private var currentPageUrl: String = PagePolicy.LAUNCHER_URL
    private var lastBackPressTime = 0L
    private var exitDialog: AlertDialog? = null
    private var externalNavigationDialog: AlertDialog? = null

    private lateinit var requestBridgeController: RequestBridgeController
    private lateinit var fileBridgeController: FileBridgeController
    private var defaultStatusBarColor: Int = Color.TRANSPARENT
    private var defaultNavigationBarColor: Int = Color.TRANSPARENT

    private val assetLoader: WebViewAssetLoader by lazy {
        WebViewAssetLoader.Builder()
            .setDomain(PagePolicy.ASSET_DOMAIN)
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        defaultStatusBarColor = window.statusBarColor
        defaultNavigationBarColor = window.navigationBarColor
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        requestBridgeController = RequestBridgeController(
            LocalPostBridgeServer(getString(R.string.external_post_submitting_message))
        )
        fileBridgeController = FileBridgeController(this) { intent, requestCode ->
            startActivityForResult(intent, requestCode)
        }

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
        applySystemBars(currentPageUrl)

        if (hasBundledGame()) {
            loadGamePage()
        } else {
            showMissingAssetsMessage()
        }
    }

    private fun createWebView(): WebView = TyranoFactory(
        activity = this,
        assetLoader = assetLoader,
        callbacks = TyranoFactory.Callbacks(
            onPostBridgeMessage = ::handlePostBridgeMessage,
            onFileBridgeMessage = fileBridgeController::handleMessage,
            isTrustedAssetOrigin = { uri -> NavigationPolicy.isTrustedAssetOrigin(uri) },
            isTrustedAssetUrl = { uri -> NavigationPolicy.isTrustedAssetUrl(uri) },
            onExternalNavigation = ::showExternalNavigationConfirmation,
            onPageFinished = { url ->
                currentPageUrl = url
                applyPageOrientation(url)
                applySystemBars(url)
            },
            onRendererGone = { oldWebView, detail ->
                Log.e(TAG, "WebView renderer exited (crashed=${detail.didCrash()})")
                recoverFromRendererExit(oldWebView)
                true
            },
            jsDialogTitle = ::jsDialogTitle,
            onShowCustomView = ::showCustomView,
            onHideCustomView = ::hideCustomView
        )
    ).create()

    private fun handlePostBridgeMessage(rawMessage: String?) {
        requestBridgeController.handleMessage(
            rawMessage = rawMessage,
            onConfirmationRequested = ::showExternalPostConfirmation,
            onRejected = {
                showPostBridgeError(getString(R.string.external_post_invalid_message))
            }
        )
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
        currentPageUrl = PagePolicy.LAUNCHER_URL
        webView.loadUrl(PagePolicy.LAUNCHER_URL)
    }

    private fun currentWebViewUrl(): String =
        if (::webView.isInitialized) webView.url ?: currentPageUrl else currentPageUrl

    private fun jsDialogTitle(url: String?): String =
        if (PagePolicy.isGamePage(url ?: currentWebViewUrl())) {
            getString(R.string.dialog_source_game)
        } else {
            getString(R.string.dialog_source_launcher)
        }

    private fun applyPageOrientation(url: String?) {
        requestedOrientation = when {
            PagePolicy.isGamePage(url) -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
            PagePolicy.isLauncherPage(url) || PagePolicy.isManagerPage(url) -> ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
            else -> ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        }
    }

    private fun returnToLauncher() {
        lastBackPressTime = 0L
        currentPageUrl = PagePolicy.LAUNCHER_RETURN_URL
        applyPageOrientation(PagePolicy.LAUNCHER_RETURN_URL)
        applySystemBars(PagePolicy.LAUNCHER_RETURN_URL)
        webView.loadUrl(PagePolicy.LAUNCHER_RETURN_URL)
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
        try {
            val bridgeUri = requestBridgeController.createBridgeUri(uri, fields)
            startActivity(Intent(Intent.ACTION_VIEW, bridgeUri))
        } catch (error: Exception) {
            Log.w(TAG, "Unable to launch external POST bridge for $uri", error)
            showPostBridgeError(getString(R.string.external_navigation_unavailable))
        }
    }

    private fun showPostBridgeError(message: String) {
        Toast.makeText(this, message, Toast.LENGTH_LONG).show()
    }

    private fun recoverFromRendererExit(oldWebView: WebView) {
        val restoreUrl = oldWebView.url ?: currentPageUrl
        fileBridgeController.clearPendingRequest()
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
        applySystemBars(restoreUrl)
        webView.loadUrl(restoreUrl)
    }

    private fun hideCustomView() {
        val view = customView ?: return
        container.removeView(view)
        customView = null
        customViewCallback?.onCustomViewHidden()
        customViewCallback = null
        webView.visibility = View.VISIBLE
        applySystemBars(currentWebViewUrl())
    }

    private fun applySystemBars(url: String?) {
        val controller = WindowCompat.getInsetsController(window, window.decorView)
        if (PagePolicy.isGamePage(url)) {
            WindowCompat.setDecorFitsSystemWindows(window, false)
            window.statusBarColor = Color.TRANSPARENT
            window.navigationBarColor = Color.TRANSPARENT
            // Let Android reveal the bars transiently when the user swipes from a screen edge.
            controller.systemBarsBehavior =
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            controller.hide(WindowInsetsCompat.Type.systemBars())
        } else {
            WindowCompat.setDecorFitsSystemWindows(window, true)
            window.statusBarColor = defaultStatusBarColor
            window.navigationBarColor = defaultNavigationBarColor
            controller.systemBarsBehavior =
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_BARS_BY_SWIPE
            controller.show(WindowInsetsCompat.Type.systemBars())
        }
    }

    override fun onResume() {
        super.onResume()
        applyPageOrientation(currentWebViewUrl())
        applySystemBars(currentWebViewUrl())
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        applySystemBars(currentWebViewUrl())
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) applySystemBars(currentWebViewUrl())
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
        if (PagePolicy.isGamePage(currentUrl) ||
            PagePolicy.isLauncherPage(currentUrl) ||
            PagePolicy.isManagerPage(currentUrl)
        ) {
            val now = SystemClock.elapsedRealtime()
            if (now - lastBackPressTime <= BACK_PRESS_CONFIRM_WINDOW_MS) {
                lastBackPressTime = 0L
                when {
                    PagePolicy.isGamePage(currentUrl) -> showExitConfirmationDialog()
                    PagePolicy.isManagerPage(currentUrl) -> showManagerExitConfirmationDialog()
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
        fileBridgeController.handleActivityResult(requestCode, resultCode, data)
    }

    private fun showCustomView(
        view: View,
        callback: WebChromeClient.CustomViewCallback
    ) {
        if (customView != null) {
            callback.onCustomViewHidden()
            return
        }
        customView = view
        customViewCallback = callback
        webView.visibility = View.GONE
        container.addView(
            view,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
                Gravity.CENTER
            )
        )
        applySystemBars(currentWebViewUrl())
    }

    override fun onDestroy() {
        exitDialog?.dismiss()
        exitDialog = null
        externalNavigationDialog?.dismiss()
        externalNavigationDialog = null
        fileBridgeController.clearPendingRequest()
        requestBridgeController.close()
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

    private companion object {
        const val TAG = "TyranoAndroid"
        const val BACK_PRESS_CONFIRM_WINDOW_MS = 2500L
    }
}
