package nexus.omnium.questprobe

import com.meta.spatial.core.*
import com.meta.spatial.runtime.*
import com.meta.spatial.toolkit.*
import kotlin.math.PI
import java.util.Locale

internal const val FACE_CHORD_WINDOW_MS = 100L
private const val FACE_CHORD_HOLD_MS = 120L
internal const val FACE_DISPATCH_DELAY_MS = FACE_CHORD_WINDOW_MS + FACE_CHORD_HOLD_MS + 20L
internal val faceButtonMask = ButtonBits.ButtonA or ButtonBits.ButtonB or ButtonBits.ButtonX or ButtonBits.ButtonY
private val rightChord = ButtonBits.ButtonA or ButtonBits.ButtonB
private val leftChord = ButtonBits.ButtonX or ButtonBits.ButtonY
private val gripMask = ButtonBits.ButtonSqueezeL or ButtonBits.ButtonSqueezeR
private val triggerMask = ButtonBits.ButtonTriggerL or ButtonBits.ButtonTriggerR
private val directionMask = ButtonBits.ButtonThumbLU or ButtonBits.ButtonThumbLD or
    ButtonBits.ButtonThumbLL or ButtonBits.ButtonThumbLR or ButtonBits.ButtonThumbRU or
    ButtonBits.ButtonThumbRD or ButtonBits.ButtonThumbRL or ButtonBits.ButtonThumbRR

// Raw edges are observed even when the controller is aimed away from the screen.
// One chord per complete press/release cycle. A late second press is not a chord.
internal class PanelModeChord {
    private var firstAt = 0L
    private var bothAt = -1L
    private var blocked = false
    private var previous = 0
    @Volatile var epoch = 0
        private set
    @Volatile var active = false
        private set
    @Volatile var latched = false
        private set

    fun update(buttons: Int, now: Long): Boolean {
        val faces = buttons and faceButtonMask
        if (previous == 0 && faces != 0) firstAt = now
        previous = faces
        if (faces == 0) {
            latched = false
            blocked = false
            bothAt = -1L
            return false
        }
        if (latched || blocked) return false
        // Once other input joins the gesture, require a fresh face-button cycle.
        if (buttons and (gripMask or triggerMask or directionMask) != 0) {
            blocked = true
            return false
        }
        val both = faces == rightChord || faces == leftChord
        if (!both) {
            if (bothAt >= 0L) blocked = true
            return false
        }
        if (bothAt < 0L) {
            if (now - firstAt > FACE_CHORD_WINDOW_MS) {
                blocked = true
                return false
            }
            bothAt = now
        }
        if (now - bothAt < FACE_CHORD_HOLD_MS) return false
        latched = true
        active = !active
        epoch++
        return true
    }
}

internal fun questPanelSettings(curveDegrees: Int = 0) = UIPanelSettings(
    shape = if (curveDegrees == 0) QuadShapeOptions(width = 2.4f, height = 1.35f)
        else CylinderShapeOptions(radius = (2.4 / (curveDegrees * PI / 180)).toFloat(), width = 2.4f, height = 1.35f),
    display = DpDisplayOptions(width = 1280f, height = 720f, dpi = 240),
    input = PanelInputOptions(clickButtons = triggerMask),
)

