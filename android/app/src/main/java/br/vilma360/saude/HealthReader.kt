package br.vilma360.saude

import android.content.Context
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.BloodGlucoseRecord
import androidx.health.connect.client.records.BloodPressureRecord
import androidx.health.connect.client.records.BodyFatRecord
import androidx.health.connect.client.records.BodyTemperatureRecord
import androidx.health.connect.client.records.OxygenSaturationRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.RestingHeartRateRecord
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.WeightRecord
import androidx.health.connect.client.request.AggregateGroupByPeriodRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import org.json.JSONObject
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.Period
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import kotlin.reflect.KClass

/** Lê o Health Connect e transforma em medições no formato do Vilma 360. */
class HealthReader(context: Context) {
    private val client = HealthConnectClient.getOrCreate(context)
    private val zone: ZoneId = ZoneId.of("America/Sao_Paulo")
    private val dayFmt = DateTimeFormatter.ISO_LOCAL_DATE
    private val hmFmt = DateTimeFormatter.ofPattern("HH:mm")

    companion object {
        val TYPES: List<KClass<out Record>> = listOf(
            WeightRecord::class, BodyFatRecord::class, StepsRecord::class,
            RestingHeartRateRecord::class, SleepSessionRecord::class, BloodPressureRecord::class,
            OxygenSaturationRecord::class, BodyTemperatureRecord::class, BloodGlucoseRecord::class,
        )
        val PERMISSIONS: Set<String> = TYPES.map { HealthPermission.getReadPermission(it) }.toSet() +
            HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND
    }

    suspend fun missingPermissions(): Set<String> =
        PERMISSIONS - client.permissionController.getGrantedPermissions()

    private fun rec(id: String, type: String, value: Double, at: Instant, src: String, origin: String, value2: Double? = null) =
        JSONObject().apply {
            val t = at.atZone(zone)
            put("id", id); put("type", type); put("value", value)
            put("date", t.format(dayFmt)); put("time", t.format(hmFmt))
            put("src", src); put("origin", origin)
            if (value2 != null) put("value2", value2)
        }

    // Balança: Samsung Health também grava peso, então só marcamos "okok" quando não vem do Samsung Health.
    private fun scaleSrc(pkg: String) = if (pkg.contains("shealth")) "relogio" else "okok"

    private suspend fun <T : Record> read(type: KClass<T>, start: Instant, end: Instant): List<T> {
        val out = mutableListOf<T>()
        var token: String? = null
        do {
            val r = client.readRecords(ReadRecordsRequest(type, TimeRangeFilter.between(start, end), pageToken = token))
            out += r.records; token = r.pageToken
        } while (token != null)
        return out
    }

    /** Medições dos últimos [days] dias. */
    suspend fun collect(days: Long = 7): List<JSONObject> {
        val end = Instant.now()
        val start = end.minusSeconds(days * 86400)
        val out = mutableListOf<JSONObject>()

        read(WeightRecord::class, start, end).forEach {
            val pkg = it.metadata.dataOrigin.packageName
            out += rec(it.metadata.id, "peso", it.weight.inKilograms, it.time, scaleSrc(pkg), pkg)
        }
        read(BodyFatRecord::class, start, end).forEach {
            val pkg = it.metadata.dataOrigin.packageName
            out += rec(it.metadata.id, "gord", it.percentage.value, it.time, scaleSrc(pkg), pkg)
        }
        read(BloodPressureRecord::class, start, end).forEach {
            out += rec(it.metadata.id, "pa", it.systolic.inMillimetersOfMercury, it.time, "relogio",
                it.metadata.dataOrigin.packageName, it.diastolic.inMillimetersOfMercury)
        }
        read(OxygenSaturationRecord::class, start, end).forEach {
            out += rec(it.metadata.id, "spo2", it.percentage.value, it.time, "relogio", it.metadata.dataOrigin.packageName)
        }
        read(BodyTemperatureRecord::class, start, end).forEach {
            out += rec(it.metadata.id, "temp", it.temperature.inCelsius, it.time, "relogio", it.metadata.dataOrigin.packageName)
        }
        read(BloodGlucoseRecord::class, start, end).forEach {
            out += rec(it.metadata.id, "glic", it.level.inMilligramsPerDeciliter, it.time, "relogio", it.metadata.dataOrigin.packageName)
        }
        read(RestingHeartRateRecord::class, start, end).forEach {
            out += rec(it.metadata.id, "fc", it.beatsPerMinute.toDouble(), it.time, "relogio", it.metadata.dataOrigin.packageName)
        }
        // Sono: uma medição por noite, em horas, no dia em que ela acordou.
        read(SleepSessionRecord::class, start, end).forEach {
            val h = (it.endTime.epochSecond - it.startTime.epochSecond) / 3600.0
            out += rec(it.metadata.id, "sono", Math.round(h * 10) / 10.0, it.endTime, "relogio", it.metadata.dataOrigin.packageName)
        }
        // Passos: total por dia (o id por dia faz a medição do dia ser atualizada, não duplicada).
        val from = LocalDate.now(zone).minusDays(days).atStartOfDay()
        val steps = client.aggregateGroupByPeriod(
            AggregateGroupByPeriodRequest(
                metrics = setOf(StepsRecord.COUNT_TOTAL),
                timeRangeFilter = TimeRangeFilter.between(from, LocalDateTime.now(zone)),
                timeRangeSlicer = Period.ofDays(1),
            )
        )
        steps.forEach { b ->
            val n = b.result[StepsRecord.COUNT_TOTAL] ?: return@forEach
            val day = b.startTime.toLocalDate()
            out += rec("steps-" + day.format(dayFmt), "passos", n.toDouble(), day.atTime(23, 59).atZone(zone).toInstant(), "relogio", "")
        }
        return out
    }
}
