package nexus.omnium.questprobe

import android.os.SystemClock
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
    private var pose = Pose(Vector3(0f, 1.55f, 2.6f), Quaternion(0f, 0f, 0f))
    private var scale = 1f
    private var curve = 0
    private var lastTime = 0L
    private var grabHand = 0
    private var grabOffset: Vector3? = null
    private var previousCurveDirection = 0f
    private var recenterButtons = 0

    fun begin() {
        lastTime = SystemClock.uptimeMillis()
        grabHand = 0
        grabOffset = null
        previousCurveDirection = 0f
        recenterButtons = 0
    }

    private fun applyPose(next: Pose) {
        if (next != pose) {
            pose = next
            entity.setComponent(Transform(pose))
        }
    }

    private fun axis(bits: Int, positive: Int, negative: Int): Float =
        (if (bits and positive != 0) 1f else 0f) - (if (bits and negative != 0) 1f else 0f)

    fun update(bits: Int, now: Long, leftController: Entity?, rightController: Entity?) {
        val dt = ((now - lastTime).coerceIn(0L, 50L)).toFloat() / 1000f
        lastTime = now
        val leftGrip = bits and ButtonBits.ButtonSqueezeL != 0
        val rightGrip = bits and ButtonBits.ButtonSqueezeR != 0
        val lx = axis(bits, ButtonBits.ButtonThumbLR, ButtonBits.ButtonThumbLL)
        val ly = axis(bits, ButtonBits.ButtonThumbLU, ButtonBits.ButtonThumbLD)
        val rx = axis(bits, ButtonBits.ButtonThumbRR, ButtonBits.ButtonThumbRL)
        val ry = axis(bits, ButtonBits.ButtonThumbRU, ButtonBits.ButtonThumbRD)

        val leftTrigger = bits and ButtonBits.ButtonTriggerL != 0
        val rightTrigger = bits and ButtonBits.ButtonTriggerR != 0
        // Both triggers means index + middle finger on ONE controller.
        if (recenterButtons == 0 && ((leftTrigger && leftGrip) || (rightTrigger && rightGrip))) {
            recenterButtons = if (leftTrigger && leftGrip)
                ButtonBits.ButtonTriggerL or ButtonBits.ButtonSqueezeL
            else ButtonBits.ButtonTriggerR or ButtonBits.ButtonSqueezeR
            grabHand = 0
            grabOffset = null
            previousCurveDirection = 0f
            // Recenter at eye height with viewer yaw only. Never copy head tilt or roll.
            pose = viewerPose().removePitchAndRoll() * Pose(Vector3(0f, 0f, 2.6f), Quaternion(0f, 0f, 0f))
            entity.setComponent(Transform(pose))
        }
        // Wait for both buttons on the initiating controller to release,
        // preventing an accidental grab or curvature change during release.
        if (recenterButtons != 0) {
            if (bits and recenterButtons == 0) recenterButtons = 0
            return
        }

        if (leftGrip && rightGrip) {
            grabHand = 0
            grabOffset = null
            previousCurveDirection = 0f
            return
        }

        if (leftGrip || rightGrip) {
            previousCurveDirection = 0f
            val hand = if (leftGrip) ButtonBits.ButtonSqueezeL else ButtonBits.ButtonSqueezeR
            val controller = if (leftGrip) leftController else rightController
            val handPose = controller?.tryGetComponent<Transform>()?.transform
            if (handPose == null) {
                grabHand = 0
                grabOffset = null
                return
            }
            // Capture the current panel center relative to the hand, so grabbing never
            // snaps the window to the controller. Moving/aiming the hand moves the center.
            if (grabHand != hand || grabOffset == null) {
                grabHand = hand
                grabOffset = handPose.inverse() * pose.t
            }
            var offset = grabOffset ?: return
            val x = if (leftGrip) lx else rx
            val y = if (leftGrip) ly else ry
            // Up pushes away, down pulls closer along the grab ray.
            // Left/right shifts along the controller's horizontal axis.
            if (y != 0f && dt > 0f) {
                val length = kotlin.math.sqrt(offset.x * offset.x + offset.y * offset.y + offset.z * offset.z)
                if (length > 0f) {
                    val target = (length + y * 1.5f * dt).coerceIn(minOf(length, 1f), maxOf(length, 8f))
                    val ratio = target / length
                    offset = Vector3(offset.x * ratio, offset.y * ratio, offset.z * ratio)
                }
            }
            if (x != 0f && dt > 0f) {
                offset = Vector3(offset.x - x * dt, offset.y, offset.z)
            }
            grabOffset = offset
            // Keep the window orientation unchanged while moving its center.
            applyPose(Pose(handPose * offset, pose.q))
            return
        }

        grabHand = 0
        grabOffset = null
        if (leftTrigger || rightTrigger) {
            // Either stick works with either index trigger. Up/right curves;
            // down/left flattens. Vertical wins on a diagonal.
            val vertical = (ly + ry).coerceIn(-1f, 1f)
            val direction = if (vertical != 0f) vertical else (lx + rx).coerceIn(-1f, 1f)
            if (direction != 0f && direction != previousCurveDirection) {
                val nextCurve = (curve + (direction * 15).toInt()).coerceIn(0, 90)
                if (nextCurve != curve) {
                    try {
                        val config = questPanelSettings(nextCurve).toPanelConfigOptions()
                        panel.reshape(config)
                        curve = nextCurve
                        val applied = panel.panelShapeConfig
                        val actualAngle = if (applied != null && applied.panelShapeType == PanelShapeType.CYLINDER &&
                            applied.radiusForCylinderOrSphere > 0f) {
                            kotlin.math.round(applied.width / applied.radiusForCylinderOrSphere * 180.0 / PI).toInt()
                        } else 0
                        onCurveStatus("Curve: ${curve}° · SDK: ${applied?.panelShapeType ?: "unknown"} ${actualAngle}°")
                    } catch (e: Exception) {
                        onCurveStatus("Curve ${nextCurve}° failed: ${e.javaClass.simpleName}")
                    }
                }
            }
            previousCurveDirection = direction
            return
        }

        previousCurveDirection = 0f
        val resizeDirection = (ly + ry).coerceIn(-1f, 1f)
        if (resizeDirection != 0f && dt > 0f) {
            val nextScale = (scale + resizeDirection * .6f * dt).coerceIn(.45f, 3f)
            if (nextScale != scale) {
                scale = nextScale
                entity.setComponent(Scale(Vector3(scale, scale, scale)))
            }
        }
    }
}
