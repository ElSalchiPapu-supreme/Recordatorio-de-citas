package co.recordatorio.citas;

import android.content.Intent;
import android.os.Bundle;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.PluginHandle;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(NativoPlugin.class);
        super.onCreate(savedInstanceState);
        entregarArchivo(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        entregarArchivo(intent);
    }

    /** Si la app se abrió para recibir una agenda, se la pasa a la página. */
    private void entregarArchivo(Intent intent) {
        PluginHandle handle = getBridge() != null ? getBridge().getPlugin("Nativo") : null;
        if (handle != null) ((NativoPlugin) handle.getInstance()).handleIntent(intent);
        setIntent(new Intent());   // al girar la pantalla no se vuelve a cargar el mismo archivo
    }
}
