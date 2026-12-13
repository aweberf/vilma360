package br.vilma360.saude

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/** Envia as medições ao servidor do Vilma 360 de hora em hora. */
class SyncWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {
    override suspend fun doWork(): Result {
        val r = Sync.run(applicationContext)
        return if (r.startsWith("Erro de rede")) Result.retry() else Result.success()
    }
}

object Sync {
    private val http = OkHttpClient.Builder().callTimeout(60, TimeUnit.SECONDS).build()

    fun prefs(ctx: Context) = ctx.getSharedPreferences("vilma360", Context.MODE_PRIVATE)

    fun schedule(ctx: Context) {
        val req = PeriodicWorkRequestBuilder<SyncWorker>(1, TimeUnit.HOURS)
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .build()
        WorkManager.getInstance(ctx).enqueueUniquePeriodicWork("sync", ExistingPeriodicWorkPolicy.UPDATE, req)
    }

    /** Lê o Health Connect e envia. Devolve uma frase para mostrar na tela. */
    suspend fun run(ctx: Context): String = withContext(Dispatchers.IO) {
        val p = prefs(ctx)
        val url = p.getString("url", "").orEmpty()
        val key = p.getString("key", "").orEmpty()
        if (url.isBlank() || key.isBlank()) return@withContext "Configure o endereço e a chave."
        val recs = try { HealthReader(ctx).collect() } catch (e: Exception) {
            return@withContext "Não consegui ler o Health Connect: ${e.message}"
        }
        if (recs.isEmpty()) return@withContext "Nenhuma medição nos últimos 7 dias."
        var saved = 0
        try {
            recs.chunked(400).forEach { part ->
                val body = JSONObject().put("records", JSONArray(part)).toString()
                    .toRequestBody("application/json".toMediaType())
                http.newCall(Request.Builder().url(url).header("Authorization", "Bearer $key").post(body).build()).execute().use { res ->
                    if (res.code == 401) return@withContext "Chave inválida ou revogada. Gere uma nova no Vilma 360."
                    if (!res.isSuccessful) return@withContext "Erro de rede: servidor respondeu ${res.code}"
                    saved += JSONObject(res.body?.string() ?: "{}").optInt("saved")
                }
            }
        } catch (e: Exception) {
            return@withContext "Erro de rede: ${e.message}"
        }
        val msg = "Enviadas $saved medições em ${java.text.DateFormat.getDateTimeInstance().format(java.util.Date())}."
        p.edit().putString("last", msg).apply()
        msg
    }
}
