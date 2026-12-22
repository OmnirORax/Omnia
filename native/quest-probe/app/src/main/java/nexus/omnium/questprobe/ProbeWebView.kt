package nexus.omnium.questprobe

import android.content.Context
import android.os.SystemClock
import android.util.AttributeSet
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.ViewConfiguration
import android.view.View
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputConnection
import android.view.inputmethod.InputConnectionWrapper
import android.view.inputmethod.TextAttribute
import android.webkit.WebView

// Observe callbacks, never store the text or key values. Keep Chromium as the editor.
class ProbeWebView(context: Context, attrs: AttributeSet) : WebView(context, attrs) {
    var diagnostics = false
    var directIme = false
    var nativeIme = true
    var directHardwareInput = false
        set(value) {
            if (field && !value) onVoiceCancel?.invoke()
            field = value
        }
    var onVoiceCancel: (() -> Unit)? = null
    var voiceAllowed: () -> Boolean = { false }
    var onVoiceRequest: ((String) -> Unit)? = null
    var onKeyboardChord: (() -> Unit)? = null
    private val keyboardChordCandidates = mutableSetOf<String>()
    private val keyboardChords = mutableSetOf<String>()
    private var keyboardChordTapUntil = 0L
    var onHardwareKey: ((KeyEvent) -> Boolean)? = null
    var onEditorTap: ((Float, Float) -> Unit)? = null
    var needsEditorTap: () -> Boolean = { true }
    @Volatile private var controllerModifiers = 0
    private var panelInputMode = false
    private data class FacePress(val task: Runnable, val emit: () -> Unit)
    private val pendingFace = mutableMapOf<Pair<String, Int>, FacePress>()
    // Only synthetic buttons that actually reached the page need bridge cleanup.
    private val sentMouse = mutableSetOf<Pair<String, Int>>()

    // Only the initial face-button press waits for its possible chord partner.
    // A normal short tap is dispatched immediately at release, not after a timer.
    fun deferredFaceEdge(source: String, bit: Int, button: Int, down: Boolean,
        u: Float, v: Float, root: View, allowed: () -> Boolean) {
        val key = source to bit
        if (panelInputMode || !allowed()) return
        if (!down) {
            pendingFace.remove(key)?.let { pending ->
                removeCallbacks(pending.task)
                pending.emit()
            }
            controllerMouseEdge(source, bit, button, false, u, v, root)
            return
        }
        if (pendingFace.containsKey(key)) return
        val emit: () -> Unit = {
            if (!panelInputMode && allowed()) controllerMouseEdge(source, bit, button, true, u, v, root)
        }
        val task = Runnable {
            pendingFace.remove(key)
            emit()
        }
        pendingFace[key] = FacePress(task, emit)
        postDelayed(task, FACE_DISPATCH_DELAY_MS)
    }

    fun setPanelInputMode(active: Boolean) {
        panelInputMode = active
        keyboardChordCandidates.clear()
        keyboardChords.clear()
        cancelControllerMouse()
        pendingTap?.let { removeCallbacks(it) }
        tapCandidate = false
        mousePressed = false
        mouseTap = false
    }

    fun noteControllerModifiers(event: KeyEvent) {
        controllerModifiers = event.metaState
    }

    fun keyboardChord(source: String, u: Float, v: Float, root: View) {
        if (panelInputMode || diagnostics || width <= 0 || height <= 0 || root.width <= 0 || root.height <= 0) return
        val rootLocation = IntArray(2)
        val webLocation = IntArray(2)
        root.getLocationInWindow(rootLocation)
        getLocationInWindow(webLocation)
        val x = (u * root.width + rootLocation[0] - webLocation[0]) / width
        val y = (v * root.height + rootLocation[1] - webLocation[1]) / height
        val flippedY = ((1f - v) * root.height + rootLocation[1] - webLocation[1]) / height
        keyboardChordCandidates.add(source)
        evaluateJavascript("window.__omniumQuestMouse?.keyboardChord('$source',$x,$y,$flippedY,$directHardwareInput)") { result ->
            if (result != "true" || panelInputMode || diagnostics) return@evaluateJavascript
            if (keyboardChordCandidates.contains(source)) keyboardChords.add(source)
            keyboardChordTapUntil = SystemClock.uptimeMillis() + 250L
            pendingTap?.let { removeCallbacks(it) }
            pendingTap = null
            tapCandidate = false
            mouseTap = false
            onKeyboardChord?.invoke()
        }
    }

