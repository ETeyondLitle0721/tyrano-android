package com.eteyondlitle.tyranoandroid.bridge

import android.net.Uri
import android.util.Log
import org.json.JSONObject
import java.nio.charset.StandardCharsets
import java.util.Locale

/** Validates JS POST-bridge messages and delegates the approved handoff to the loopback server. */
internal class RequestBridgeController(
    private val localServer: LocalPostBridgeServer
) {
    fun handleMessage(
        rawMessage: String?,
        onConfirmationRequested: (Uri, List<Pair<String, String>>) -> Unit,
        onRejected: () -> Unit
    ) {
        if (rawMessage.isNullOrBlank() ||
            rawMessage.toByteArray(StandardCharsets.UTF_8).size > MAX_MESSAGE_BYTES
        ) {
            onRejected()
            return
        }

        try {
            val payload = JSONObject(rawMessage)
            val targetUrl = payload.optString("url").trim()
            val method = payload.optString("method", "POST").uppercase(Locale.ROOT)
            if (method != "POST") throw IllegalArgumentException("Only POST requests are supported")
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
                if (key.isBlank() || key.length > MAX_FIELD_NAME_LENGTH || fields.size >= MAX_FIELD_COUNT) {
                    throw IllegalArgumentException("Invalid POST field name or too many fields")
                }

                val rawValue = data.get(key)
                val value = when (rawValue) {
                    JSONObject.NULL -> ""
                    is String, is Number, is Boolean -> rawValue.toString()
                    else -> throw IllegalArgumentException(
                        "POST field values must be strings, numbers, booleans, or null"
                    )
                }
                if (value.length > MAX_FIELD_VALUE_LENGTH) {
                    throw IllegalArgumentException("POST field value is too long")
                }
                totalFieldBytes += key.toByteArray(StandardCharsets.UTF_8).size
                totalFieldBytes += value.toByteArray(StandardCharsets.UTF_8).size
                if (totalFieldBytes > MAX_POST_BODY_BYTES) {
                    throw IllegalArgumentException("POST data is too large")
                }
                fields += key to value
            }

            onConfirmationRequested(targetUri, fields)
        } catch (error: Exception) {
            Log.w(TAG, "Rejected POST bridge message", error)
            onRejected()
        }
    }

    fun createBridgeUri(targetUri: Uri, fields: List<Pair<String, String>>): Uri =
        localServer.createBridgeUri(targetUri, fields)

    fun close() = localServer.close()

    private companion object {
        const val TAG = "TyranoAndroid"
        const val ASSET_DOMAIN = "appassets.androidplatform.net"
        const val MAX_MESSAGE_BYTES = 64 * 1024
        const val MAX_EXTERNAL_URL_LENGTH = 4096
        const val MAX_FIELD_COUNT = 100
        const val MAX_FIELD_NAME_LENGTH = 512
        const val MAX_FIELD_VALUE_LENGTH = 8192
        const val MAX_POST_BODY_BYTES = 48 * 1024
    }
}
