package com.eteyondlitle.tyranoandroid.bridge

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.util.Log
import androidx.webkit.JavaScriptReplyProxy
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.nio.charset.StandardCharsets

/** Handles the FileBridge protocol, document-picker flow, and bounded backup-file I/O. */
internal class FileBridgeController(
    private val context: Context,
    private val launchDocumentPicker: (Intent, Int) -> Unit
) {
    private data class PendingFileBridgeRequest(
        val id: Int,
        val content: String,
        val replyProxy: JavaScriptReplyProxy,
        val createdAtElapsedRealtime: Long
    )

    private val requestLock = Any()
    private var pendingRequest: PendingFileBridgeRequest? = null

    fun handleMessage(rawMessage: String?, replyProxy: JavaScriptReplyProxy) {
        var id = 0
        if (rawMessage.isNullOrBlank() ||
            rawMessage.toByteArray(StandardCharsets.UTF_8).size > MAX_MESSAGE_BYTES
        ) {
            replyFileBridge(replyProxy, 0, error = "Invalid FileBridge message")
            return
        }

        try {
            val payload = JSONObject(rawMessage)
            if (payload.optString("bridge") != BRIDGE_JS_OBJECT) {
                throw IllegalArgumentException("Invalid bridge name")
            }
            id = payload.optInt("id", 0)
            if (id <= 0) throw IllegalArgumentException("Invalid request id")

            when (payload.optString("action")) {
                ACTION_IMPORT -> startImport(id, replyProxy)
                ACTION_EXPORT -> startExport(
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

    /** Returns true when the result code belongs to this bridge. */
    fun handleActivityResult(requestCode: Int, resultCode: Int, data: Intent?): Boolean {
        if (requestCode != IMPORT_REQUEST_CODE && requestCode != EXPORT_REQUEST_CODE) {
            return false
        }

        val request = takePendingRequest() ?: return true
        val uri = if (resultCode == Activity.RESULT_OK) data?.data else null
        if (uri == null) {
            replyFileBridge(request.replyProxy, request.id, cancelled = true)
            return true
        }

        when (requestCode) {
            IMPORT_REQUEST_CODE -> try {
                val text = readText(uri)
                replyFileBridge(request.replyProxy, request.id, content = text)
            } catch (error: Exception) {
                Log.w(TAG, "Failed to read imported backup", error)
                replyFileBridge(request.replyProxy, request.id, error = "Unable to read file")
            }
            EXPORT_REQUEST_CODE -> try {
                writeText(uri, request.content)
                replyFileBridge(request.replyProxy, request.id)
            } catch (error: Exception) {
                Log.w(TAG, "Failed to write exported backup", error)
                replyFileBridge(request.replyProxy, request.id, error = "Unable to write file")
            }
        }
        return true
    }

    fun clearPendingRequest() {
        synchronized(requestLock) { pendingRequest = null }
    }

    private fun startImport(id: Int, replyProxy: JavaScriptReplyProxy) {
        val request = PendingFileBridgeRequest(
            id = id,
            content = "",
            replyProxy = replyProxy,
            createdAtElapsedRealtime = android.os.SystemClock.elapsedRealtime()
        )
        if (!setPendingRequest(request)) {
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
            launchDocumentPicker(intent, IMPORT_REQUEST_CODE)
        } catch (error: Exception) {
            clearPendingRequest()
            Log.w(TAG, "Unable to open backup file picker", error)
            replyFileBridge(replyProxy, id, error = "Unable to open file picker")
        }
    }

    private fun startExport(
        id: Int,
        fileName: String,
        content: String,
        replyProxy: JavaScriptReplyProxy
    ) {
        if (content.toByteArray(StandardCharsets.UTF_8).size > MAX_EXPORT_BYTES) {
            replyFileBridge(replyProxy, id, error = "Backup file is too large")
            return
        }

        val safeName = sanitizeFileName(fileName)
        val request = PendingFileBridgeRequest(
            id = id,
            content = content,
            replyProxy = replyProxy,
            createdAtElapsedRealtime = android.os.SystemClock.elapsedRealtime()
        )
        if (!setPendingRequest(request)) {
            replyFileBridge(replyProxy, id, error = "Another file operation is in progress")
            return
        }

        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            type = "application/json"
            addCategory(Intent.CATEGORY_OPENABLE)
            putExtra(Intent.EXTRA_TITLE, safeName)
        }
        try {
            launchDocumentPicker(intent, EXPORT_REQUEST_CODE)
        } catch (error: Exception) {
            clearPendingRequest()
            Log.w(TAG, "Unable to open backup file saver", error)
            replyFileBridge(replyProxy, id, error = "Unable to open file saver")
        }
    }

    private fun readText(uri: Uri): String {
        context.contentResolver.openInputStream(uri).use { input ->
            if (input == null) throw IOException("Unable to open input stream")
            val buffer = ByteArray(8192)
            val output = ByteArrayOutputStream()
            var total = 0
            while (true) {
                val read = input.read(buffer)
                if (read < 0) break
                total += read
                if (total > MAX_IMPORT_BYTES) throw IOException("Backup file is too large")
                output.write(buffer, 0, read)
            }
            return String(output.toByteArray(), StandardCharsets.UTF_8)
        }
    }

    private fun writeText(uri: Uri, content: String) {
        context.contentResolver.openOutputStream(uri).use { output ->
            if (output == null) throw IOException("Unable to open output stream")
            output.write(content.toByteArray(StandardCharsets.UTF_8))
            output.flush()
        }
    }

    private fun setPendingRequest(request: PendingFileBridgeRequest): Boolean =
        synchronized(requestLock) {
            val current = pendingRequest
            if (current != null &&
                android.os.SystemClock.elapsedRealtime() - current.createdAtElapsedRealtime <= REQUEST_TTL_MS
            ) {
                false
            } else {
                pendingRequest = request
                true
            }
        }

    private fun takePendingRequest(): PendingFileBridgeRequest? =
        synchronized(requestLock) {
            val request = pendingRequest
            pendingRequest = null
            request
        }

    private fun sanitizeFileName(name: String): String {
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
            put("bridge", BRIDGE_JS_OBJECT)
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

    private companion object {
        const val TAG = "TyranoAndroid"
        const val BRIDGE_JS_OBJECT = "FileBridge"
        const val ACTION_IMPORT = "import"
        const val ACTION_EXPORT = "export"
        const val IMPORT_REQUEST_CODE = 4301
        const val EXPORT_REQUEST_CODE = 4302
        const val MAX_MESSAGE_BYTES = 6 * 1024 * 1024
        const val MAX_IMPORT_BYTES = 4 * 1024 * 1024
        const val MAX_EXPORT_BYTES = 4 * 1024 * 1024
        const val REQUEST_TTL_MS = 5 * 60 * 1000L
    }
}