    fun endKeyboardChord(source: String) {
        keyboardChordCandidates.remove(source)
        if (keyboardChords.remove(source)) keyboardChordTapUntil = SystemClock.uptimeMillis() + 250L
    }

    fun controllerMouseEdge(source: String, bit: Int, button: Int, down: Boolean, u: Float, v: Float, root: View) {
        if (width <= 0 || height <= 0 || root.width <= 0 || root.height <= 0) return
        val identity = source to bit
        if (down) { if (!sentMouse.add(identity)) return }
        else if (!sentMouse.remove(identity)) return
        val rootLocation = IntArray(2)
        val webLocation = IntArray(2)
        root.getLocationInWindow(rootLocation)
        getLocationInWindow(webLocation)
        val x = (u * root.width + rootLocation[0] - webLocation[0]) / width
        val y = (v * root.height + rootLocation[1] - webLocation[1]) / height
        val flippedY = ((1f - v) * root.height + rootLocation[1] - webLocation[1]) / height
        val mods = controllerModifiers
        val ctrl = mods and KeyEvent.META_CTRL_ON != 0
        val shift = mods and KeyEvent.META_SHIFT_ON != 0
        val alt = mods and KeyEvent.META_ALT_ON != 0
        val meta = mods and KeyEvent.META_META_ON != 0
        val voiceEnabled = !diagnostics && directHardwareInput && voiceAllowed() && onVoiceRequest != null
        val script = "window.__omniumQuestMouse?.edge('$source',$bit,$button,$down,$x,$y,$flippedY,$ctrl,$shift,$alt,$meta,$voiceEnabled)"
        if (button == 1 && !down && voiceEnabled) {
            evaluateJavascript(script) { result ->
                val id = runCatching { org.json.JSONTokener(result ?: "null").nextValue() as? String }.getOrNull()
                if (id != null && id.startsWith("voice-") && !panelInputMode && directHardwareInput && voiceAllowed())
                    onVoiceRequest?.invoke(id)
            }
        } else evaluateJavascript(script, null)
    }

    fun cancelControllerMouseButton(source: String, bit: Int) {
        if (!sentMouse.remove(source to bit)) return
        evaluateJavascript("window.__omniumQuestMouse?.cancelButton('$source',$bit)", null)
    }

    fun cancelControllerMouse(source: String? = null) {
        val keys = pendingFace.keys.filter { source == null || it.first == source }
        keys.forEach { key -> pendingFace.remove(key)?.let { removeCallbacks(it.task) } }
        val sent = sentMouse.filter { source == null || it.first == source }
        if (sent.isEmpty()) return
        sentMouse.removeAll(sent.toSet())
        val arg = if (source == null) "null" else "'$source'"
        evaluateJavascript("window.__omniumQuestMouse?.cancel($arg)", null)
    }
    private var downX = 0f
    private var downY = 0f
    private var tapCandidate = false
    private val slop = ViewConfiguration.get(context).scaledTouchSlop.toFloat()
    private var pendingTap: Runnable? = null
    private var mousePressed = false
    private var mouseTap = false
    private var mouseX = 0f
    private var mouseY = 0f
    // Release-only timing at the Android boundary, independent of web rendering.
    private var lastReleaseAt = -1L
    private var lastReleaseDuration = 0L
    private var lastReleaseAge = 0L
    private var lastReleaseKind = ""
    private var nextMotionGap = -1L
    private var nextMotionAge = -1L
    private fun noteRelease(event: MotionEvent, started: Long, kind: String) {
        lastReleaseDuration = SystemClock.uptimeMillis() - started
        lastReleaseAge = (started - event.eventTime).coerceAtLeast(0L)
        lastReleaseAt = SystemClock.uptimeMillis()
        lastReleaseKind = kind
        nextMotionGap = -1L
        nextMotionAge = -1L
    }
    private fun noteFirstMotion(event: MotionEvent) {
        if (lastReleaseAt < 0 || nextMotionGap >= 0) return
        val now = SystemClock.uptimeMillis()
        nextMotionGap = now - lastReleaseAt
        nextMotionAge = (now - event.eventTime).coerceAtLeast(0L)
    }
    fun releaseDiagnostics(): String = if (lastReleaseAt < 0) "Native release: none" else
        "Native $lastReleaseKind release: ${lastReleaseDuration}ms · delivery ${lastReleaseAge}ms · next move ${nextMotionGap}ms · move age ${nextMotionAge}ms"

