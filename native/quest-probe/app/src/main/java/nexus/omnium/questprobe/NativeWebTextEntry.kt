package nexus.omnium.questprobe

import android.content.Context
import android.text.InputType
import android.view.View
import android.view.KeyEvent
import android.view.InputDevice
import android.view.inputmethod.BaseInputConnection
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import org.json.JSONObject
import org.json.JSONTokener
import java.util.UUID

/**
 * Native text entry for a focused web editor. The system IME edits
 * a real Android EditText. Text changes are forwarded to the selected web editor
 * as they occur. No shared clipboard, injected native JS interface,
 * text logging, storage, or background monitoring.
 */
class NativeWebTextEntry(
    private val web: ProbeWebView,
    private val field: EditText,
    private val submit: Button,
    private val cancelButton: Button,
    private val status: TextView,
    private val keyboardMode: Button,
) {
    private val imm = field.context.getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager
    @Volatile private var token: String? = null
    private val preferences = field.context.getSharedPreferences("quest-input", Context.MODE_PRIVATE)
    var physicalPreferred = preferences.getBoolean("physical-keyboard", true)
        private set
    private var physicalMode = false
    private val pendingBrowserKeys = ArrayDeque<KeyEvent>()
    private var virtualOnly = false
    @Volatile private var heldShortcut = 0
    var onToggleDiagnostics: (() -> Unit)? = null
    private var applied = ""
    private var ready = false
    private var finishing = false
    private var failed = false
    private var hardwareKeys = 0
    private var password = false
    private var page: String? = null
    private var opening = false
    private var sending = false
    private var generation = 0
    val active: Boolean get() = token != null

    init {
        submit.setOnClickListener {
            if (active) { finishing = true; sync() } else begin()
        }
        cancelButton.setOnClickListener {
            if (failed) { cancel(); web.requestFocus() }
            else { finishing = true; sync() }
        }
        keyboardMode.setOnClickListener { openVirtualKeyboard() }
        web.onHardwareKey = { event ->
            handleShortcut(event) ||
                ((active || virtualOnly || opening) && routeHardwareKey(event))
        }
        web.directHardwareInput = physicalPreferred
        // Ordinary physical-mode clicks already belong to Chromium. Do not
        // schedule an IME/focus callback unless a keyboard transition is needed.
        web.needsEditorTap = { !physicalPreferred || active || opening || virtualOnly || !web.directHardwareInput || !web.hasFocus() }
        web.onEditorTap = { x, y ->
            val keepVirtual = virtualOnly || (active && !physicalMode)
            if (active || opening || virtualOnly) cancel()
            if (!keepVirtual && physicalPreferred) {
                // Keep Chromium as the only editor, including its caret and selection.
                focusBrowser()
            } else begin(x, y, forceVirtual = true)
        }
        field.setOnEditorActionListener { _, action, _ ->
            if (active && action == EditorInfo.IME_ACTION_DONE) {
                finishing = true
                sync()
                true
            } else false
        }
    }

    // Choice affects future field taps, not hardware detection. Finish an
    // existing virtual composition before returning to Chromium.
    fun toggleKeyboardDefault() {
        physicalPreferred = !physicalPreferred
        preferences.edit().putBoolean("physical-keyboard", physicalPreferred).apply()
        if (physicalPreferred) {
            if (active) { if (!failed) { finishing = true; sync() } }
            else { if (virtualOnly || opening) cancel(); focusBrowser() }
        } else if (!active && !virtualOnly && !opening) {
            web.directHardwareInput = false
        }
    }

    // K opens the keyboard outside an editor; Ctrl+K while editing preserves the letter k.
    // Accept the shortcut through either the immersive host or the panel's focused view.
    fun handleShortcut(event: KeyEvent): Boolean {
        if (!isHardwareKey(event)) return false
        if (event.action == KeyEvent.ACTION_UP && event.keyCode == heldShortcut) {
            heldShortcut = 0
            return true
        }
        if (event.action != KeyEvent.ACTION_DOWN) return false
        if (heldShortcut == event.keyCode && event.repeatCount > 0) return true
        val toggle = event.keyCode == KeyEvent.KEYCODE_F10 && event.isCtrlPressed && event.isShiftPressed &&
            !event.isAltPressed && !event.isMetaPressed
        val keyboard = !web.diagnostics && event.keyCode == KeyEvent.KEYCODE_K &&
            !event.isAltPressed && !event.isMetaPressed &&
            (event.isCtrlPressed || (!active && !web.onCheckIsTextEditor() && !event.isShiftPressed && !event.isCtrlPressed))
        if (!toggle && !keyboard) return false
        heldShortcut = event.keyCode
        if (event.repeatCount == 0) field.post {
            if (toggle) onToggleDiagnostics?.invoke() else openVirtualKeyboard()
        }
        return true
    }

    private fun openVirtualKeyboard() {
        if (active || virtualOnly || (web.diagnostics && field.hasFocus())) {
            physicalMode = false
            focusEditor()
        } else {
            begin(forceVirtual = true, allowNoTarget = true)
        }
    }

    private fun hasPhysicalKeyboard(): Boolean =
        InputDevice.getDeviceIds().any { id ->
            InputDevice.getDevice(id)?.let {
                !it.isVirtual && it.keyboardType == InputDevice.KEYBOARD_TYPE_ALPHABETIC
            } == true
        }

    fun restoreDefaultFocus() {
        if (physicalPreferred) focusBrowser() else { web.directHardwareInput = false; web.requestFocus() }
    }

    private fun focusBrowser() {
        val changed = !web.directHardwareInput
        if (!changed && web.hasFocus()) return
        web.directHardwareInput = true
        web.requestFocus()
        if (changed) imm.restartInput(web)
        imm.hideSoftInputFromWindow(web.windowToken, 0)
    }

    private fun focusEditor() {
        web.directHardwareInput = false
        field.showSoftInputOnFocus = !physicalMode
        field.requestFocus()
        if (physicalMode) {
            imm.hideSoftInputFromWindow(field.windowToken, 0)
        } else {
            field.post {
                if (!physicalMode && field.hasFocus()) {
                    imm.showSoftInput(field, InputMethodManager.SHOW_IMPLICIT)
                }
            }
        }
    }

    fun updateInputStatus() {
        val buffer = field.text
        val start = BaseInputConnection.getComposingSpanStart(buffer)
        val end = BaseInputConnection.getComposingSpanEnd(buffer)
        val composing = start >= 0 && end > start
        status.text = if (password) {
            if (buffer.isEmpty()) "Password: empty" else "Password: ready"
        } else {
            "Native: ${buffer.length} chars | HW: $hardwareKeys" +
                if (composing) " | composing" else ""
        }
        if (failed) status.text = "Live input stalled — click field to retry"
    }

    fun onTextChanged() {
        updateInputStatus()
        if (ready && active) field.post { sync() }
    }

    fun observeHardwareKey(event: KeyEvent) {
        if (event.action == KeyEvent.ACTION_DOWN && isHardwareKey(event)) {
            hardwareKeys++
            if (active && !physicalMode && event.device?.let {
                    !it.isVirtual && it.keyboardType == InputDevice.KEYBOARD_TYPE_ALPHABETIC
                } == true) {
                physicalMode = true
                field.showSoftInputOnFocus = false
                imm.hideSoftInputFromWindow(field.windowToken, 0)
            }
            field.post { updateInputStatus() }
        }
    }

    // Keep hardware keys intact: Android and Chromium own key semantics.
    // Genuine IME key events still use the native field.
    private fun isPhysicalKey(event: KeyEvent): Boolean =
        isHardwareKey(event) && event.flags and KeyEvent.FLAG_SOFT_KEYBOARD == 0 &&
            (event.device?.let { !it.isVirtual && it.keyboardType == InputDevice.KEYBOARD_TYPE_ALPHABETIC } == true ||
                web.directHardwareInput || hasPhysicalKeyboard())

    private fun reportUnfinishedInput() {
        pendingBrowserKeys.clear()
        finishing = false
        android.widget.Toast.makeText(field.context,
            "Native input stalled; retry the field before switching keyboards.",
            android.widget.Toast.LENGTH_SHORT).show()
    }

    private fun finishNativeInput() {
        val keys = pendingBrowserKeys.toList()
        cancel("Done")
        if (keys.isNotEmpty()) {
            focusBrowser()
            keys.forEach { web.dispatchBrowserKey(it) }
        } else if (physicalPreferred) focusBrowser() else web.requestFocus()
    }

    // The host and the SDK panel can receive keyboard events on different paths.
    // Forward only keyboard events, never controller or system buttons.
    fun routeHardwareKey(event: KeyEvent, physicalOnly: Boolean = false): Boolean {
        if (!isHardwareKey(event)) return false
        val forwarded = KeyEvent(event)
        // Explicit diagnostic native field stays a native Android test.
        val toBrowser = isPhysicalKey(event) && !(web.diagnostics && field.hasFocus() && !active && !virtualOnly)
        if (physicalOnly && !toBrowser) return false
        if (toBrowser) {
            web.post {
                if (active) {
                    // Drain any in-flight IME edit before restoring WebView focus.
                    pendingBrowserKeys.addLast(forwarded)
                    finishing = true
                    if (failed) reportUnfinishedInput() else sync()
                } else {
                    if (virtualOnly || opening || field.hasFocus()) cancel()
                    focusBrowser()
                    web.dispatchBrowserKey(forwarded)
                }
            }
            return true
        }
        if (!active && !virtualOnly && !field.hasFocus()) return false
        field.post {
            if (active || field.hasFocus()) {
                if (!field.hasFocus()) field.requestFocus()
                val handled = field.dispatchKeyEvent(forwarded)
                if (!handled && physicalMode && forwarded.action == KeyEvent.ACTION_DOWN &&
                    !forwarded.isCtrlPressed && !forwarded.isMetaPressed && !forwarded.isAltPressed) {
                    // Preserve Android's normal key handling first. Only recover unhandled printable keys.
                    val codePoint = forwarded.unicodeChar
                    if (Character.isValidCodePoint(codePoint) && !Character.isISOControl(codePoint)) {
                        val buffer = field.text
                        val start = field.selectionStart.coerceIn(0, buffer.length)
                        val end = field.selectionEnd.coerceIn(0, buffer.length)
                        buffer.replace(minOf(start, end), maxOf(start, end), String(Character.toChars(codePoint)))
                    }
                }
            }
        }
        return true
    }

    private fun isHardwareKey(event: KeyEvent): Boolean =
        !event.isSystem && event.keyCode != KeyEvent.KEYCODE_ESCAPE &&
            (event.isFromSource(InputDevice.SOURCE_KEYBOARD) ||
                event.device?.keyboardType == InputDevice.KEYBOARD_TYPE_ALPHABETIC)

    private fun begin(tapX: Float? = null, tapY: Float? = null, forceVirtual: Boolean = false, allowNoTarget: Boolean = false) {
        if (active || opening || sending) return
        val auto = tapX != null && tapY != null
        val currentPage = web.url
        // Explicit action only, on local diagnostics or an HTTPS document.
        if (!web.diagnostics && currentPage?.startsWith("https://") != true) {
            status.text = "Open a secure webpage first"
            return
        }
        val id = UUID.randomUUID().toString()
        val attempt = ++generation
        opening = true
        submit.isEnabled = false
        web.evaluateJavascript("""
            (() => {
                const el = document.activeElement;
                if (!el || el.disabled || el.readOnly) return null;
                const types = ['text','email','password','search','tel','url','number'];
                const input = el instanceof HTMLInputElement && types.includes(el.type);
                const multi = el instanceof HTMLTextAreaElement || el.isContentEditable;
                if (!input && !multi) return null;
                if (${auto}) {
                    const v = window.visualViewport;
                    const x = ${tapX?.takeIf { it.isFinite() } ?: 0f} * (v?.width || innerWidth) + (v?.offsetLeft || 0);
                    const y = ${tapY?.takeIf { it.isFinite() } ?: 0f} * (v?.height || innerHeight) + (v?.offsetTop || 0);
                    const hit = document.elementFromPoint(x,y);
                    if (!hit || !(el.contains(hit) || hit.closest('label')?.control === el)) return null;
                }
                const selection = document.getSelection();
                const range = el.isContentEditable && selection && selection.rangeCount &&
                    el.contains(selection.anchorNode) && el.contains(selection.focusNode)
                    ? selection.getRangeAt(0).cloneRange() : null;
                window.__omniumTextEntry = {id:${JSONObject.quote(id)}, el, href:location.href,
                    start:el.selectionStart, end:el.selectionEnd, range};
                return el.type === 'password' ? 'password' : multi ? 'multiline' : 'text';
            })()
        """.trimIndent()) { result ->
            if (attempt != generation) return@evaluateJavascript
            opening = false
            submit.isEnabled = true
            val kind = runCatching { JSONTokener(result ?: "null").nextValue() as? String }.getOrNull()
            if (kind == null || web.url != currentPage) {
                if (forceVirtual && allowNoTarget && web.url == currentPage) {
                    // A standalone keyboard can be summoned before choosing an editable.
                    // It does not insert text until a web field is selected.
                    virtualOnly = true
                    physicalMode = false
                    field.setText("")
                    focusEditor()
                } else if (!auto) status.text = "Click a web text field first"
                return@evaluateJavascript
            }
            ready = false
            failed = false
            finishing = false
            applied = ""
            token = id
            page = currentPage
            password = kind == "password"
            hardwareKeys = 0
            field.setText("")
            field.setSingleLine(kind != "multiline")
            field.inputType = InputType.TYPE_CLASS_TEXT or when (kind) {
                "password" -> InputType.TYPE_TEXT_VARIATION_PASSWORD or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
                "multiline" -> InputType.TYPE_TEXT_FLAG_MULTI_LINE
                else -> 0
            }
            field.imeOptions = EditorInfo.IME_ACTION_DONE or EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING
            field.hint = "Native input"
            physicalMode = !forceVirtual && hasPhysicalKeyboard()
            ready = true
            updateInputStatus()
            submit.visibility = View.GONE
            cancelButton.visibility = if (web.diagnostics) View.VISIBLE else View.GONE
            cancelButton.text = "Done"
            field.alpha = if (web.diagnostics) 1f else 0f
            focusEditor()
        }
    }

    private fun sync() {
        val id = token ?: return
        if (!ready || sending || failed) return
        if (web.url != page) {
            cancel("Page changed")
            return
        }
        val value = field.text.toString()
        if (value == applied) {
            if (finishing) finishNativeInput()
            return
        }
        val before = applied
        sending = true
        web.evaluateJavascript("""
            (() => {
                const t = window.__omniumTextEntry;
                if (!t || t.id !== ${JSONObject.quote(id)} || t.href !== location.href ||
                    !t.el.isConnected || t.el.disabled || t.el.readOnly) return false;
                const el = t.el;
                if (document.activeElement !== el && document.activeElement !== document.body) return false;
                el.focus({preventScroll:true});
                const before = ${JSONObject.quote(before)};
                const value = ${JSONObject.quote(value)};
                // Keep the unchanged prefix. Replace only the changed tail, including IME corrections.
                const oldChars = Array.from(before), newChars = Array.from(value);
                let common = 0;
                while (common < oldChars.length && common < newChars.length &&
                    oldChars[common] === newChars[common]) common++;
                const removed = oldChars.length - common;
                const added = newChars.slice(common).join('');
                if (!t.started) {
                    if (t.range && el.contains(t.range.startContainer) && el.contains(t.range.endContainer)) {
                        const selection = document.getSelection();
                        selection.removeAllRanges();
                        selection.addRange(t.range);
                    } else if (typeof t.start === 'number' && typeof el.setSelectionRange === 'function') {
                        try { el.setSelectionRange(t.start,t.end); } catch (_) {}
                    }
                }
                let inserted = true;
                if (el.closest('.cm-content')) {
                    // Reuse the document editor's own keyboard commands and structured paste.
                    // Ordinary typing is one paste; correction selects the previous native tail.
                    // Bound command count to avoid a large synchronous edit loop.
                    if (removed > 128) return false;
                    const key = (key, shiftKey=false) => !el.dispatchEvent(new KeyboardEvent('keydown', {
                        key, code:key, shiftKey, bubbles:true, cancelable:true, composed:true
                    }));
                    for (let i=0; i<removed; i++) if (!key('ArrowLeft',true)) return false;
                    if (added) {
                        const data = new DataTransfer();
                        data.setData('text/plain', added);
                        data.setData('application/x-omnium-node-text', JSON.stringify({version:1,content:[added]}));
                        inserted = !el.dispatchEvent(new ClipboardEvent('paste', {
                            clipboardData:data, bubbles:true, cancelable:true, composed:true
                        }));
                    } else if (removed) inserted = key('Backspace');
                } else if (typeof el.selectionStart === 'number' &&
                           typeof el.setSelectionRange === 'function') {
                    const end = el.selectionEnd;
                    const start = t.started ? end - before.length + oldChars.slice(0,common).join('').length : el.selectionStart;
                    if (start < 0 || (t.started && el.value.slice(end-before.length,end) !== before)) return false;
                    el.setSelectionRange(start,end);
                    inserted = document.execCommand(added ? 'insertText' : 'delete', false, added);
                } else {
                    if (removed > 128) return false;
                    for (let i=0; i<removed; i++)
                        if (!document.execCommand('delete')) return false;
                    if (added) inserted = document.execCommand('insertText', false, added);
                }
                if (inserted) t.started = true;
                return inserted;
            })()
        """.trimIndent()) { result ->
            if (token != id) return@evaluateJavascript
            sending = false
            if (result == "true") {
                applied = value
                sync()
            } else {
                failed = true
                updateInputStatus()
                if (pendingBrowserKeys.isNotEmpty()) reportUnfinishedInput()
            }
        }
    }

    fun cancel(message: String = "Native: 0 chars") {
        generation++
        pendingBrowserKeys.clear()
        val id = token
        val hadStandaloneKeyboard = virtualOnly
        virtualOnly = false
        // Drop the buffer before returning to the normal test editor.
        ready = false
        finishing = false
        failed = false
        applied = ""
        token = null
        page = null
        password = false
        opening = false
        sending = false
        submit.isEnabled = true
        if (id != null || hadStandaloneKeyboard) {
            imm.hideSoftInputFromWindow(field.windowToken, 0)
            field.setText("")
            field.clearFocus()
        }
        if (id != null) {
            // Best-effort cleanup; a new document has no saved target.
            web.evaluateJavascript("if(window.__omniumTextEntry?.id===${JSONObject.quote(id)}) delete window.__omniumTextEntry", null)
        }
        field.setSingleLine(true)
        field.inputType = InputType.TYPE_CLASS_TEXT
        field.imeOptions = EditorInfo.IME_ACTION_DONE
        field.hint = "Native Android keyboard test"
        field.alpha = if (web.diagnostics) 1f else 0f
        submit.text = "Type into web"
        submit.visibility = if (web.diagnostics) View.VISIBLE else View.GONE
        cancelButton.visibility = View.GONE
        status.text = if (message == "Native: 0 chars") "Native: ${field.text.length} chars" else message
    }
}
