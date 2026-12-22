package nexus.omnium.questprobe

import android.os.Bundle
import android.os.SystemClock
import android.view.Gravity
import android.view.View
import android.widget.FrameLayout
import android.graphics.Bitmap
import android.text.Editable
import android.text.TextWatcher
import android.widget.EditText
import android.view.inputmethod.InputMethodManager
import android.content.Context
import android.content.Intent
import android.content.ActivityNotFoundException
import android.net.Uri
import android.widget.Toast
import android.view.WindowManager
import android.view.KeyEvent
import android.view.InputDevice
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.TextView
import com.meta.spatial.core.*
import com.meta.spatial.runtime.*
import com.meta.spatial.toolkit.*
import com.meta.spatial.toolkit.dsl.entityId
import com.meta.spatial.vr.InputSystem
import com.meta.spatial.vr.LocomotionSystem
import com.meta.spatial.vr.VRFeature
import com.meta.spatial.vr.VrInputSystemType

private val buttons = linkedMapOf(
    ButtonBits.ButtonTriggerL to "L trigger", ButtonBits.ButtonTriggerR to "R trigger",
    ButtonBits.ButtonSqueezeL to "L grip", ButtonBits.ButtonSqueezeR to "R grip",
    ButtonBits.ButtonX to "X", ButtonBits.ButtonY to "Y",
    ButtonBits.ButtonA to "A", ButtonBits.ButtonB to "B",
    ButtonBits.ButtonThumbLClick to "L stick", ButtonBits.ButtonThumbRClick to "R stick",
    ButtonBits.ButtonThumbLU to "L up", ButtonBits.ButtonThumbLD to "L down",
    ButtonBits.ButtonThumbLL to "L left", ButtonBits.ButtonThumbLR to "L right",
    ButtonBits.ButtonThumbRU to "R up", ButtonBits.ButtonThumbRD to "R down",
    ButtonBits.ButtonThumbRL to "R left", ButtonBits.ButtonThumbRR to "R right",
)
private val mask = buttons.keys.fold(0) { a, b -> a or b }
// DOM button numbering, identical to xrControllerMouse.ts. Triggers remain native.
private val controllerMouseButtons = linkedMapOf(
    ButtonBits.ButtonSqueezeL to 2, ButtonBits.ButtonSqueezeR to 2,
    ButtonBits.ButtonThumbLClick to 1, ButtonBits.ButtonThumbRClick to 1,
    ButtonBits.ButtonX to 3, ButtonBits.ButtonA to 3,
    ButtonBits.ButtonY to 4, ButtonBits.ButtonB to 4,
)
private val controllerMouseMask = controllerMouseButtons.keys.fold(0) { a, b -> a or b }
private val stickDirections = mapOf(
    ButtonBits.ButtonThumbLClick to (ButtonBits.ButtonThumbLU or ButtonBits.ButtonThumbLD or
        ButtonBits.ButtonThumbLL or ButtonBits.ButtonThumbLR),
    ButtonBits.ButtonThumbRClick to (ButtonBits.ButtonThumbRU or ButtonBits.ButtonThumbRD or
        ButtonBits.ButtonThumbRL or ButtonBits.ButtonThumbRR),
)
private val stickClickMask = stickDirections.keys.fold(0) { a, b -> a or b }
private val stickDirectionMask = stickDirections.values.fold(0) { a, b -> a or b }
private fun names(bits: Int) = buttons.filterKeys { bits and it != 0 }.values.joinToString(", ").ifEmpty { "none" }

// Observe input independently of Android's panel click handling.
private class RawControllerProbe(private val report: (String) -> Unit, private val input: (Int, Entity?, Entity?, Int) -> Unit) : SystemBase() {
    private var previous = 0
    private var seen = 0
    private var last = ""
    override fun execute() {
        var current = 0
        var recenterPair = 0
        var leftController: Entity? = null
        var rightController: Entity? = null
        Query.where { has(Controller.id) }.eval().forEach { entity ->
            if (entity.isLocal()) {
                val controller = entity.getComponent<Controller>()
                if (controller.isActive) {
                    current = current or controller.buttonState
                    // Detect both physical triggers on the same controller entity,
                    // before merging left/right raw states.
                    val index = controller.buttonState and (ButtonBits.ButtonTriggerL or ButtonBits.ButtonTriggerR)
                    val grip = controller.buttonState and (ButtonBits.ButtonSqueezeL or ButtonBits.ButtonSqueezeR)
                    if (index != 0 && grip != 0) recenterPair = index or grip
                    if (controller.buttonState and (ButtonBits.ButtonSqueezeL or ButtonBits.ButtonTriggerL or stickDirections.getValue(ButtonBits.ButtonThumbLClick)) != 0) leftController = entity
                    if (controller.buttonState and (ButtonBits.ButtonSqueezeR or ButtonBits.ButtonTriggerR or stickDirections.getValue(ButtonBits.ButtonThumbRClick)) != 0) rightController = entity
                }
            }
        }
        current = current and mask
        input(current, leftController, rightController, recenterPair)
        if (previous != current) {
            val changed = previous xor current
            seen = seen or current
            val down = changed and current
            val up = changed and current.inv()
            last = "Down: ${names(down)} / Up: ${names(up)}"
            previous = current
            report("$last  |  Seen: ${names(seen)}")
        }
    }
}

