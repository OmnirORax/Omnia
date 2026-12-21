package nexus.omnium.questprobe

import android.content.Context
import android.text.InputType
import android.view.View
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
 * a real Android EditText. Only Insert/Done sends the buffer to the selected
 * editor in the current document. No clipboard, injected native JS interface,
 * text logging, storage, or background monitoring.
 */
class NativeWebTextEntry(
    private val web: ProbeWebView,
    private val field: EditText,
    private val submit: Button,
    private val cancelButton: Button,
    private val status: TextView,
) {
    private val imm = field.context.getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager
    private var token: String? = null
    private var page: String? = null
    private var opening = false
    private var sending = false
    private var generation = 0
    val active: Boolean get() = token != null

    init {
        submit.setOnClickListener {
            if (active) insert() else begin()
        }
        cancelButton.setOnClickListener { cancel() }
        web.onEditorTap = { x, y -> if (!active) begin(x, y) }
        field.setOnEditorActionListener { _, action, _ ->
            if (active && action == EditorInfo.IME_ACTION_DONE) {
                insert()
                true
            } else false
        }
    }

    private fun begin(tapX: Float? = null, tapY: Float? = null) {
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
                if (!auto) status.text = "Click a web text field first"
                return@evaluateJavascript
            }
            token = id
            page = currentPage
            field.setText("")
            field.setSingleLine(kind != "multiline")
            field.inputType = InputType.TYPE_CLASS_TEXT or when (kind) {
                "password" -> InputType.TYPE_TEXT_VARIATION_PASSWORD or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
                "multiline" -> InputType.TYPE_TEXT_FLAG_MULTI_LINE
                else -> 0
            }
            field.imeOptions = EditorInfo.IME_ACTION_DONE or EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING
            field.hint = "Type here, then Done"
            status.text = "Native text entry"
            submit.text = "Insert"
            cancelButton.visibility = View.VISIBLE
            field.requestFocus()
            field.post {
                if (token == id) imm.showSoftInput(field, InputMethodManager.SHOW_IMPLICIT)
            }
        }
    }

    private fun insert() {
        val id = token ?: return
        if (sending) return
        if (web.url != page) {
            cancel("Page changed; text discarded")
            return
        }
        val value = field.text.toString()
        sending = true
        submit.isEnabled = false
        imm.hideSoftInputFromWindow(field.windowToken, 0)
        web.evaluateJavascript("""
            (() => {
                const t = window.__omniumTextEntry;
                if (!t || t.id !== ${JSONObject.quote(id)} || t.href !== location.href ||
                    !t.el.isConnected || t.el.disabled || t.el.readOnly) return false;
                const el = t.el;
                if (document.activeElement !== el && document.activeElement !== document.body) return false;
                el.focus({preventScroll:true});
                if (t.range && el.contains(t.range.startContainer) && el.contains(t.range.endContainer)) {
                    const selection = document.getSelection();
                    selection.removeAllRanges();
                    selection.addRange(t.range);
                } else if (typeof t.start === 'number' && typeof el.setSelectionRange === 'function') {
                    try { el.setSelectionRange(t.start,t.end); } catch (_) {}
                }
                const value = ${JSONObject.quote(value)};
                if (!value) return true;
                let inserted;
                if (el.closest('.cm-content')) {
                    // Omnium's document editor owns its model and selection.
                    // Invoke its existing structured paste command, not a DOM mutation.
                    const data = new DataTransfer();
                    data.setData('text/plain', value);
                    data.setData('application/x-omnium-node-text', JSON.stringify({version:1,content:[value]}));
                    inserted = !el.dispatchEvent(new ClipboardEvent('paste', {
                        clipboardData:data, bubbles:true, cancelable:true, composed:true
                    }));
                } else {
                    inserted = document.execCommand('insertText', false, value);
                }
                if (inserted) delete window.__omniumTextEntry;
                return inserted;
            })()
        """.trimIndent()) { result ->
            if (token != id) return@evaluateJavascript
            sending = false
            submit.isEnabled = true
            if (result == "true") {
                cancel("Inserted")
                web.requestFocus()
            } else {
                status.text = "Not inserted. Cancel or retry."
            }
        }
    }

    fun cancel(message: String = "Native: 0 chars") {
        generation++
        val id = token
        // Drop the buffer before returning to the normal test editor.
        token = null
        page = null
        opening = false
        sending = false
        submit.isEnabled = true
        if (id != null) {
            imm.hideSoftInputFromWindow(field.windowToken, 0)
            field.setText("")
            field.clearFocus()
            // Best-effort cleanup; a new document has no saved target.
            web.evaluateJavascript("if(window.__omniumTextEntry?.id===${JSONObject.quote(id)}) delete window.__omniumTextEntry", null)
        }
        field.setSingleLine(true)
        field.inputType = InputType.TYPE_CLASS_TEXT
        field.imeOptions = EditorInfo.IME_ACTION_DONE
        field.hint = "Native Android keyboard test"
        submit.text = "Type into web"
        cancelButton.visibility = View.GONE
        status.text = if (message == "Native: 0 chars") "Native: ${field.text.length} chars" else message
    }
}
