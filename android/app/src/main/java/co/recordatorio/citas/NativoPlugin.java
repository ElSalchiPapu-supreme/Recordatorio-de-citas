package co.recordatorio.citas;

import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.OpenableColumns;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import androidx.core.content.FileProvider;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;

/**
 * Funciones del teléfono que la página web no puede hacer sola:
 *  - recibir la agenda (PDF, Excel o CSV) cuando se comparte o se abre con la app;
 *  - abrir WhatsApp o WhatsApp Business directamente con el mensaje escrito.
 */
@CapacitorPlugin(name = "Nativo")
public class NativoPlugin extends Plugin {
    private static final int MAX_BYTES = 15 * 1024 * 1024;
    private static final String WA = "com.whatsapp";
    private static final String WA_BUSINESS = "com.whatsapp.w4b";

    /** MainActivity lo llama con el Intent que abrió la app (o uno nuevo si ya estaba abierta). */
    void handleIntent(Intent intent) {
        if (intent == null) return;
        Uri uri = null;
        if (Intent.ACTION_SEND.equals(intent.getAction())) {
            if (Build.VERSION.SDK_INT >= 33) uri = intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class);
            else uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        } else if (Intent.ACTION_VIEW.equals(intent.getAction())) {
            uri = intent.getData();
        }
        if (uri == null) return;
        // "true": si la página todavía no está escuchando, Capacitor guarda el aviso y lo entrega cuando escuche.
        notifyListeners("archivo", readFile(uri, intent.getType()), true);
    }

    private JSObject readFile(Uri uri, String type) {
        JSObject o = new JSObject();
        o.put("name", nameOf(uri));
        o.put("type", type != null ? type : getContext().getContentResolver().getType(uri));
        try (InputStream in = getContext().getContentResolver().openInputStream(uri)) {
            if (in == null) throw new IllegalStateException("sin datos");
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n, total = 0;
            while ((n = in.read(buf)) != -1) {
                total += n;
                if (total > MAX_BYTES) {
                    o.put("error", "El archivo es demasiado grande (más de 15 MB).");
                    return o;
                }
                out.write(buf, 0, n);
            }
            o.put("data", Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP));
        } catch (Exception e) {
            o.put("error", "No se pudo abrir el archivo compartido.");
        }
        return o;
    }

    private String nameOf(Uri uri) {
        try (Cursor c = getContext().getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst() && c.getString(0) != null) return c.getString(0);
        } catch (Exception ignored) {
        }
        String last = uri.getLastPathSegment();
        return last != null ? last : "archivo";
    }

    private boolean installed(String pkg) {
        try {
            getContext().getPackageManager().getPackageInfo(pkg, 0);
            return true;
        } catch (PackageManager.NameNotFoundException e) {
            return false;
        }
    }

    /** Qué WhatsApp hay instalados: { personal: bool, business: bool }. */
    @PluginMethod
    public void appsWhatsApp(PluginCall call) {
        JSObject r = new JSObject();
        r.put("personal", installed(WA));
        r.put("business", installed(WA_BUSINESS));
        call.resolve(r);
    }

    /** Menú "Compartir" del teléfono, sin esta misma app entre las opciones. */
    private void shareChooser(Intent send, String title) {
        Intent chooser = Intent.createChooser(send, title);
        chooser.putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, new ComponentName[]{ new ComponentName(getContext(), MainActivity.class) });
        chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
        getContext().startActivity(chooser);
    }

    /** Comparte un texto (el respaldo de la configuración). */
    @PluginMethod
    public void compartirTexto(PluginCall call) {
        Intent send = new Intent(Intent.ACTION_SEND);
        send.setType("text/plain");
        send.putExtra(Intent.EXTRA_TEXT, call.getString("text", ""));
        try {
            shareChooser(send, call.getString("title", "Compartir"));
            call.resolve();
        } catch (Exception e) {
            call.reject("No se pudo abrir el menú de compartir.");
        }
    }

    /** Comparte un archivo (el informe en PDF). Solo se guarda el último, en la caché de la app. */
    @PluginMethod
    public void compartirArchivo(PluginCall call) {
        String name = call.getString("name", "archivo.pdf").replaceAll("[^A-Za-z0-9._-]", "_");
        try {
            byte[] bytes = Base64.decode(call.getString("data", ""), Base64.DEFAULT);
            File dir = new File(getContext().getCacheDir(), "compartir");
            if (!dir.isDirectory() && !dir.mkdirs()) throw new IllegalStateException("sin carpeta");
            File[] viejos = dir.listFiles();       // no acumular informes con datos de pacientes
            if (viejos != null) for (File f : viejos) f.delete();
            File file = new File(dir, name);
            try (FileOutputStream out = new FileOutputStream(file)) {
                out.write(bytes);
            }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType(call.getString("mime", "application/pdf"));
            send.putExtra(Intent.EXTRA_STREAM, uri);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            shareChooser(send, call.getString("title", "Compartir"));
            call.resolve();
        } catch (Exception e) {
            call.reject("No se pudo compartir el informe.");
        }
    }

    /** Abre el chat con el mensaje escrito. app: "business", "personal" o "auto" (que elija el teléfono). */
    @PluginMethod
    public void abrirWhatsApp(PluginCall call) {
        String phone = call.getString("phone", "");
        String text = call.getString("text", "");
        String app = call.getString("app", "auto");
        String pkg = "business".equals(app) ? WA_BUSINESS : "personal".equals(app) ? WA : null;

        Intent intent = new Intent(Intent.ACTION_VIEW,
            Uri.parse("whatsapp://send?phone=" + Uri.encode(phone) + "&text=" + Uri.encode(text)));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        if (pkg != null && installed(pkg)) intent.setPackage(pkg);
        try {
            getContext().startActivity(intent);
            JSObject r = new JSObject();
            r.put("app", intent.getPackage() != null ? app : "auto");
            call.resolve(r);
            return;
        } catch (ActivityNotFoundException ignored) {
        }
        // Sin WhatsApp instalado: el enlace web lo ofrece abrir o instalar.
        try {
            Intent web = new Intent(Intent.ACTION_VIEW,
                Uri.parse("https://wa.me/" + Uri.encode(phone) + "?text=" + Uri.encode(text)));
            web.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(web);
            JSObject r = new JSObject();
            r.put("app", "web");
            call.resolve(r);
        } catch (ActivityNotFoundException e) {
            call.reject("No se encontró WhatsApp en este teléfono.");
        }
    }
}
