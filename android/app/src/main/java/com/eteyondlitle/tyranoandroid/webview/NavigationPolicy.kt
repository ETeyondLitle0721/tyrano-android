package com.eteyondlitle.tyranoandroid.webview

import android.net.Uri

/** Trust boundary for bundled WebView content and navigation requests. */
internal object NavigationPolicy {
    fun isTrustedAssetUrl(uri: Uri): Boolean =
        uri.scheme.equals("https", ignoreCase = true) &&
            uri.host.equals(PagePolicy.ASSET_DOMAIN, ignoreCase = true) &&
            (uri.port == -1 || uri.port == 443) &&
            uri.userInfo == null

    fun isTrustedAssetOrigin(uri: Uri): Boolean = isTrustedAssetUrl(uri)
}