class QuestProbeActivity : AppSystemActivity() {
    @Volatile private var rawView: TextView? = null
    @Volatile private var panelWeb: ProbeWebView? = null
    @Volatile private var panelEditor: EditText? = null
    @Volatile private var panelTextEntry: NativeWebTextEntry? = null
    @Volatile private var nativeKeyFocus = false
    private val panelChord = PanelModeChord()
    @Volatile private var panelPlacement: QuestPanelPlacement? = null
    @Volatile private var panelModeHint: View? = null
    private var panelReport = ""
    @Volatile private var voiceInput: QuestVoiceInput? = null

    private fun onRawControllerState(bits: Int, leftController: Entity?, rightController: Entity?, recenterPair: Int) {
        val placement = panelPlacement ?: return
        placement.initialize()
        if (!panelChord.active && !panelChord.latched && bits and faceButtonMask == 0) {
            panelChord.update(bits, 0L)
            return
        }
        val now = SystemClock.uptimeMillis()
        if (panelChord.update(bits, now)) {
            val active = panelChord.active
            if (active) voiceInput?.cancel()
            placement.begin()
            panelWeb?.let { web -> web.post {
                web.setPanelInputMode(active)
                panelModeHint?.visibility = if (active) View.VISIBLE else View.GONE
                panelReport = ""
                if (active) web.evaluateJavascript("window.__omniumQuestMouse?.diagnostics()", { raw ->
                    val report = runCatching { org.json.JSONTokener(raw ?: "null").nextValue() as? String }.getOrNull()
                    if (panelChord.active) {
                        panelReport = "\n" + web.releaseDiagnostics() + "\n" + (report ?: "Timing report unavailable — return to Omnium and retry")
                        (panelModeHint as? TextView)?.append(panelReport)
                    }
                })
            } }
        } else if (panelChord.active && !panelChord.latched) {
            placement.update(bits, now, leftController, rightController, recenterPair)
        }
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        val web = panelWeb
        val edit = panelEditor
        web?.noteControllerModifiers(event)
        if (panelTextEntry?.handleShortcut(event) == true) return true
        val escape = event.keyCode == KeyEvent.KEYCODE_ESCAPE ||
            (event.keyCode == KeyEvent.KEYCODE_BACK && event.flags and KeyEvent.FLAG_FALLBACK != 0 &&
                event.isFromSource(InputDevice.SOURCE_KEYBOARD))
        if (escape && web != null) {
            // Android can retry an unhandled Escape as Back, which leaves the VR activity.
            // Always consume Escape at the host; route to the focused panel instead.
            val forwarded = if (event.keyCode == KeyEvent.KEYCODE_ESCAPE) KeyEvent(event) else
                KeyEvent(event.downTime, event.eventTime, event.action, KeyEvent.KEYCODE_ESCAPE,
                    event.repeatCount, event.metaState, event.deviceId, event.scanCode,
                    event.flags and KeyEvent.FLAG_FALLBACK.inv(), event.source)
            val nativeFocused = nativeKeyFocus
            web.post {
                if (nativeFocused && forwarded.action == KeyEvent.ACTION_DOWN) {
                    panelTextEntry?.cancel()
                    edit?.clearFocus()
                    panelTextEntry?.restoreDefaultFocus()
                } else if (!nativeFocused) web.dispatchKeyEvent(forwarded)
            }
            return true
        }
        // Route physical keys unchanged to the real WebView editor, including
        // modifier combinations. Virtual IME input continues through its own field.
        val entry = panelTextEntry
        if (entry?.routeHardwareKey(event) == true) return true
        return super.dispatchKeyEvent(event)
    }

