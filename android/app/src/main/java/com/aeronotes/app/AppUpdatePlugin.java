package com.aeronotes.app;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Downloads the APK of a GitHub release and hands it to Android's installer,
 * which asks the user and refuses an APK signed with another key. Which
 * release to install is the web app's choice (see `appUpdate.ts`).
 */
@CapacitorPlugin(name = "AppUpdate")
public class AppUpdatePlugin extends Plugin {

    /** The only place an update may come from, whatever the web side asks. */
    private static final String RELEASES_URL = "https://github.com/Vegaxys/AeroNotes/releases/download/";
    private static final String APK_MIME_TYPE = "application/vnd.android.package-archive";
    private static final int TIMEOUT_MS = 30_000;

    private final AtomicBoolean downloading = new AtomicBoolean();

    /** { url, sha256 }: resolves once the system installer is open. Emits « progress » { ratio } meanwhile. */
    @PluginMethod
    public void install(PluginCall call) {
        String url = call.getString("url", "");
        String sha256 = call.getString("sha256", "");
        if (!url.startsWith(RELEASES_URL) || sha256.isEmpty()) {
            call.reject("Not an AeroNotes release");
            return;
        }
        if (!downloading.compareAndSet(false, true)) {
            call.reject("Already downloading");
            return;
        }
        // Its own thread: every plugin shares Capacitor's, which a download would block.
        new Thread(() -> {
            try {
                File apk = new File(getContext().getCacheDir(), "update.apk");
                // Already there when the installer was cancelled, or Android closed the app to grant the permission.
                if (!apk.exists() || !sha256.equals(sha256Of(apk))) {
                    download(url, apk);
                    if (!sha256.equals(sha256Of(apk))) {
                        apk.delete();
                        throw new IOException("The downloaded file does not match the release");
                    }
                }
                openInstaller(apk);
                call.resolve();
            } catch (IOException | NoSuchAlgorithmException | ActivityNotFoundException error) {
                call.reject(error.getMessage(), error);
            } finally {
                downloading.set(false);
            }
        }).start();
    }

    private void download(String url, File target) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        connection.setConnectTimeout(TIMEOUT_MS);
        connection.setReadTimeout(TIMEOUT_MS);
        try {
            if (connection.getResponseCode() != HttpURLConnection.HTTP_OK) throw new IOException("HTTP " + connection.getResponseCode());
            long total = connection.getContentLengthLong();
            long done = 0;
            int lastPercent = -1;
            try (InputStream in = connection.getInputStream(); OutputStream out = new FileOutputStream(target)) {
                byte[] buffer = new byte[64 * 1024];
                int read;
                while ((read = in.read(buffer)) != -1) {
                    out.write(buffer, 0, read);
                    done += read;
                    int percent = total > 0 ? (int) (done * 100 / total) : 0;
                    if (percent == lastPercent) continue;
                    lastPercent = percent;
                    JSObject progress = new JSObject();
                    progress.put("ratio", percent / 100.0);
                    notifyListeners("progress", progress);
                }
            }
        } finally {
            connection.disconnect();
        }
    }

    private static String sha256Of(File file) throws IOException, NoSuchAlgorithmException {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(file)) {
            byte[] buffer = new byte[64 * 1024];
            int read;
            while ((read = in.read(buffer)) != -1) digest.update(buffer, 0, read);
        }
        StringBuilder hex = new StringBuilder();
        for (byte b : digest.digest()) hex.append(String.format("%02x", b));
        return hex.toString();
    }

    /** The installer itself sends the user to « install unknown apps » the first time. */
    private void openInstaller(File apk) {
        Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk);
        Intent intent = new Intent(Intent.ACTION_VIEW);
        intent.setDataAndType(uri, APK_MIME_TYPE);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        getActivity().startActivity(intent);
    }
}
