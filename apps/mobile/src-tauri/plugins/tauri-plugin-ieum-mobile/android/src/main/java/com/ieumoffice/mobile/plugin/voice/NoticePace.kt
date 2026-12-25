package com.ieumoffice.mobile.plugin.voice

/**
 * Spaces out the notification that stays while there is something to do. Android drops what an app
 * puts up beyond about five a second, and the bar then stands still although the work goes on.
 *
 * A change within [APART_MS] of the last one is not lost: what is true when that time is over is
 * shown then, so the notification always ends on the latest state. Belongs to one thread.
 */
internal class NoticePace(
    /** Milliseconds of a clock that only goes on. */
    private val now: () -> Long,
    /** Calls [due] on the same thread after so many milliseconds. */
    private val later: (Long) -> Unit,
    /** Puts up what is true at that moment. */
    private val show: () -> Unit,
) {
    private var shownAt: Long? = null
    private var waits = false

    /** There is something new to show. */
    fun changed() {
        if (waits) return
        val left = shownAt?.let { it + APART_MS - now() } ?: 0
        if (left > 0) {
            waits = true
            later(left)
        } else {
            put()
        }
    }

    fun due() {
        if (waits) put()
    }

    private fun put() {
        waits = false
        shownAt = now()
        show()
    }

    companion object {
        const val APART_MS = 1_000L
    }
}