    override fun registerFeatures(): List<SpatialFeature> =
        listOf(VRFeature(this, inputSystemType = VrInputSystemType.SIMPLE_CONTROLLER))

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // The immersive host itself is not a text editor. Let the panel's IME own input focus.
        window.addFlags(WindowManager.LayoutParams.FLAG_ALT_FOCUSABLE_IM)
        systemManager.registerSystem(RawControllerProbe({ message ->
            if (panelWeb?.diagnostics == true) rawView?.let { view -> view.post { view.text = message } }
        }, ::onRawControllerState))
    }

    override fun onPause() {
        voiceInput?.cancel()
        super.onPause()
    }

    override fun onDestroy() {
        voiceInput?.close()
        super.onDestroy()
    }

    override fun onSceneReady() {
        super.onSceneReady()
        // The SDK's default joystick teleport moves the viewer on stick release,
        // even outside our panel mode. Omnium owns the stick in both modes.
        systemManager.findSystem<LocomotionSystem>().enableLocomotion(false)
        // Keep the native ray available across the full movable, scaled panel.
        val input = systemManager.findSystem<InputSystem>()
        input.maxPointerDistance = maxOf(input.maxPointerDistance, 20f)
        scene.setReferenceSpace(ReferenceSpace.LOCAL_FLOOR)
        Entity.createPanelEntity(
            R.layout.probe_panel,
            Transform(Pose(Vector3(0f, 1.55f, 2.6f), Quaternion(0f, 0f, 0f))),
        )
    }

    override fun registerPanels(): List<PanelRegistration> = listOf(
        LayoutXMLPanelRegistration(
            registrationId = R.layout.probe_panel,
            layoutIdCreator = { R.layout.probe_panel },
            settingsCreator = { questPanelSettings() },
            panelSetupWithRootView = { root, panel, entity ->
                rawView = root.findViewById<TextView>(R.id.raw)
                val ray = root.findViewById<TextView>(R.id.ray)
                val web = root.findViewById<ProbeWebView>(R.id.web)
                val mouseScript = assets.open("controller-mouse.js").bufferedReader().use { it.readText() }
                val panelModeControls = "PANEL MODE v0.41 · A/X: toggle resize · B/Y: toggle curve\nStick: active operation · Index: tap snap / hold adjust · Index + grip: restore defaults · Hold A+B / X+Y: return"
                // Visible only while the controller is operating the physical screen.
                val hint = TextView(root.context).apply {
                    text = panelModeControls + "\nJoystick: Position · Snap OFF · Curve 0°"
                    setTextColor(android.graphics.Color.WHITE)
                    setBackgroundColor(0xE6101622.toInt())
                    textSize = 18f
                    setPadding(16, 8, 16, 8)
                    gravity = Gravity.CENTER
                    visibility = View.GONE
                }
                (web.parent as FrameLayout).addView(hint, FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.TOP))
                panelModeHint = hint
                panelPlacement = QuestPanelPlacement(entity, panel, { scene.getViewerPose() }) { status ->
                    hint.post { hint.text = panelModeControls + "\n" + status + panelReport }
                }
                panel.addInputListener(object : InputListener {
                    private val acceptedStickClicks = mutableMapOf<String, Int>()
                    private val keyboardChordSources = mutableSetOf<String>()
                    private var observedEpoch = 0
                    override fun onInput(receiver: SceneObject, hitInfo: HitInfo, sourceOfInput: Entity,
                        changed: Int, buttonState: Int, downTime: Long): Boolean {
                        if (observedEpoch != panelChord.epoch) {
                            observedEpoch = panelChord.epoch
                            acceptedStickClicks.clear()
                            keyboardChordSources.clear()
                        }
                        if (panelChord.active) return true
                        val relevant = changed and mask
                        if (relevant != 0 && web.diagnostics) {
                            val uv = hitInfo.textureCoordinate
                            val message = "Panel ray: ${names(relevant)} | held: ${names(buttonState and mask)} | UV: ${uv.x}, ${uv.y}"
                            ray.post { ray.text = message }
                        }
                        // Both triggers must come from this same physical controller.
                        // Latch until both are released, independent of edge order.
                        val chordMask = ButtonBits.ButtonTriggerL or ButtonBits.ButtonTriggerR or
                            ButtonBits.ButtonSqueezeL or ButtonBits.ButtonSqueezeR
                        if (changed and chordMask != 0 && !web.diagnostics) {
                            val source = sourceOfInput.entityId.toString()
                            val raw = runCatching { sourceOfInput.getComponent<Controller>().buttonState }.getOrDefault(0)
                            val state = buttonState or raw
                            val leftPair = ButtonBits.ButtonTriggerL or ButtonBits.ButtonSqueezeL
                            val rightPair = ButtonBits.ButtonTriggerR or ButtonBits.ButtonSqueezeR
                            if (buttonState and chordMask == 0) {
                                if (keyboardChordSources.remove(source)) web.post { web.endKeyboardChord(source) }
                            } else if (changed and buttonState and chordMask != 0 &&
                                (state and leftPair == leftPair || state and rightPair == rightPair) &&
                                keyboardChordSources.add(source)) {
                                val uv = hitInfo.textureCoordinate
                                val u = uv.x
                                val v = uv.y
                                if (u.isFinite() && v.isFinite())
                                    web.post { if (!panelChord.active) web.keyboardChord(source, u, v, root) }
                            }
                        }
                        val mapped = changed and controllerMouseMask
                        val directionChanged = changed and stickDirectionMask != 0
                        if (mapped != 0 || directionChanged) {
                            val uv = hitInfo.textureCoordinate
                            val u = uv.x
                            val v = uv.y
                            val source = sourceOfInput.entityId.toString()
                            var accepted = acceptedStickClicks[source] ?: 0
                            // The SDK can report thumb-click bits during directional movement.
                            // Consult the raw controller state on potential presses as well.
                            val raw = if (mapped and stickClickMask != 0)
                                runCatching { sourceOfInput.getComponent<Controller>().buttonState }.getOrDefault(0)
                            else 0
                            val directions = buttonState or raw
                            for ((click, movement) in stickDirections) {
                                if (directions and movement != 0 && accepted and click != 0) {
                                    accepted = accepted and click.inv()
                                    web.post { web.cancelControllerMouseButton(source, click) }
                                }
                            }
                            if (u.isFinite() && v.isFinite()) {
                                controllerMouseButtons.forEach { (bit, button) ->
                                    if (mapped and bit == 0) return@forEach
                                    val down = buttonState and bit != 0
                                    val movement = stickDirections[bit]
                                    if (movement != null) {
                                        if (down) {
                                            // Only a centered physical stick press is MB3.
                                            if (directions and movement != 0 || accepted and bit != 0)
                                                return@forEach
                                            accepted = accepted or bit
                                        } else {
                                            if (accepted and bit == 0) return@forEach
                                            accepted = accepted and bit.inv()
                                        }
                                    }
                                    if (bit and faceButtonMask != 0) {
                                        if (panelChord.latched) return@forEach
                                        val epoch = panelChord.epoch
                                        web.post {
                                            web.deferredFaceEdge(source, bit, button, down, u, v, root) {
                                                panelChord.epoch == epoch && !panelChord.active && !panelChord.latched
                                            }
                                        }
                                    } else {
                                        web.post { if (!panelChord.active) web.controllerMouseEdge(source, bit, button, down, u, v, root) }
                                    }
                                }
                            }
                            if (accepted == 0) acceptedStickClicks.remove(source)
                            else acceptedStickClicks[source] = accepted
                        }
                        // Observe button edges without consuming any SDK input, as before.
                        // In particular, keep the original thumbstick/scroll path intact.
                        return false
                    }
                    override fun stopInput(receiver: SceneObject, sourceOfInput: Entity, downTime: Long) {
                        // A button released away from the panel must never leave a stuck drag.
                        val source = sourceOfInput.entityId.toString()
                        acceptedStickClicks.remove(source)
                        keyboardChordSources.remove(source)
                        web.post { web.endKeyboardChord(source); web.cancelControllerMouse(source) }
                    }
                })
                val nativeField = root.findViewById<EditText>(R.id.native_keyboard_test)
                val nativeCount = root.findViewById<TextView>(R.id.native_count)
                val nativeEntry = NativeWebTextEntry(web, nativeField,
                    root.findViewById<Button>(R.id.native_transfer),
                    root.findViewById<Button>(R.id.native_cancel), nativeCount,
                    root.findViewById<Button>(R.id.keyboard_mode))
                val voice = QuestVoiceInput(this@QuestProbeActivity, web) { nativeEntry.openVirtualKeyboard() }
                voiceInput?.close()
                voiceInput = voice
                web.onVoiceRequest = voice::request
                web.voiceAllowed = { nativeEntry.physicalPreferred }
                web.onVoiceCancel = voice::cancel
                web.onKeyboardChord = { voice.cancel(); nativeEntry.toggleFieldKeyboard() }
                panelWeb = web
                panelEditor = nativeField
                panelTextEntry = nativeEntry
                nativeField.onFocusChangeListener = android.view.View.OnFocusChangeListener { _, focused ->
                    nativeKeyFocus = focused
                }
                nativeKeyFocus = nativeField.hasFocus()
                nativeField.setOnKeyListener { _, code, event ->
                    if (nativeEntry.handleShortcut(event)) return@setOnKeyListener true
                    if (nativeEntry.routeHardwareKey(event, physicalOnly = true)) return@setOnKeyListener true
                    nativeEntry.observeHardwareKey(event)
                    if (code != KeyEvent.KEYCODE_ESCAPE) false else {
                        if (event.action == KeyEvent.ACTION_DOWN) {
                            nativeEntry.cancel()
                            nativeField.clearFocus()
                            nativeEntry.restoreDefaultFocus()
                        }
                        true
                    }
                }
                nativeField.addTextChangedListener(object : TextWatcher {
                    override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
                    override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {
                        nativeEntry.onTextChanged()
                    }
                    override fun afterTextChanged(s: Editable?) {}
                })
                val imeStatus = root.findViewById<TextView>(R.id.ime_status)
                web.onImeStatus = { imeStatus.text = it }
                val mode = root.findViewById<Button>(R.id.ime_mode)
                mode.setOnClickListener {
                    if (nativeEntry.active) return@setOnClickListener
                    when {
                        web.nativeIme -> { web.nativeIme = false; web.directIme = false }
                        !web.directIme -> web.directIme = true
                        else -> { web.nativeIme = true; web.directIme = false }
                    }
                    mode.text = when {
                        web.nativeIme -> "IME: native"
                        web.directIme -> "IME: direct"
                        else -> "IME: normal"
                    }
                    web.resetImeCounts()
                    if (web.hasFocus()) {
                        val imm = web.context.getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager
                        imm.restartInput(web)
                    }
                }
                web.settings.apply {
                    javaScriptEnabled = true
                    domStorageEnabled = true
                    allowFileAccess = false
                    allowContentAccess = false
                    useWideViewPort = true
                    // Honor the site's own viewport rather than WebView's overview zoom.
                    loadWithOverviewMode = false
                    textZoom = 100
                    setSupportZoom(false)
                    userAgentString = "${userAgentString} OmniumQuest/1"
                }
                web.webChromeClient = WebChromeClient()
                web.webViewClient = object : WebViewClient() {
                    override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
                        voice.cancel()
                        nativeEntry.cancel()
                        web.directHardwareInput = nativeEntry.physicalPreferred
                        web.cancelControllerMouse()
                        super.onPageStarted(view, url, favicon)
                    }
                    override fun onPageFinished(view: WebView, url: String) {
                        super.onPageFinished(view, url)
                        if (web.diagnostics || url.startsWith("https://")) web.evaluateJavascript(mouseScript, null)
                    }
                    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
                        request.url.scheme != "https"
                }
                val header = root.findViewById<android.view.View>(R.id.probe_header)
                val diagnosticMargin = (web.layoutParams as android.widget.FrameLayout.LayoutParams).topMargin
                val diagnosticViews = listOf(header, ray, imeStatus, nativeCount,
                    root.findViewById<Button>(R.id.keyboard_mode))
                fun setDiagnosticChrome(visible: Boolean) {
                    diagnosticViews.forEach { it.visibility = if (visible) android.view.View.VISIBLE else android.view.View.GONE }
                    // Keep the native field at its proven size behind the WebView, rather
                    // than hiding or collapsing the actual Android IME focus target.
                    web.layoutParams = (web.layoutParams as android.widget.FrameLayout.LayoutParams).apply {
                        topMargin = if (visible) diagnosticMargin else 0
                    }
                }
                fun showDiagnostics() {
                    web.diagnostics = true
                    nativeEntry.cancel()
                    setDiagnosticChrome(true)
                    web.resetImeCounts()
                    val html = assets.open("diagnostics.html").bufferedReader().use { it.readText() }
                    web.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null)
                }
                fun showOmnium() {
                    web.diagnostics = false
                    nativeEntry.cancel()
                    setDiagnosticChrome(false)
                    web.nativeIme = true
                    web.directIme = false
                    mode.text = "IME: native"
                    nativeEntry.restoreDefaultFocus()
                    web.loadUrl(BuildConfig.OMNIUM_SITE_URL)
                }
                nativeEntry.onToggleDiagnostics = { if (web.diagnostics) showOmnium() else showDiagnostics() }
                root.findViewById<Button>(R.id.diagnostics).setOnClickListener { showDiagnostics() }
                root.findViewById<Button>(R.id.omnium).setOnClickListener { showOmnium() }
                root.findViewById<Button>(R.id.updates).setOnClickListener {
                    val url = BuildConfig.OMNIUM_UPDATE_URL
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                    } catch (_: ActivityNotFoundException) {
                        Toast.makeText(this, "Open $url in Quest Browser", Toast.LENGTH_LONG).show()
                    }
                }
                showOmnium()
            },
        )
    )
}
