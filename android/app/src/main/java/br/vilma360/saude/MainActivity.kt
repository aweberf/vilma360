package br.vilma360.saude

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.text.InputType
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.result.ActivityResultLauncher
import androidx.appcompat.app.AppCompatActivity
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.launch

/** Tela única: endereço do servidor, chave, permissões e "Sincronizar agora". */
class MainActivity : AppCompatActivity() {
    private lateinit var status: TextView
    private lateinit var askPerms: ActivityResultLauncher<Set<String>>

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        askPerms = registerForActivityResult(PermissionController.createRequestPermissionResultContract()) { refresh() }
        val p = Sync.prefs(this)
        val pad = (20 * resources.displayMetrics.density).toInt()
        val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(pad, pad, pad, pad) }
        fun text(s: String, size: Float = 18f) = TextView(this).apply { this.text = s; textSize = size; setPadding(0, pad / 2, 0, pad / 4) }
        fun field(hint: String, value: String) = EditText(this).apply {
            this.hint = hint; setText(value); textSize = 18f
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
        }
        fun button(s: String, f: () -> Unit) = Button(this).apply { this.text = s; textSize = 18f; setOnClickListener { f() } }

        col.addView(text("Vilma 360 Saúde", 28f))
        col.addView(text("Envia ao Vilma 360 o peso da balança, os passos, a frequência cardíaca, o sono e a pressão que estão no Health Connect deste celular. Nada é apagado nem alterado aqui.", 16f))
        val url = field("Endereço do servidor (https://...)", p.getString("url", "").orEmpty())
        val key = field("Chave gerada no Vilma 360", p.getString("key", "").orEmpty())
        col.addView(text("Endereço do servidor")); col.addView(url)
        col.addView(text("Chave")); col.addView(key)
        col.addView(button("Salvar") {
            p.edit().putString("url", url.text.toString().trim()).putString("key", key.text.toString().trim()).apply()
            Sync.schedule(this); status.text = "Salvo. O envio automático acontece a cada hora."
        })
        col.addView(button("Permitir acesso ao Health Connect") { askPerms.launch(HealthReader.PERMISSIONS) })
        col.addView(button("Sincronizar agora") {
            status.text = "Enviando…"
            lifecycleScope.launch { status.text = Sync.run(this@MainActivity) }
        })
        status = text(p.getString("last", "").orEmpty(), 16f)
        col.addView(status)
        setContentView(ScrollView(this).apply { addView(col, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT)) })
        refresh()
    }

    private fun refresh() {
        when (HealthConnectClient.getSdkStatus(this)) {
            HealthConnectClient.SDK_UNAVAILABLE -> { status.text = "Este celular não tem Health Connect."; return }
            HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> {
                status.text = "Atualize o Health Connect na Play Store."
                startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=com.google.android.apps.healthdata")))
                return
            }
        }
        lifecycleScope.launch {
            val missing = HealthReader(this@MainActivity).missingPermissions()
            if (missing.isNotEmpty()) status.text = "Falta permitir ${missing.size} tipo(s) de dado no Health Connect."
            else Sync.schedule(this@MainActivity)
        }
    }
}
