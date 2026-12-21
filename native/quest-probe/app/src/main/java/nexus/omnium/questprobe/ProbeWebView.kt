package nexus.omnium.questprobe

import android.content.Context
import android.util.AttributeSet
import android.view.KeyEvent
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputConnection
import android.view.inputmethod.InputConnectionWrapper
import android.view.inputmethod.TextAttribute
import android.webkit.WebView

// Observe callbacks, never store the text or key values. Keep Chromium as the editor.
class ProbeWebView(context: Context, attrs: AttributeSet) : WebView(context, attrs) {
    var diagnostics = false
    var directIme = false
    var onImeStatus: ((String) -> Unit)? = null
    private var connections = 0
    private var commits = 0
    private var compositions = 0
    private var keys = 0
    private var closed = 0
    private var rejected = 0

    fun resetImeCounts() {
        connections = 0
        commits = 0
        compositions = 0
        keys = 0
        closed = 0
        rejected = 0
        publish()
    }

    private fun publish() {
        onImeStatus?.invoke("Web IME: sessions $connections | commits $commits | composing $compositions | keys $keys | closed $closed | rejected $rejected")
    }

    private fun record(kind: Int, accepted: Boolean = true) {
        post {
            if (diagnostics) {
                when (kind) {
                    0 -> connections++
                    1 -> commits++
                    2 -> compositions++
                    3 -> keys++
                    4 -> closed++
                }
                if (!accepted) rejected++
                publish()
            }
        }
    }

    override fun onCreateInputConnection(outAttrs: EditorInfo): InputConnection? {
        val connection = super.onCreateInputConnection(outAttrs) ?: return null
        // Explicit A/B: request non-fullscreen editing without changing text type,
        // selection, composition, or the underlying Chromium InputConnection.
        if (directIme) outAttrs.imeOptions = outAttrs.imeOptions or EditorInfo.IME_FLAG_NO_FULLSCREEN
        if (!diagnostics) return connection
        record(0)
        return object : InputConnectionWrapper(connection, false) {
            override fun commitText(text: CharSequence, newCursorPosition: Int): Boolean =
                super.commitText(text, newCursorPosition).also { record(1, it) }

            override fun commitText(text: CharSequence, newCursorPosition: Int, textAttribute: TextAttribute?): Boolean =
                super.commitText(text, newCursorPosition, textAttribute).also { record(1, it) }

            override fun setComposingText(text: CharSequence, newCursorPosition: Int): Boolean =
                super.setComposingText(text, newCursorPosition).also { record(2, it) }

            override fun setComposingText(text: CharSequence, newCursorPosition: Int, textAttribute: TextAttribute?): Boolean =
                super.setComposingText(text, newCursorPosition, textAttribute).also { record(2, it) }

            override fun sendKeyEvent(event: KeyEvent): Boolean =
                super.sendKeyEvent(event).also { record(3, it) }

            override fun closeConnection() {
                super.closeConnection()
                record(4)
            }
        }
    }
}
