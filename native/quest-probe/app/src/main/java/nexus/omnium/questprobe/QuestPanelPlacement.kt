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
) {
    private var anchor = Pose(Vector3(0f, 1.55f, 0f), Quaternion(0f, 0f, 0f))
    private var x = 0f
    private var y = 0f
    private var distance = 2.6f
    private var scale = 1f
    private var pitch = 0f
    private var yaw = 0f
    private var roll = 0f
    private var curve = 0
    private var previous = 0
    private var lastTime = 0L

    fun begin(buttons: Int) {
        previous = buttons
        lastTime = SystemClock.uptimeMillis()
    }

    private fun applyPose() {
        entity.setComponent(Transform(anchor * Pose(Vector3(x, y, distance), Quaternion(pitch, yaw, roll))))
    }

    private fun axis(bits: Int, positive: Int, negative: Int): Float =
        (if (bits and positive != 0) 1f else 0f) - (if (bits and negative != 0) 1f else 0f)

    fun update(bits: Int, now: Long) {
        val dt = ((now - lastTime).coerceIn(0L, 50L)).toFloat() / 1000f
        lastTime = now
        val down = bits and previous.inv()
        previous = bits
        val leftGrip = bits and ButtonBits.ButtonSqueezeL != 0
        val rightGrip = bits and ButtonBits.ButtonSqueezeR != 0
        if (leftGrip && rightGrip) {
            if (down and gripMask != 0) {
                anchor = viewerPose()
                x = 0f; y = 0f; pitch = 0f; yaw = 0f; roll = 0f
                applyPose()
            }
            return
        }
        if (bits and directionMask != 0 && dt > 0) {
            val lx = axis(bits, ButtonBits.ButtonThumbLR, ButtonBits.ButtonThumbLL)
            val ly = axis(bits, ButtonBits.ButtonThumbLU, ButtonBits.ButtonThumbLD)
            val rx = axis(bits, ButtonBits.ButtonThumbRR, ButtonBits.ButtonThumbRL)
            val ry = axis(bits, ButtonBits.ButtonThumbRU, ButtonBits.ButtonThumbRD)
            val oldScale = scale
            var moved = false
            if (lx != 0f || ly != 0f) {
                if (leftGrip) {
                    yaw = (yaw + lx * 45f * dt).coerceIn(-70f, 70f)
                    pitch = (pitch + ly * 45f * dt).coerceIn(-60f, 60f)
                } else {
                    x = (x - lx * dt).coerceIn(-3f, 3f)
                    y = (y + ly * dt).coerceIn(-1.3f, 2f)
                }
                moved = true
            }
            if (rightGrip) {
                if (rx != 0f) {
                    roll = (roll + rx * 45f * dt).coerceIn(-60f, 60f)
                    moved = true
                }
            } else {
                scale = (scale + rx * .6f * dt).coerceIn(.45f, 3f)
                if (ry != 0f) {
                    distance = (distance + ry * 1.5f * dt).coerceIn(1f, 8f)
                    moved = true
                }
            }
            if (moved) applyPose()
            if (scale != oldScale) entity.setComponent(Scale(Vector3(scale, scale, scale)))
        }
        // Reshape only on a deliberate trigger edge, never continuously.
        val nextCurve = (curve + when (down and triggerMask) {
            ButtonBits.ButtonTriggerR -> 15
            ButtonBits.ButtonTriggerL -> -15
            else -> 0
        }).coerceIn(0, 90)
        if (nextCurve != curve) {
            panel.reshape(questPanelSettings(nextCurve).toPanelConfigOptions())
            curve = nextCurve
        }
    }
}
