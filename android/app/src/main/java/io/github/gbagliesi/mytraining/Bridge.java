package io.github.gbagliesi.mytraining;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCallback;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattDescriptor;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanResult;
import android.bluetooth.le.ScanSettings;
import android.content.Context;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelUuid;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.view.WindowManager;
import android.webkit.WebView;
import android.widget.Toast;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * What the page may ask of the device: find and use Bluetooth LE machines, speak, keep the screen on.
 * The counterpart is src/ble/native.ts. Every request carries an id and gets one answer; the rest are events.
 * Only the site's own origin sees this object, and never a frame inside it (a YouTube video, for instance).
 * All state is touched from the main thread alone.
 */
@SuppressLint("MissingPermission") // asked for in scan(); a refusal surfaces as SecurityException and is reported
class Bridge {
    private static final UUID CCCD = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb");
    private static final int ASK = 11, GATT_AUTH_FAIL = 137;
    private static final long CONNECT_MS = 20_000, STEP_MS = 8_000, MTU_MS = 2_500, PAIR_MS = 60_000;

    private final Activity activity;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Map<String, Link> links = new HashMap<>();
    private JavaScriptReplyProxy page;
    private BluetoothLeScanner scanner;
    private JSONObject waitingScan;
    private TextToSpeech tts;
    private boolean voice;