    private fun noteMouseDrag(event: MotionEvent) {
        if (mousePressed && (kotlin.math.abs(event.x - mouseX) > slop ||
                kotlin.math.abs(event.y - mouseY) > slop)) mouseTap = false
    }

    private fun scheduleEditorTap(x: Float, y: Float) {
        if (keyboardChords.isNotEmpty() || SystemClock.uptimeMillis() < keyboardChordTapUntil) return
        if (!nativeIme || !needsEditorTap() || width == 0 || height == 0) return
        pendingTap?.let { removeCallbacks(it) }
        val rx = x / width
        val ry = y / height
        val task = Runnable {
            pendingTap = null
            if (nativeIme && hasFocus() && needsEditorTap()) onEditorTap?.invoke(rx, ry)
        }
        pendingTap = task
        postDelayed(task, 100)
    }

    override fun onTouchEvent(event: MotionEvent): Boolean {
        if (panelInputMode) return true
        val release = event.actionMasked == MotionEvent.ACTION_UP
        val started = if (release) SystemClock.uptimeMillis() else 0L
        if (event.actionMasked == MotionEvent.ACTION_MOVE) noteFirstMotion(event)
        noteMouseDrag(event)
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> { downX = event.x; downY = event.y; tapCandidate = true; pendingTap?.let { removeCallbacks(it) } }
            MotionEvent.ACTION_MOVE -> if (kotlin.math.abs(event.x - downX) > slop || kotlin.math.abs(event.y - downY) > slop) tapCandidate = false
            MotionEvent.ACTION_CANCEL -> tapCandidate = false
        }
        val handled = super.onTouchEvent(event)
        if (event.actionMasked == MotionEvent.ACTION_UP) {
            val tap = tapCandidate && kotlin.math.abs(event.x - downX) <= slop && kotlin.math.abs(event.y - downY) <= slop
            if (tap && handled) scheduleEditorTap(event.x, event.y)
            tapCandidate = false
            noteRelease(event, started, "touch")
        }
        return handled
    }

    override fun onHoverEvent(event: MotionEvent): Boolean {
        if (panelInputMode) return true
        if (event.actionMasked == MotionEvent.ACTION_HOVER_MOVE) noteFirstMotion(event)
        noteMouseDrag(event)
        return super.onHoverEvent(event)
    }

    override fun onGenericMotionEvent(event: MotionEvent): Boolean {
        if (panelInputMode) return true
        val release = event.actionMasked == MotionEvent.ACTION_BUTTON_RELEASE && event.actionButton == MotionEvent.BUTTON_PRIMARY
        val started = if (release) SystemClock.uptimeMillis() else 0L
        if (event.actionMasked == MotionEvent.ACTION_HOVER_MOVE || event.actionMasked == MotionEvent.ACTION_MOVE) noteFirstMotion(event)
        if (event.actionMasked == MotionEvent.ACTION_BUTTON_PRESS && event.actionButton == MotionEvent.BUTTON_PRIMARY) {
            mousePressed = true
            mouseTap = true
            mouseX = event.x
            mouseY = event.y
            pendingTap?.let { removeCallbacks(it) }
        } else noteMouseDrag(event)
        val handled = super.onGenericMotionEvent(event)
        if (event.actionMasked == MotionEvent.ACTION_BUTTON_RELEASE && event.actionButton == MotionEvent.BUTTON_PRIMARY) {
            // A completed mouse drag must not restart text entry/focus.
            if (mousePressed && mouseTap) scheduleEditorTap(event.x, event.y)
            mousePressed = false
            mouseTap = false
            noteRelease(event, started, "mouse")
        } else if (event.actionMasked == MotionEvent.ACTION_CANCEL) {
            mousePressed = false
            mouseTap = false
        }
        return handled
    }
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

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        noteControllerModifiers(event)
        if (onHardwareKey?.invoke(event) == true) return true
        return dispatchBrowserKey(event)
    }

    // Explicit host-to-panel forwarding, without re-entering our keyboard router.
    fun dispatchBrowserKey(event: KeyEvent): Boolean {
        noteControllerModifiers(event)
        val handled = super.dispatchKeyEvent(event)
        return handled || event.keyCode == KeyEvent.KEYCODE_ESCAPE
    }

    override fun onCreateInputConnection(outAttrs: EditorInfo): InputConnection? {
        // In native mode the WebView still owns DOM focus/caret, but must not
        // compete with the proven Android EditText for the system keyboard.
        if (nativeIme && !directHardwareInput) return null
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