// Owns only the physical screen transform, never the web camera or its saved data.
// Called by the existing raw controller system on the SDK thread.
internal class QuestPanelPlacement(
    private val entity: Entity,
    private val panel: PanelSceneObject,
    private val viewerPose: () -> Pose,
    private val onCurveStatus: (String) -> Unit,
) {
    // pose always represents the visible panel center, independent of the
    // SDK cylinder origin (which is at the center of the cylinder).
    private var pose = Pose(Vector3(0f, 1.55f, 2.6f), Quaternion(0f, 0f, 0f))
    private var scale = 1f
    private var curve = 0
    private var cylinderRadius = 0f
    private var initialized = false
    private var awaitNeutral = false
    private var depthAnchor = Vector3(0f, 0f, 0f)
    private var depthX = 0f
    private var depthZ = 1f
    private var previousBits = 0
    private var lastTime = 0L
    private var pendingFace = 0
    private var pendingTrigger = 0
    private var triggerStartedAt = 0L
    private var editingSnap = false
    private var draftSnap = 0
    private var editOperation = Operation.MOVE
    private var suppressStickUntilNeutral = false
    private var moveSnapCm = DEFAULT_MOVE_SNAP_CM
    private var resizeSnapPercent = DEFAULT_RESIZE_SNAP_PERCENT
    private var curveSnapDegrees = DEFAULT_CURVE_SNAP_DEGREES
    private var recenterButtons = 0
    private var stickHand = 0
    private var lastStickX = 0f
    private var lastStickY = 0f
    private var nextStepAt = 0L
    private var recenterStatus = ""
    private var chordStatus = ""
    private var snap = false
    private var curveStatus = "Curve: 0°"

    private enum class Operation { MOVE, RESIZE, CURVE }
    private var operation = Operation.MOVE

    // Called on the SDK thread once the panel exists, even before panel mode.
    fun initialize() {
        if (initialized) return
        initialized = true
        recenter()
    }

    fun begin() {
        awaitNeutral = true
        previousBits = 0
        pendingFace = 0
        pendingTrigger = 0
        editingSnap = false
        suppressStickUntilNeutral = false
        recenterButtons = 0
        lastTime = 0L
        stickHand = 0
        resetStick()
        recenterStatus = ""
        chordStatus = ""
        operation = Operation.MOVE
        publishStatus()
    }

    private fun snapValue(op: Operation): Int = when (op) {
        Operation.MOVE -> moveSnapCm
        Operation.RESIZE -> resizeSnapPercent
        Operation.CURVE -> curveSnapDegrees
    }

    private fun snapLimit(op: Operation): Int = if (op == Operation.CURVE) 90 else 100

    private fun snapLabel(op: Operation, value: Int): String = when (op) {
        Operation.MOVE -> "${value} cm"
        Operation.RESIZE -> "${value}%"
        Operation.CURVE -> "${value}°"
    }

    private fun commitSnapValue(op: Operation, value: Int) {
        val bounded = value.coerceIn(1, snapLimit(op))
        when (op) {
            Operation.MOVE -> moveSnapCm = bounded
            Operation.RESIZE -> resizeSnapPercent = bounded
            Operation.CURVE -> curveSnapDegrees = bounded
        }
    }

    // Snapshot the visible panel center in the same level, viewer-relative
    // coordinate system that recenter uses. Not the cylinder's remote origin.
    private fun windowValues(): String {
        val viewer = viewerPose().removePitchAndRoll()
        val origin = viewer.t
        // Derive local axes through Pose composition so their sign matches
        // recenter's local X and +Z convention exactly.
        val right = (viewer * Pose(Vector3(1f, 0f, 0f))).t
        val front = (viewer * Pose(Vector3(0f, 0f, 1f))).t
        val panelFront = (pose * Pose(Vector3(0f, 0f, 1f))).t
        val rx = right.x - origin.x
        val rz = right.z - origin.z
        val fx = front.x - origin.x
        val fz = front.z - origin.z
        val dx = pose.t.x - origin.x
        val dz = pose.t.z - origin.z
        val x = dx * rx + dz * rz
        val y = pose.t.y - origin.y
        val z = dx * fx + dz * fz
        val px = panelFront.x - pose.t.x
        val pz = panelFront.z - pose.t.z
        val yaw = kotlin.math.atan2((px * rx + pz * rz).toDouble(),
            (px * fx + pz * fz).toDouble()) * 180.0 / PI
        return String.format(Locale.US,
            "Window (head-relative): X %+.3f m · Y %+.3f m · Z %+.3f m · Yaw %+.1f°\nScale %.3f× · Curve %d° · Snap steps %d cm / %d%% / %d°",
            x, y, z, yaw, scale, curve, moveSnapCm, resizeSnapPercent, curveSnapDegrees)
    }

    private fun publishStatus() {
        val mode = when (operation) {
            Operation.MOVE -> "Position"
            Operation.RESIZE -> "Resize"
            Operation.CURVE -> "Curvature"
        }
        if (editingSnap) {
            onCurveStatus("Snap step: ${snapLabel(editOperation, draftSnap)} · Max: ${snapLabel(editOperation, snapLimit(editOperation))}\nStick up/down: adjust · Release index: confirm")
        } else {
            onCurveStatus("Joystick: $mode · Snap ${if (snap) "ON" else "OFF"} · $curveStatus$recenterStatus$chordStatus\n${windowValues()}")
        }
    }

    private fun resetStick() {
        lastStickX = 0f
        lastStickY = 0f
        nextStepAt = 0L
        stickHand = 0
    }

    // First deflection steps immediately, then repeats at a bounded rate.
    private fun stepReady(x: Float, y: Float, now: Long, intervalMs: Long): Boolean {
        if (x != lastStickX || y != lastStickY) {
            lastStickX = x
            lastStickY = y
            nextStepAt = now + intervalMs
            return true
        }
        // Wall-clock repeat, independent of the motion delta's 50 ms cap.
        // Never replay missed steps in a burst after an expensive reshape.
        if (now < nextStepAt) return false
        nextStepAt = now + intervalMs
        return true
    }

    private fun writePose() {
        val origin = pose * Pose(Vector3(0f, 0f, -cylinderRadius * scale))
        entity.setComponent(Transform(origin))
    }

    private fun applyPose(next: Pose) {
        // Clamp the visible panel center in the fixed level reference frame,
        // never the cylinder origin. Project only the excess depth out of
        // the intended movement; sideways and vertical motion stay continuous.
        val t = next.t
        val depth = (t.x - depthAnchor.x) * depthX + (t.z - depthAnchor.z) * depthZ
        val excess = depth - depth.coerceIn(MIN_WINDOW_DEPTH, MAX_WINDOW_DEPTH)
        val bounded = if (excess == 0f) next else Pose(Vector3(
            t.x - depthX * excess, t.y, t.z - depthZ * excess), next.q)
        if (bounded != pose) {
            pose = bounded
            writePose()
        }
    }

    private fun axis(bits: Int, positive: Int, negative: Int): Float =
        (if (bits and positive != 0) 1f else 0f) - (if (bits and negative != 0) 1f else 0f)

    private fun recenter() {
        // Restore the captured visible-center pose relative to the current
        // level head pose, not to the previous room or cylinder origin.
        val reference = viewerPose().removePitchAndRoll()
        depthAnchor = reference.t
        val front = (reference * Pose(Vector3(0f, 0f, 1f))).t
        depthX = front.x - depthAnchor.x
        depthZ = front.z - depthAnchor.z
        pose = reference * Pose(Vector3(.203f, .086f, 2.519f), Quaternion(0f, -2f, 0f))
        if (scale != DEFAULT_SCALE) {
            scale = DEFAULT_SCALE
            entity.setComponent(Scale(Vector3(scale, scale, scale)))
        }
        operation = Operation.MOVE
        snap = false
        moveSnapCm = DEFAULT_MOVE_SNAP_CM
        resizeSnapPercent = DEFAULT_RESIZE_SNAP_PERCENT
        curveSnapDegrees = DEFAULT_CURVE_SNAP_DEGREES
        changeCurve(DEFAULT_CURVE)
        writePose()
        resetStick()
        recenterStatus = " · Defaults restored"
        publishStatus()
    }

    // A single face-button tap is resolved on release. The existing face chord
    // switches the outer panel mode first, so it never also toggles a sub-mode.
    private fun updateFaceMode(bits: Int, lastBits: Int) {
        val faces = bits and faceButtonMask
        val oldFaces = lastBits and faceButtonMask
        if (faces != 0) {
            if (oldFaces == 0) pendingFace = faces
            else if (faces != pendingFace) pendingFace = 0
            return
        }
        if (oldFaces == 0) return
        val requested = when (pendingFace) {
            ButtonBits.ButtonA, ButtonBits.ButtonX -> Operation.RESIZE
            ButtonBits.ButtonB, ButtonBits.ButtonY -> Operation.CURVE
            else -> null
        }
        pendingFace = 0
        if (requested != null) {
            operation = if (operation == requested) Operation.MOVE else requested
            // Start curvature in continuous mode, even if positioning used snap.
            // Index still toggles snap in every operation.
            if (operation == Operation.CURVE) snap = false
            resetStick()
            recenterStatus = ""
            publishStatus()
        }
    }

    // An index-only tap toggles snap on release. A same-hand grip+index chord
    // consumes both buttons until release, never accidentally toggling snap.
    private fun updateTriggerMode(bits: Int, lastBits: Int, recenterPair: Int, now: Long): Boolean {
        val leftPair = ButtonBits.ButtonTriggerL or ButtonBits.ButtonSqueezeL
        val rightPair = ButtonBits.ButtonTriggerR or ButtonBits.ButtonSqueezeR
        // Show raw button reception even if a chord has not been recognized.
        val nextChordStatus = when {
            bits and triggerMask != 0 && bits and gripMask != 0 -> " · Index + grip held"
            bits and triggerMask != 0 -> " · Index held"
            bits and gripMask != 0 -> " · Grip held"
            else -> ""
        }
        if (nextChordStatus != chordStatus) {
            chordStatus = nextChordStatus
            publishStatus()
        }
        if (recenterButtons == 0) {
            recenterButtons = when {
                recenterPair != 0 -> recenterPair
                bits and leftPair == leftPair -> leftPair
                bits and rightPair == rightPair -> rightPair
                else -> 0
            }
            if (recenterButtons != 0) {
                pendingTrigger = 0
                editingSnap = false
                suppressStickUntilNeutral = true
                recenter()
            }
        }
        if (recenterButtons != 0) {
            if (bits and recenterButtons == 0) recenterButtons = 0
            return true
        }
        val pressed = bits and lastBits.inv() and triggerMask
        if (pendingTrigger == 0 && pressed != 0) {
            pendingTrigger = pressed
            triggerStartedAt = now
            resetStick()
        }
        if (pendingTrigger == 0) return false
        if (bits and pendingTrigger == 0) {
            // A long press commits the preview without toggling snap.
            val wasEditing = editingSnap
            if (wasEditing) commitSnapValue(editOperation, draftSnap)
            else if (now - triggerStartedAt < 350L) snap = !snap
            pendingTrigger = 0
            editingSnap = false
            suppressStickUntilNeutral = wasEditing && bits and directionMask != 0
            resetStick()
            recenterStatus = ""
            publishStatus()
            return true
        }
        if (!editingSnap && now - triggerStartedAt >= 350L) {
            editingSnap = true
            editOperation = operation
            draftSnap = snapValue(operation)
            resetStick()
            publishStatus()
        }
        if (editingSnap) {
            val left = pendingTrigger and ButtonBits.ButtonTriggerL != 0
            val y = if (left) axis(bits, ButtonBits.ButtonThumbLU, ButtonBits.ButtonThumbLD)
                else axis(bits, ButtonBits.ButtonThumbRU, ButtonBits.ButtonThumbRD)
            if (y == 0f) resetStick()
            else if (stepReady(0f, y, now, 100L)) {
                val next = (draftSnap + y.toInt()).coerceIn(1, snapLimit(editOperation))
                if (next != draftSnap) {
                    draftSnap = next
                    publishStatus()
                }
            }
        }
        // While the index is held the stick belongs exclusively to the editor.
        return true
    }

    private fun resize(amount: Float) {
        val nextScale = (scale + amount).coerceIn(.45f, 3f)
        if (nextScale == scale) return
        scale = nextScale
        entity.setComponent(Scale(Vector3(scale, scale, scale)))
        // Keep the content's center fixed as the cylinder is resized.
        if (cylinderRadius != 0f) writePose()
    }

    private fun changeCurve(nextCurve: Int) {
        if (nextCurve == curve) return
        try {
            panel.reshape(questPanelSettings(nextCurve).toPanelConfigOptions())
            curve = nextCurve
            val applied = panel.panelShapeConfig
            cylinderRadius = if (applied != null && applied.panelShapeType == PanelShapeType.CYLINDER &&
                applied.radiusForCylinderOrSphere > 0f) applied.radiusForCylinderOrSphere else 0f
            val actualAngle = if (cylinderRadius > 0f && applied != null) {
                kotlin.math.round(applied.width / cylinderRadius * 180.0 / PI).toInt()
            } else 0
            // Reshaping may move the geometry by a full cylinder radius.
            // Keep the content's center fixed rather than the cylinder origin.
            writePose()
            curveStatus = "Curve: ${curve}° · SDK: ${applied?.panelShapeType ?: "unknown"} ${actualAngle}°"
            publishStatus()
        } catch (e: Exception) {
            curveStatus = "Curve ${nextCurve}° failed: ${e.javaClass.simpleName}"
            publishStatus()
        }
    }

    fun update(bits: Int, now: Long, leftController: Entity?, rightController: Entity?, recenterPair: Int) {
        val dt = if (lastTime == 0L) 0f else (now - lastTime).coerceIn(0L, 50L).toFloat() / 1000f
        lastTime = now
        val lastBits = previousBits
        previousBits = bits
        if (awaitNeutral) {
            val neutralMask = faceButtonMask or gripMask or triggerMask or directionMask or
                ButtonBits.ButtonThumbLClick or ButtonBits.ButtonThumbRClick
            if (bits and neutralMask != 0) return
            awaitNeutral = false
            return
        }
        // Track face releases, but do not switch the edited operation mid-gesture.
        if (pendingTrigger == 0 && bits and triggerMask == 0) updateFaceMode(bits, lastBits)
        else pendingFace = 0
        if (updateTriggerMode(bits, lastBits, recenterPair, now)) return
        if (suppressStickUntilNeutral) {
            if (bits and directionMask == 0) suppressStickUntilNeutral = false
            else return
        }
        // Thumb-click bits can be synthesized by the SDK during stick tilt.
        // Recenter only via the deliberate same-controller index+grip chord.
        val leftStick = bits and (ButtonBits.ButtonThumbLU or ButtonBits.ButtonThumbLD or
            ButtonBits.ButtonThumbLL or ButtonBits.ButtonThumbLR) != 0
        val rightStick = bits and (ButtonBits.ButtonThumbRU or ButtonBits.ButtonThumbRD or
            ButtonBits.ButtonThumbRL or ButtonBits.ButtonThumbRR) != 0
        if (!leftStick && !rightStick) {
            // One fresh screenshot-ready readout at the end of movement or
            // resize, rather than posting view updates on every render frame.
            if (lastBits and directionMask != 0) publishStatus()
            resetStick()
            return
        }
        val left = if (stickHand == 1 && leftStick) true
            else if (stickHand == 2 && rightStick) false
            else leftStick
        val hand = if (left) 1 else 2
        if (stickHand != hand) resetStick()
        stickHand = hand
        val rawX = if (left) axis(bits, ButtonBits.ButtonThumbLR, ButtonBits.ButtonThumbLL)
            else axis(bits, ButtonBits.ButtonThumbRR, ButtonBits.ButtonThumbRL)
        val y = if (left) axis(bits, ButtonBits.ButtonThumbLU, ButtonBits.ButtonThumbLD)
            else axis(bits, ButtonBits.ButtonThumbRU, ButtonBits.ButtonThumbRD)
        // The SDK exposes digital directions. When two overlap, favor vertical
        // motion; do not allow incidental X movement in cardinal snap mode.
        val x = if (operation == Operation.MOVE && snap && y != 0f) 0f else rawX
        val direction = if (y != 0f) y else x
        if (direction == 0f) { resetStick(); return }
        if (recenterStatus.isNotEmpty()) {
            recenterStatus = ""
            publishStatus()
        }
        when (operation) {
            Operation.RESIZE -> {
                if (snap) {
                    if (stepReady(0f, direction, now, 167L)) resize(direction * resizeSnapPercent / 100f)
                } else resize(direction * .6f * dt)
                return
            }
            Operation.CURVE -> {
                // reshape recreates SDK geometry. Fine-grained repeated steps
                // approximate continuous curvature without rebuilding every frame.
                val interval = if (snap) 250L else 100L
                val increment = if (snap) curveSnapDegrees else 3
                if (stepReady(0f, direction, now, interval)) {
                    changeCurve((curve + (direction * increment).toInt()).coerceIn(0, 90))
                }
                return
            }
            Operation.MOVE -> Unit
        }
        val controller = if (left) leftController else rightController
        val handPose = controller?.tryGetComponent<Transform>()?.transform ?: return
        // Only pitch steers the stick's up/down direction; X always stays horizontal.
        var pitchY = handPose.forward().y.coerceIn(-1f, 1f)
        var pitchZ = kotlin.math.sqrt((1f - pitchY * pitchY).coerceAtLeast(0f))
        if (snap) {
            // Four 90° sectors in the Y/Z plane, including reverse stick
            // directions: either depth or height, never both.
            if (kotlin.math.abs(pitchY) < pitchZ) {
                pitchY = 0f
                pitchZ = 1f
            } else {
                pitchY = if (pitchY < 0f) -1f else 1f
                pitchZ = 0f
            }
        }
        val right = pose.right()
        val forward = pose.forward()
        val amount = if (snap) {
            if (!stepReady(x, y, now, 100L)) return
            moveSnapCm / 100f
        } else 1.5f * dt
        if (amount <= 0f) return
        val distance = amount / kotlin.math.sqrt(x * x + y * y).coerceAtLeast(1f)
        val t = pose.t
        applyPose(Pose(Vector3(
            t.x + (right.x * x + forward.x * y * pitchZ) * distance,
            t.y + y * pitchY * distance,
            t.z + (right.z * x + forward.z * y * pitchZ) * distance,
        ), pose.q))
    }

    private companion object {
        const val MIN_WINDOW_DEPTH = .6f
        const val MAX_WINDOW_DEPTH = 4f
        const val DEFAULT_SCALE = 3f
        const val DEFAULT_CURVE = 90
        const val DEFAULT_MOVE_SNAP_CM = 15
        const val DEFAULT_RESIZE_SNAP_PERCENT = 10
        const val DEFAULT_CURVE_SNAP_DEGREES = 15
    }
}
