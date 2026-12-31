package com.denverswift.nyquiz;

import android.content.res.AssetFileDescriptor;
import android.content.res.AssetManager;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Lightweight localhost HTTP/1.1 server serving APK assets over http://127.0.0.1:<port>
 * with full byte-range (206 Partial Content) support for reliable Android TV audio & WebView rendering.
 */
final class LocalAssetServer {
    private final AssetManager assets;
    private ServerSocket serverSocket;
    private ExecutorService pool;
    private volatile boolean running;
    private int port;

    LocalAssetServer(AssetManager assets) {
        this.assets = assets;
    }

    int start() throws IOException {
        serverSocket = new ServerSocket(0, 32, InetAddress.getByName("127.0.0.1"));
        port = serverSocket.getLocalPort();
        running = true;
        pool = Executors.newFixedThreadPool(6);
        Thread acceptThread = new Thread(new Runnable() {
            @Override
            public void run() {
                while (running) {
                    try {
                        final Socket client = serverSocket.accept();
                        pool.execute(new Runnable() {
                            @Override
                            public void run() {
                                handleClient(client);
                            }
                        });
                    } catch (IOException ignored) {
                        if (!running) break;
                    }
                }
            }
        }, "LocalAssetServer-Accept");
        acceptThread.setDaemon(true);
        acceptThread.start();
        return port;
    }

    void stop() {
        running = false;
        try {
            if (serverSocket != null) serverSocket.close();
        } catch (IOException ignored) {}
        if (pool != null) pool.shutdownNow();
    }

    private void handleClient(Socket socket) {
        try {
            socket.setSoTimeout(10000);
            BufferedReader reader = new BufferedReader(
                    new InputStreamReader(socket.getInputStream(), StandardCharsets.US_ASCII));
            String requestLine = reader.readLine();
            if (requestLine == null || requestLine.isEmpty()) return;

            String[] parts = requestLine.split(" ");
            if (parts.length < 2) return;
            String method = parts[0];
            String rawTarget = parts[1];

            String rangeHeader = null;
            String line;
            while ((line = reader.readLine()) != null && !line.isEmpty()) {
                if (line.toLowerCase(Locale.US).startsWith("range:")) {
                    rangeHeader = line.substring(6).trim();
                }
            }

            int qIdx = rawTarget.indexOf('?');
            String path = qIdx >= 0 ? rawTarget.substring(0, qIdx) : rawTarget;
            path = URLDecoder.decode(path, "UTF-8");
            if (path.startsWith("/")) path = path.substring(1);
            if (path.isEmpty()) path = "index.html";
            if (path.contains("..")) {
                writeError(socket.getOutputStream(), 403, "Forbidden");
                return;
            }

            OutputStream out = socket.getOutputStream();
            String mime = guessMime(path);
            boolean headOnly = "HEAD".equalsIgnoreCase(method);

            AssetFileDescriptor afd = null;
            try {
                afd = assets.openFd(path);
                long totalLen = afd.getLength();
                serveStream(out, afd.createInputStream(), totalLen, mime, rangeHeader, headOnly);
            } catch (IOException notUncompressed) {
                // Fallback for compressed assets (e.g. HTML/JS/CSS)
                InputStream in = null;
                try {
                    in = assets.open(path);
                    byte[] data = readAllBytes(in);
                    serveBytes(out, data, mime, rangeHeader, headOnly);
                } catch (IOException missing) {
                    writeError(out, 404, "Not Found");
                } finally {
                    if (in != null) try { in.close(); } catch (IOException ignored) {}
                }
            } finally {
                if (afd != null) try { afd.close(); } catch (IOException ignored) {}
            }
        } catch (IOException ignored) {
        } finally {
            try { socket.close(); } catch (IOException ignored) {}
        }
    }

