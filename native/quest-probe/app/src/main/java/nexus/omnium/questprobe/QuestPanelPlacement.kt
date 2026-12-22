package nexus.omnium.questprobe

import com.meta.spatial.core.*
import com.meta.spatial.runtime.*
import com.meta.spatial.toolkit.*
import kotlin.math.PI

internal const val FACE_CHORD_WINDOW_MS = 100L
internal const val FACE_DISPATCH_DELAY_MS = 130L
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
            return false
        }
        // Never take ownership of an ongoing mouse or stick gesture.
        if (latched || buttons and (gripMask or triggerMask or directionMask) != 0) return false
        if ((faces == rightChord || faces == leftChord) && now - firstAt <= FACE_CHORD_WINDOW_MS) {
            latched = true
            active = !active
            epoch++
            return true
        }
        return false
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
    private var cornerWidth = 2.4f
    private var cornerDepth = 0f
    private var previousBits = 0
    private var lastTime = 0L
    private var curveStart = 0
    private var curveStartHandX = 0f
    private var curveRight = Vector3(1f, 0f, 0f)
    private var curveTravel = 1f

    private enum class Gesture { NONE, MOVE, RESIZE, CURVE }
    private var gesture = Gesture.NONE
    private var gestureHand = 0
    private var startPose = pose
    private var startPointer: Vector3? = null
    private var startScale = 1f
    private var cornerX = 1f
    private var cornerY = 1f

    fun begin() {
        previousBits = 0
        lastTime = 0L
        endGesture()
    }

    private fun endGesture() {
        gesture = Gesture.NONE
        gestureHand = 0
        startPointer = null
    }

    private fun writePose() {
        val origin = pose * Pose(Vector3(0f, 0f, -cylinderRadius * scale))
        entity.setComponent(Transform(origin))
    }

    private fun applyPose(next: Pose) {
        if (next != pose) {
            pose = next
            writePose()
        }
    }

    private fun axis(bits: Int, positive: Int, negative: Int): Float =
        (if (bits and positive != 0) 1f else 0f) - (if (bits and negative != 0) 1f else 0f)

    // Intersect the controller ray with the fixed starting panel plane.
    // Avoid a divergent intersection if the ray is parallel or pointing away.
    private fun planePointer(handPose: Pose, frame: Pose): Vector3? {
        val local = frame.inverse() * handPose
        val ray = local.forward()
        if (kotlin.math.abs(ray.z) < 0.02f) return null
        val distance = -local.t.z / ray.z
        if (distance < 0f || distance > 8f) return null
        return Vector3(local.t.x + ray.x * distance, local.t.y + ray.y * distance, 0f)
    }

    private fun resizeFromCorner(handPose: Pose) {
        val cornerPlane = startPose * Pose(Vector3(0f, 0f, cornerDepth * startScale))
        val pointer = planePointer(handPose, cornerPlane) ?: return
        val initial = startPointer
        if (initial == null) {
            startPointer = pointer
            // Nearest corner of the current window, with the opposite corner fixed.
            cornerX = if (pointer.x >= 0f) 1f else -1f
            cornerY = if (pointer.y >= 0f) 1f else -1f
            return
        }
        // Project displacement onto the corner diagonal to retain aspect ratio.
        val w = cornerWidth
        val h = 1.35f
        val delta = ((pointer.x - initial.x) * cornerX * w +
            (pointer.y - initial.y) * cornerY * h) / (w * w + h * h)
        val nextScale = (startScale + delta).coerceIn(.45f, 3f)
        if (nextScale == scale) return
        scale = nextScale
        val ds = scale - startScale
        pose = startPose * Pose(Vector3(cornerX * w * ds / 2f, cornerY * h * ds / 2f, -cornerDepth * ds))
        entity.setComponent(Scale(Vector3(scale, scale, scale)))
        writePose()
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
            val halfAngle = if (cylinderRadius > 0f && applied != null) applied.width / (2f * cylinderRadius) else 0f
            cornerWidth = if (cylinderRadius > 0f) 2f * cylinderRadius * kotlin.math.sin(halfAngle) else 2.4f
            cornerDepth = if (cylinderRadius > 0f) cylinderRadius * (kotlin.math.cos(halfAngle) - 1f) else 0f
            // Reshaping may move the geometry by a full cylinder radius.
            // Keep the content's center fixed rather than the cylinder origin.
            writePose()
            onCurveStatus("Curve: ${curve}° · SDK: ${applied?.panelShapeType ?: "unknown"} ${actualAngle}°")
        } catch (e: Exception) {
            onCurveStatus("Curve ${nextCurve}° failed: ${e.javaClass.simpleName}")
        }
    }

    fun update(bits: Int, now: Long, leftController: Entity?, rightController: Entity?) {
        val dt = if (lastTime == 0L) 0f else (now - lastTime).coerceIn(0L, 50L).toFloat() / 1000f
        lastTime = now
        val lastBits = previousBits
        previousBits = bits
        val leftGrip = bits and ButtonBits.ButtonSqueezeL != 0
        val rightGrip = bits and ButtonBits.ButtonSqueezeR != 0
        val leftTrigger = bits and ButtonBits.ButtonTriggerL != 0
        val rightTrigger = bits and ButtonBits.ButtonTriggerR != 0
        val clicks = ButtonBits.ButtonThumbLClick or ButtonBits.ButtonThumbRClick
        // The SDK may also emit a click bit on stick tilts. Only accept a fresh
        // centered click without trigger/grip, never a click generated by a tilt.
        if (bits and (gripMask or triggerMask or directionMask) == 0 &&
            lastBits and directionMask == 0 && bits and lastBits.inv() and clicks != 0) {
            endGesture()
            pose = viewerPose().removePitchAndRoll() * Pose(Vector3(0f, 0f, 2.6f))
            writePose()
            return
        }

        val leftStick = bits and (ButtonBits.ButtonThumbLU or ButtonBits.ButtonThumbLD or
            ButtonBits.ButtonThumbLL or ButtonBits.ButtonThumbLR) != 0
        val rightStick = bits and (ButtonBits.ButtonThumbRU or ButtonBits.ButtonThumbRD or
            ButtonBits.ButtonThumbRL or ButtonBits.ButtonThumbRR) != 0
        val leftActive = (leftGrip != leftTrigger) || (leftStick && !leftGrip && !leftTrigger)
        val rightActive = (rightGrip != rightTrigger) || (rightStick && !rightGrip && !rightTrigger)
        if (!leftActive && !rightActive) {
            endGesture()
            return
        }
        // Select a single controller. Preserve ownership until its gesture ends.
        val left = if (gestureHand == 1 && leftActive) true
            else if (gestureHand == 2 && rightActive) false
            else leftActive
        val hand = if (left) 1 else 2
        val grip = if (left) leftGrip else rightGrip
        val trigger = if (left) leftTrigger else rightTrigger
        val x = if (left) axis(bits, ButtonBits.ButtonThumbLR, ButtonBits.ButtonThumbLL)
            else axis(bits, ButtonBits.ButtonThumbRR, ButtonBits.ButtonThumbRL)
        val y = if (left) axis(bits, ButtonBits.ButtonThumbLU, ButtonBits.ButtonThumbLD)
            else axis(bits, ButtonBits.ButtonThumbRU, ButtonBits.ButtonThumbRD)
        val next = when {
            grip -> Gesture.RESIZE
            trigger -> Gesture.CURVE
            else -> Gesture.MOVE
        }
        val controller = if (left) leftController else rightController
        val handPose = controller?.tryGetComponent<Transform>()?.transform
        if (handPose == null) {
            endGesture()
            return
        }
        // Changing modes reanchors resizing, but movement is entirely stick-driven.
        if (gesture != next || gestureHand != hand) {
            endGesture()
            gesture = next
            gestureHand = hand
            startPose = pose
            startScale = scale
            if (next == Gesture.CURVE) {
                curveStart = curve
                curveRight = startPose.right()
                val t = handPose.t
                curveStartHandX = t.x * curveRight.x + t.y * curveRight.y + t.z * curveRight.z
                curveTravel = (2.4f / (PI.toFloat() / 2f)) * (1f - kotlin.math.cos(PI.toFloat() / 4f)) * startScale
            }
        }
        if (next == Gesture.CURVE) {
            // Physical left/right displacement controls the existing horizontal cylinder.
            // Full travel equals the maximum 90° arc's sagitta at the current size.
            val t = handPose.t
            val localX = t.x * curveRight.x + t.y * curveRight.y + t.z * curveRight.z
            val target = (curveStart + (localX - curveStartHandX) / curveTravel * 90f).coerceIn(0f, 90f)
            // Hysteresis with the existing 15° steps avoids reshaping at every
            // tracked frame or when jittering around a threshold.
            val steps = ((target - curve) / 15f).toInt()
            if (steps != 0) changeCurve((curve + steps * 15).coerceIn(0, 90))
            return
        }
        if (next == Gesture.RESIZE) {
            resizeFromCorner(handPose)
            return
        }
        if (dt <= 0f || (x == 0f && y == 0f)) return
        // Only pitch changes the stick's up/down direction. The panel's horizontal
        // right vector stays fixed even if the controller rolls or turns sideways.
        val pitchY = handPose.forward().y.coerceIn(-1f, 1f)
        val pitchZ = kotlin.math.sqrt((1f - pitchY * pitchY).coerceAtLeast(0f))
        val right = pose.right()
        val forward = pose.forward()
        val distance = 1.5f * dt / kotlin.math.sqrt(x * x + y * y).coerceAtLeast(1f)
        val t = pose.t
        applyPose(Pose(Vector3(
            t.x + (right.x * x + forward.x * y * pitchZ) * distance,
            t.y + y * pitchY * distance,
            t.z + (right.z * x + forward.z * y * pitchZ) * distance,
        ), pose.q))
    }
}
