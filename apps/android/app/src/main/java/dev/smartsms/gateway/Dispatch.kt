package dev.smartsms.gateway

/** A durable guard is committed before invoking the modem. Lost acknowledgements stay uncertain. */
class Dispatch {
    fun once(fresh: Boolean, guard: () -> Boolean, transmit: () -> Unit): Boolean {
        if (!fresh || !guard()) return false
        transmit()
        return true
    }
}
fun canSend(permission: Boolean, activeSim: Boolean, enabled: Boolean) = permission && activeSim && enabled
fun deliveryOutcome(format: String?, status: Int): String? {
    if (format != "3gpp") return null
    return when (status) {
        0 -> "ok"
        in 0x40..0x7f -> "failed"
        else -> null
    }
}