    private void serveStream(OutputStream out, InputStream in, long totalLen, String mime, String rangeHeader, boolean headOnly) throws IOException {
        try {
            long start = 0;
            long end = totalLen - 1;
            boolean partial = false;

            if (rangeHeader != null && rangeHeader.startsWith("bytes=")) {
                String spec = rangeHeader.substring(6).split(",")[0].trim();
                int dash = spec.indexOf('-');
                if (dash >= 0) {
                    String sStart = spec.substring(0, dash).trim();
                    String sEnd = spec.substring(dash + 1).trim();
                    if (!sStart.isEmpty()) start = Long.parseLong(sStart);
                    if (!sEnd.isEmpty()) end = Long.parseLong(sEnd);
                    if (end >= totalLen) end = totalLen - 1;
                    if (start < 0 || start > end || start >= totalLen) {
                        writeError(out, 416, "Range Not Satisfiable");
                        return;
                    }
                    partial = true;
                }
            }

            long contentLen = end - start + 1;
            StringBuilder hdr = new StringBuilder();
            hdr.append(partial ? "HTTP/1.1 206 Partial Content\r\n" : "HTTP/1.1 200 OK\r\n");
            hdr.append("Content-Type: ").append(mime).append("\r\n");
            hdr.append("Accept-Ranges: bytes\r\n");
            hdr.append("Content-Length: ").append(contentLen).append("\r\n");
            if (partial) {
                hdr.append("Content-Range: bytes ").append(start).append('-').append(end).append('/').append(totalLen).append("\r\n");
            }
            hdr.append("Cache-Control: no-cache\r\n");
            hdr.append("Connection: close\r\n\r\n");
            out.write(hdr.toString().getBytes(StandardCharsets.US_ASCII));

            if (!headOnly) {
                long toSkip = start;
                while (toSkip > 0) {
                    long skipped = in.skip(toSkip);
                    if (skipped <= 0) break;
                    toSkip -= skipped;
                }
                byte[] buf = new byte[16384];
                long remaining = contentLen;
                while (remaining > 0) {
                    int n = in.read(buf, 0, (int) Math.min(buf.length, remaining));
                    if (n < 0) break;
                    out.write(buf, 0, n);
                    remaining -= n;
                }
            }
            out.flush();
        } finally {
            try { in.close(); } catch (IOException ignored) {}
        }
    }

    private void serveBytes(OutputStream out, byte[] data, String mime, String rangeHeader, boolean headOnly) throws IOException {
        long totalLen = data.length;
        int start = 0;
        int end = data.length - 1;
        boolean partial = false;

        if (rangeHeader != null && rangeHeader.startsWith("bytes=") && data.length > 0) {
            String spec = rangeHeader.substring(6).split(",")[0].trim();
            int dash = spec.indexOf('-');
            if (dash >= 0) {
                String sStart = spec.substring(0, dash).trim();
                String sEnd = spec.substring(dash + 1).trim();
                if (!sStart.isEmpty()) start = Integer.parseInt(sStart);
                if (!sEnd.isEmpty()) end = Integer.parseInt(sEnd);
                if (end >= data.length) end = data.length - 1;
                if (start < 0 || start > end) {
                    writeError(out, 416, "Range Not Satisfiable");
                    return;
                }
                partial = true;
            }
        }

        int contentLen = data.length == 0 ? 0 : (end - start + 1);
        StringBuilder hdr = new StringBuilder();
        hdr.append(partial ? "HTTP/1.1 206 Partial Content\r\n" : "HTTP/1.1 200 OK\r\n");
        hdr.append("Content-Type: ").append(mime).append("\r\n");
        hdr.append("Accept-Ranges: bytes\r\n");
        hdr.append("Content-Length: ").append(contentLen).append("\r\n");
        if (partial) {
            hdr.append("Content-Range: bytes ").append(start).append('-').append(end).append('/').append(totalLen).append("\r\n");
        }
        hdr.append("Cache-Control: no-cache\r\n");
        hdr.append("Connection: close\r\n\r\n");
        out.write(hdr.toString().getBytes(StandardCharsets.US_ASCII));
        if (!headOnly && contentLen > 0) {
            out.write(data, start, contentLen);
        }
        out.flush();
    }

    private static byte[] readAllBytes(InputStream in) throws IOException {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        int n;
        while ((n = in.read(buf)) >= 0) {
            bos.write(buf, 0, n);
        }
        return bos.toByteArray();
    }

    private static void writeError(OutputStream out, int code, String reason) throws IOException {
        String resp = "HTTP/1.1 " + code + " " + reason + "\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
        out.write(resp.getBytes(StandardCharsets.US_ASCII));
        out.flush();
    }

    private static String guessMime(String path) {
        String p = path.toLowerCase(Locale.US);
        if (p.endsWith(".html")) return "text/html; charset=utf-8";
        if (p.endsWith(".css")) return "text/css; charset=utf-8";
        if (p.endsWith(".js")) return "application/javascript; charset=utf-8";
        if (p.endsWith(".webp")) return "image/webp";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".mp3")) return "audio/mpeg";
        if (p.endsWith(".woff2")) return "font/woff2";
        return "application/octet-stream";
    }
}
