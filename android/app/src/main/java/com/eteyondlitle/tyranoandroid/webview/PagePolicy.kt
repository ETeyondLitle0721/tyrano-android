package com.eteyondlitle.tyranoandroid.webview

import android.net.Uri

/** URL classification and launch URLs for the bundled TyranoScript pages. */
internal object PagePolicy {
    const val ASSET_DOMAIN = "appassets.androidplatform.net"
    const val ASSET_ORIGIN = "https://appassets.androidplatform.net"
    const val LAUNCHER_URL = "$ASSET_ORIGIN/assets/index.html"
    const val LAUNCHER_RETURN_URL = "$LAUNCHER_URL?from_back=yes"

    fun isGamePage(url: String?): Boolean = isAssetPage(url, "game.html")

    fun isLauncherPage(url: String?): Boolean = isAssetPage(url, "index.html")

    fun isManagerPage(url: String?): Boolean = isAssetPage(url, "manager.html")

    private fun isAssetPage(url: String?, fileName: String): Boolean {
        if (url.isNullOrBlank()) return false
        return try {
            val uri = Uri.parse(url)
            val path = uri.path.orEmpty()
            uri.host == ASSET_DOMAIN &&
                (path == "/assets/$fileName" || path.endsWith("/$fileName"))
        } catch (_: Exception) {
            url.contains(fileName, ignoreCase = true)
        }
    }
}
