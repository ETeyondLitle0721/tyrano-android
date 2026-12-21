package com.eteyondlitle.tyranoandroid.bridge

import android.net.Uri
import android.os.SystemClock
import android.util.Log
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketException
import java.nio.charset.StandardCharsets
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/** Loopback-only, one-time-token HTTP handoff used to submit external POST forms. */
internal class LocalPostBridgeServer(
    private val submittingMessage: String
) : AutoCloseable {
    private data class PendingPostRequest(
        val targetUri: Uri,
        val fields: List<Pair<String, String>>,
        val createdAtElapsedRealtime: Long
    )

    private val pendingRequests = ConcurrentHashMap<String, PendingPostRequest>()
    private val serverLock = Any()

    @Volatile
    private var serverSocket: ServerSocket? = null

    fun createBridgeUri(targetUri: Uri, fields: List<Pair<String, String>>): Uri {
        cleanupExpiredRequests()
        if (pendingRequests.size >= MAX_PENDING_REQUESTS) {
            throw IllegalStateException("Too many pending POST requests")
        }

        val port = ensureServer()
        val token = UUID.randomUUID().toString().replace("-", "")
        pendingRequests[token] = PendingPostRequest(
            targetUri = targetUri,
            fields = fields,
            createdAtElapsedRealtime = SystemClock.elapsedRealtime()
        )
        return Uri.parse("http://$LOOPBACK_ADDRESS:$port/post/$token")
    }

    private fun ensureServer(): Int = synchronized(serverLock) {
        val current = serverSocket
        if (current != null && !current.isClosed) return@synchronized current.localPort

        val server = ServerSocket()
        server.reuseAddress = true
        server.bind(InetSocketAddress(InetAddress.getByName(LOOPBACK_ADDRESS), 0))
        serverSocket = server

        Thread({
            while (!server.isClosed) {
                try {
                    val client = server.accept()
                    Thread({ handleClient(client) }, "RequestBridgeClient").apply {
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

        server.localPort
    }

    private fun handleClient(socket: Socket) {
        socket.use { client ->
            try {
                client.soTimeout = SOCKET_TIMEOUT_MS
                val reader = BufferedReader(
                    InputStreamReader(client.getInputStream(), StandardCharsets.ISO_8859_1)
                )
                val requestLine = reader.readLine() ?: return
                var headerBytes = requestLine.length
                var headerLine = reader.readLine()
                while (!headerLine.isNullOrEmpty()) {
                    headerBytes += headerLine.length
                    if (headerBytes > MAX_HEADER_BYTES) {
                        writeResponse(
                            client,
                            "431 Request Header Fields Too Large",
                            errorPageHtml()
                        )
                        return
                    }
                    headerLine = reader.readLine()
                }

                val requestParts = requestLine.split(' ', limit = 3)
                val method = requestParts.getOrNull(0).orEmpty()
                val path = requestParts.getOrNull(1).orEmpty().substringBefore('?')
                val token = POST_PATH_REGEX.matchEntire(path)?.groupValues?.get(1)
                val pending = if (method == "GET" && token != null) {
                    pendingRequests.remove(token)
                } else {
                    null
                }

                if (pending == null ||
                    SystemClock.elapsedRealtime() - pending.createdAtElapsedRealtime > TOKEN_TTL_MS
                ) {
                    writeResponse(client, "404 Not Found", errorPageHtml())
                    return
                }

                writeResponse(client, "200 OK", buildPostFormHtml(pending))
            } catch (error: Exception) {
                Log.w(TAG, "Failed to handle POST bridge request", error)
                try {
                    writeResponse(client, "500 Internal Server Error", errorPageHtml())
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
        append(escapeHtmlAttribute(submittingMessage))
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

    private fun writeResponse(socket: Socket, status: String, html: String) {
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

    private fun cleanupExpiredRequests() {
        val now = SystemClock.elapsedRealtime()
        val iterator = pendingRequests.entries.iterator()
        while (iterator.hasNext()) {
            val entry = iterator.next()
            if (now - entry.value.createdAtElapsedRealtime > TOKEN_TTL_MS) {
                pendingRequests.remove(entry.key, entry.value)
            }
        }
    }

    override fun close() {
        synchronized(serverLock) {
            try {
                serverSocket?.close()
            } catch (_: Exception) {
                // Ignore shutdown errors.
            }
            serverSocket = null
            pendingRequests.clear()
        }
    }

    private companion object {
        const val TAG = "TyranoAndroid"
        const val LOOPBACK_ADDRESS = "127.0.0.1"
        const val MAX_PENDING_REQUESTS = 32
        const val MAX_HEADER_BYTES = 16 * 1024
        const val SOCKET_TIMEOUT_MS = 5000
        const val TOKEN_TTL_MS = 2 * 60 * 1000L
        val POST_PATH_REGEX = Regex("^/post/([0-9a-f]{32})$")
    }
}