    Bridge(Activity a) {
        activity = a;
        tts = new TextToSpeech(a, status -> main.post(() -> {
            voice = status == TextToSpeech.SUCCESS && tts != null && tts.setLanguage(Locale.ITALY) >= TextToSpeech.LANG_AVAILABLE;
            JSONObject o = new JSONObject();
            put(o, "event", "voice");
            put(o, "on", voice);
            send(o);
        }));
        tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override public void onStart(String id) { }
            @Override public void onDone(String id) { said(id); }
            @Override public void onError(String id) { said(id); }
            @Override public void onStop(String id, boolean interrupted) { said(id); }
        });
    }

    void attach(WebView web) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return;
        WebViewCompat.addWebMessageListener(web, "mytrainingNative", Collections.singleton(MainActivity.ORIGIN), (view, message, origin, isMainFrame, reply) -> {
            if (!isMainFrame || message.getData() == null) return;
            page = reply;
            JSONObject q;
            try { q = new JSONObject(message.getData()); } catch (JSONException e) { return; }
            try { handle(q); }
            catch (SecurityException e) { fail(q, "Manca il permesso di usare il Bluetooth."); }
            catch (JSONException | IllegalArgumentException e) { fail(q, "Richiesta non valida."); }
        });
    }

    private void handle(JSONObject q) throws JSONException {
        switch (q.getString("op")) {
            case "info": info(q); break;
            case "scan": scan(q); break;
            case "stopScan": stopScan(); ok(q, null); break;
            case "connect": connect(q); break;
            case "disconnect": drop(q.getString("device")); ok(q, null); break;
            case "read": case "write": case "subscribe": {
                Link l = links.get(q.getString("device"));
                if (l == null || !l.ready) fail(q, "Dispositivo non collegato."); else l.run(q);
                break;
            }
            case "say": say(q); break;
            case "hush": hush(); ok(q, null); break;
            case "awake":
                if (q.getBoolean("on")) activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                ok(q, null);
                break;
            default: fail(q, "Richiesta sconosciuta.");
        }
    }

    // ---- Answers ----

    private static void put(JSONObject o, String k, Object v) { try { o.put(k, v); } catch (JSONException e) { throw new IllegalStateException(e); } }

    private void send(JSONObject o) { if (page != null) try { page.postMessage(o.toString()); } catch (RuntimeException e) { /* the page has gone */ } }

    private void ok(JSONObject q, Object value) { JSONObject o = new JSONObject(); put(o, "id", q.optInt("id")); put(o, "value", value == null ? JSONObject.NULL : value); send(o); }

    private void fail(JSONObject q, String why) { JSONObject o = new JSONObject(); put(o, "id", q.optInt("id")); put(o, "error", why); send(o); }

    void tell(String text) { Toast.makeText(activity, text, Toast.LENGTH_LONG).show(); }

    private BluetoothAdapter adapter() {
        BluetoothManager m = (BluetoothManager) activity.getSystemService(Context.BLUETOOTH_SERVICE);
        return m != null && activity.getPackageManager().hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE) ? m.getAdapter() : null;
    }

    private void info(JSONObject q) {
        JSONObject o = new JSONObject();
        put(o, "bluetooth", adapter() != null);
        put(o, "voice", voice);
        ok(q, o);
    }

    // ---- Search ----

    private String[] permissions() {
        return Build.VERSION.SDK_INT >= 31 ? new String[] { Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT }
            : new String[] { Manifest.permission.ACCESS_FINE_LOCATION };
    }

    private void scan(JSONObject q) {
        for (String p : permissions()) if (activity.checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) {
            if (waitingScan != null) fail(waitingScan, "Ricerca annullata.");
            waitingScan = q;
            activity.requestPermissions(permissions(), ASK);
            return;
        }
        BluetoothAdapter a = adapter();
        if (a == null) { fail(q, "Questo dispositivo non ha il Bluetooth."); return; }
        if (!a.isEnabled() || a.getBluetoothLeScanner() == null) { fail(q, "Il Bluetooth è spento: accendilo dalle impostazioni."); return; }
        stopScan();
        scanner = a.getBluetoothLeScanner();
        scanner.startScan(null, new ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build(), found);
        ok(q, null);
    }

    void onPermissions(int code, int[] results) {
        JSONObject q = waitingScan;
        if (code != ASK || q == null) return;
        waitingScan = null;
        boolean granted = results.length > 0;
        for (int r : results) granted &= r == PackageManager.PERMISSION_GRANTED;
        if (!granted) { fail(q, Build.VERSION.SDK_INT >= 31 ? "Senza il permesso Dispositivi nelle vicinanze non posso cercare l'attrezzo." : "Android chiede il permesso di posizione per cercare dispositivi Bluetooth: senza non posso cercare l'attrezzo."); return; }
        try { scan(q); } catch (SecurityException e) { fail(q, "Manca il permesso di usare il Bluetooth."); }
    }

    private void stopScan() {
        if (scanner != null) try { scanner.stopScan(found); } catch (RuntimeException e) { /* Bluetooth was switched off meanwhile */ }
        scanner = null;
    }

    private final ScanCallback found = new ScanCallback() {
        @Override
        public void onScanResult(int type, ScanResult r) {
            JSONObject o = new JSONObject();
            JSONArray services = new JSONArray();
            String name = null;
            if (r.getScanRecord() != null) {
                name = r.getScanRecord().getDeviceName();
                List<ParcelUuid> ids = r.getScanRecord().getServiceUuids();
                if (ids != null) for (ParcelUuid u : ids) services.put(u.toString());
            }
            if (name == null) try { name = r.getDevice().getName(); } catch (SecurityException e) { /* unnamed */ }
            put(o, "event", "found");
            put(o, "device", r.getDevice().getAddress());
            put(o, "name", name == null ? "" : name);
            put(o, "rssi", r.getRssi());
            put(o, "services", services);
            main.post(() -> send(o));
        }

        @Override
        public void onScanFailed(int code) {
            JSONObject o = new JSONObject();
            put(o, "event", "scanFailed");
            put(o, "code", code);
            main.post(() -> send(o));
        }
    };

    // ---- Connections ----

    private void connect(JSONObject q) throws JSONException {
        String address = q.getString("device");
        BluetoothAdapter a = adapter();
        if (a == null || !a.isEnabled()) { fail(q, "Il Bluetooth è spento."); return; }
        drop(address);
        stopScan(); // scanning and connecting at once is unreliable on cheap radios
        Link l = new Link(address, q);
        links.put(address, l);
        l.open(a.getRemoteDevice(address));
    }

    private void drop(String address) { Link l = links.remove(address); if (l != null) l.close("Collegamento chiuso."); }

    /** One connected device. The page sends one operation at a time, which is all that Android's GATT accepts. */
    private class Link extends BluetoothGattCallback {
        final String address;
        BluetoothGatt gatt;
        boolean ready, closed, asked, retried;
        JSONObject pending;
        final Runnable late = () -> { if (!ready) lost("Il dispositivo non risponde."); else finish("Il dispositivo non risponde.", null); };
        final Runnable discover = this::discover;

        Link(String address, JSONObject q) { this.address = address; pending = q; }

        void open(BluetoothDevice d) {
            main.postDelayed(late, CONNECT_MS);
            gatt = d.connectGatt(activity, false, this, BluetoothDevice.TRANSPORT_LE);
            if (gatt == null) lost("Collegamento non riuscito.");
        }

        void close(String why) {
            if (closed) return;
            closed = true; ready = false;
            finish(why, null);
            main.removeCallbacks(discover);
            if (gatt != null) try { gatt.disconnect(); gatt.close(); } catch (RuntimeException e) { /* already gone */ }
        }

        /** The device went away by itself, or never arrived. */
        void lost(String why) {
            if (closed) return;
            boolean was = ready;
            if (links.get(address) == this) links.remove(address);
            close(why);
            if (was) { JSONObject o = new JSONObject(); put(o, "event", "drop"); put(o, "device", address); send(o); }
        }

        void finish(String error, Object value) {
            JSONObject q = pending;
            pending = null;
            main.removeCallbacks(late);
            if (q == null) return;
            if (error != null) fail(q, error); else ok(q, value);
        }

        void discover() {
            if (closed || asked) return;
            asked = true;
            main.removeCallbacks(discover);
            if (!gatt.discoverServices()) lost("Collegamento non riuscito.");
        }

        void run(JSONObject q) throws JSONException {
            if (pending != null) { fail(q, "Il dispositivo è occupato."); return; }
            BluetoothGattService s = gatt.getService(UUID.fromString(q.getString("service")));
            BluetoothGattCharacteristic c = s == null ? null : s.getCharacteristic(UUID.fromString(q.getString("char")));
            if (c == null) { fail(q, "Il dispositivo non offre questa funzione."); return; }
            pending = q;
            retried = false;
            start(q, c);
        }

        /** Reading or subscribing may first ask the person to confirm the pairing on the watch, so it may take a minute. */
        private void start(JSONObject q, BluetoothGattCharacteristic c) throws JSONException {
            main.removeCallbacks(late);
            main.postDelayed(late, "write".equals(q.getString("op")) ? STEP_MS : PAIR_MS);
            boolean started;
            switch (q.getString("op")) {
                case "read": started = gatt.readCharacteristic(c); break;
                case "write": started = write(c, unhex(q.getString("data"))); break;
                default: started = listen(c);
            }
            if (!started) finish("Operazione rifiutata dal Bluetooth.", null);
        }

        @SuppressWarnings("deprecation") // the replacements exist only from Android 13
        private boolean write(BluetoothGattCharacteristic c, byte[] data) {
            c.setWriteType((c.getProperties() & BluetoothGattCharacteristic.PROPERTY_WRITE) != 0 ? BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT : BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE);
            c.setValue(data);
            return gatt.writeCharacteristic(c);
        }

        @SuppressWarnings("deprecation")
        private boolean listen(BluetoothGattCharacteristic c) {
            BluetoothGattDescriptor d = c.getDescriptor(CCCD);
            if (!gatt.setCharacteristicNotification(c, true)) return false;
            if (d == null) { main.post(() -> finish(null, null)); return true; } // some cheap machines notify without declaring it
            d.setValue((c.getProperties() & BluetoothGattCharacteristic.PROPERTY_NOTIFY) != 0 ? BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE : BluetoothGattDescriptor.ENABLE_INDICATION_VALUE);
            return gatt.writeDescriptor(d);
        }

        // Callbacks arrive on Bluetooth threads. Values are copied there, before the stack reuses the buffer.

        @Override
        public void onConnectionStateChange(BluetoothGatt g, int status, int state) {
            main.post(() -> {
                if (closed) return;
                if (state == BluetoothProfile.STATE_CONNECTED && status == BluetoothGatt.GATT_SUCCESS) {
                    main.postDelayed(discover, MTU_MS); // in case the answer about packet size never comes
                    if (!gatt.requestMtu(517)) discover();
                } else lost(ready ? "Collegamento perso." : "Collegamento non riuscito.");
            });
        }

        @Override
        public void onMtuChanged(BluetoothGatt g, int mtu, int status) { main.post(this::discover); }

        @Override
        public void onServicesDiscovered(BluetoothGatt g, int status) {
            main.post(() -> {
                if (closed) return;
                if (status != BluetoothGatt.GATT_SUCCESS) { lost("Il dispositivo non dice che cosa offre."); return; }
                JSONArray list = new JSONArray();
                for (BluetoothGattService s : gatt.getServices()) {
                    JSONArray chars = new JSONArray();
                    for (BluetoothGattCharacteristic c : s.getCharacteristics()) chars.put(c.getUuid().toString());
                    JSONObject o = new JSONObject();
                    put(o, "service", s.getUuid().toString());
                    put(o, "chars", chars);
                    list.put(o);
                }
                ready = true;
                finish(null, list);
            });
        }

        @Override
        @SuppressWarnings("deprecation")
        public void onCharacteristicRead(BluetoothGatt g, BluetoothGattCharacteristic c, int status) {
            String v = c.getValue() == null ? "" : hex(c.getValue());
            done(status, v);
        }

        @Override
        public void onCharacteristicWrite(BluetoothGatt g, BluetoothGattCharacteristic c, int status) { done(status, null); }

        @Override
        public void onDescriptorWrite(BluetoothGatt g, BluetoothGattDescriptor d, int status) { done(status, null); }

        private void done(int status, String value) {
            main.post(() -> {
                boolean locked = status == BluetoothGatt.GATT_INSUFFICIENT_AUTHENTICATION || status == BluetoothGatt.GATT_INSUFFICIENT_ENCRYPTION || status == GATT_AUTH_FAIL;
                if (locked && !retried && pending != null) { retried = true; pair(0); return; }
                finish(status == BluetoothGatt.GATT_SUCCESS ? null : "Il dispositivo ha rifiutato la richiesta.", value);
            });
        }

        /** Waits for the pairing, then repeats the operation that needed it. */
        private void pair(int waited) {
            if (closed || pending == null) return;
            BluetoothDevice d = gatt.getDevice();
            int state = d.getBondState();
            if (state == BluetoothDevice.BOND_NONE && (waited > 2 || (waited == 0 && !d.createBond()))) { finish("L'abbinamento non è stato confermato.", null); return; }
            if (state != BluetoothDevice.BOND_BONDED) { main.postDelayed(() -> pair(waited + 1), 1000); return; }
            JSONObject q = pending;
            try {
                BluetoothGattService s = gatt.getService(UUID.fromString(q.getString("service")));
                if (s == null) { finish("Il dispositivo non offre questa funzione.", null); return; }
                start(q, s.getCharacteristic(UUID.fromString(q.getString("char"))));
            } catch (JSONException e) { finish("Richiesta non valida.", null); }
        }

        @Override
        @SuppressWarnings("deprecation")
        public void onCharacteristicChanged(BluetoothGatt g, BluetoothGattCharacteristic c) {
            if (c.getValue() == null) return;
            JSONObject o = new JSONObject();
            put(o, "event", "value");
            put(o, "device", address);
            put(o, "service", c.getService().getUuid().toString());
            put(o, "char", c.getUuid().toString());
            put(o, "data", hex(c.getValue()));
            main.post(() -> { if (!closed) send(o); });
        }
    }

    static String hex(byte[] b) {
        StringBuilder s = new StringBuilder(b.length * 2);
        for (byte x : b) s.append(Character.forDigit((x >> 4) & 15, 16)).append(Character.forDigit(x & 15, 16));
        return s.toString();
    }

    static byte[] unhex(String s) {
        if (s.length() % 2 != 0 || s.length() > 1024) throw new IllegalArgumentException("hex");
        byte[] b = new byte[s.length() / 2];
        for (int i = 0; i < b.length; i++) b[i] = (byte) Integer.parseInt(s.substring(2 * i, 2 * i + 2), 16);
        return b;
    }

    // ---- Voice ----

    private void say(JSONObject q) throws JSONException {
        if (!voice || tts == null) { fail(q, "Nessuna voce italiana."); return; }
        tts.setPitch((float) q.optDouble("pitch", 1));
        tts.speak(q.getString("text"), TextToSpeech.QUEUE_FLUSH, null, String.valueOf(q.getInt("id")));
    }

    private void said(String id) { JSONObject q = new JSONObject(); put(q, "id", Integer.parseInt(id)); main.post(() -> ok(q, null)); }

    void hush() { if (tts != null) tts.stop(); }

    /** The page was replaced or reloaded: nothing it opened may survive it. */
    void reset() {
        waitingScan = null;
        stopScan();
        for (Link l : new java.util.ArrayList<>(links.values())) l.close("Collegamento chiuso.");
        links.clear();
        hush();
        activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    void close() { reset(); page = null; if (tts != null) tts.shutdown(); tts = null; }
}
