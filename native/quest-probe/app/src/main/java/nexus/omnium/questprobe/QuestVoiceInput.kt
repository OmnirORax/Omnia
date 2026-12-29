package nexus.omnium.questprobe

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.widget.Toast
import org.json.JSONObject

/**
 * One explicit, bounded on-device dictation session. Chromium remains focused;
 * only the final transcript is inserted, at its current caret.
 */
class QuestVoiceInput(
    private val activity: Activity,
    private val web: ProbeWebView,
    private val fallback: () -> Unit,
) {
    private val main = Handler(Looper.getMainLooper())
    private var recognizer: SpeechRecognizer? = null
    private var target: String? = null
    private var page: String? = null
    private var timeout: Runnable? = null
    private var stopping = false
    private var closed = false

    fun request(id: String) {
        val url = web.url
        activity.runOnUiThread {
            if (closed) return@runOnUiThread
            if (target == id && recognizer != null) {
                if (!stopping) {
                    stopping = true
                    runCatching { recognizer?.stopListening() }.onFailure { end() }
                }
                return@runOnUiThread
            }
            end()
            if (!SpeechRecognizer.isOnDeviceRecognitionAvailable(activity)) {
                clearTarget(id, url)
                toast("On-device dictation unavailable. Use the system keyboard microphone.")
                web.post { fallback() }
                return@runOnUiThread
            }
            if (activity.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                clearTarget(id, url)
                activity.requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), 731)
                toast("Allow microphone access, then click the stick again.")
                return@runOnUiThread
            }
            val engine = runCatching { SpeechRecognizer.createOnDeviceSpeechRecognizer(activity) }.getOrNull()
            if (engine == null) {
                clearTarget(id, url)
                toast("Could not start dictation.")
                return@runOnUiThread
            }
            recognizer = engine
            target = id
            page = url
            stopping = false
            engine.setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) {
                    if (recognizer === engine) toast("Listening — type or speak")
                }
                override fun onBeginningOfSpeech() = Unit
                override fun onRmsChanged(rmsdB: Float) = Unit
                override fun onBufferReceived(buffer: ByteArray?) = Unit
                override fun onEndOfSpeech() = Unit
                override fun onPartialResults(partialResults: Bundle?) = Unit
                override fun onEvent(eventType: Int, params: Bundle?) = Unit
                override fun onResults(results: Bundle?) {
                    if (recognizer !== engine) return
                    val text = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull().orEmpty()
                    end(text)
                }
                override fun onError(error: Int) {
                    if (recognizer !== engine) return
                    end()
                    if (error != SpeechRecognizer.ERROR_NO_MATCH && error != SpeechRecognizer.ERROR_SPEECH_TIMEOUT)
                        toast("Dictation unavailable ($error). Retry or use the system keyboard mic.")
                }
            })
            // SpeechRecognizer is utterance-based, not a continuous background microphone.
            val task = Runnable { if (recognizer === engine) end() }
            timeout = task
            main.postDelayed(task, 30_000)
            runCatching {
                engine.startListening(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-US")
                })
            }.onFailure { end(); toast("Could not start dictation.") }
        }
    }

    private fun toast(message: String) {
        Toast.makeText(activity, message, Toast.LENGTH_SHORT).show()
    }

    private fun clearTarget(id: String, url: String?, text: String = "") {
        web.post {
            if (web.url != url) return@post
            val value = if (web.directHardwareInput && !web.diagnostics) text else ""
            web.evaluateJavascript("window.__omniumQuestMouse?.finishVoice(${JSONObject.quote(id)},${JSONObject.quote(value)})") { result ->
                if (value.isNotEmpty() && result != "true")
                    main.post { toast("Dictation discarded: text field changed.") }
            }
        }
    }

    private fun end(text: String = "") {
        timeout?.let { main.removeCallbacks(it) }
        timeout = null
        val id = target
        val url = page
        target = null
        page = null
        stopping = false
        val old = recognizer
        recognizer = null
        if (old != null) {
            runCatching { old.cancel() }
            runCatching { old.destroy() }
        }
        if (id != null) clearTarget(id, url, text)
    }

    fun cancel() { activity.runOnUiThread { end() } }
    fun close() { activity.runOnUiThread { closed = true; end() } }
}
