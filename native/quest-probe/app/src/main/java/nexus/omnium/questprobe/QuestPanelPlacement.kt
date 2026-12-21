package nexus.omnium.questprobe

import com.meta.spatial.core.*
import com.meta.spatial.runtime.*
import com.meta.spatial.toolkit.*
import com.meta.spatial.isdk.IsdkGrabbable
import com.meta.spatial.isdk.IsdkPanelGrabHandle
import com.meta.spatial.isdk.IsdkPanelResize
import com.meta.spatial.isdk.ResizeMode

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

internal fun questPanelSettings() = UIPanelSettings(
    shape = QuadShapeOptions(width = 2.4f, height = 1.35f),
    display = DpDisplayOptions(width = 1280f, height = 720f, dpi = 240),
    input = PanelInputOptions(clickButtons = triggerMask),
)

// Meta Interaction SDK owns the grabbing, handle geometry, resize gestures and
// resulting pose/scale. The WebView and panel surface stay alive across toggles.
internal class QuestPanelPlacement(private val entity: Entity) {
    fun setEnabled(enabled: Boolean) {
        if (enabled) {
            entity.setComponents(
                IsdkGrabbable(enabled = true),
                IsdkPanelGrabHandle(),
                IsdkPanelResize(
                    enabled = true,
                    resizeMode = ResizeMode.Simple,
                    minDimensions = Vector2(1.08f, .6075f),
                    maxDimensions = Vector2(7.2f, 4.05f),
                    preserveAspectRatio = true,
                ),
            )
        } else {
            // Remove the affordances altogether so panel edges act like ordinary
            // Omnium content, without leaving an invisible grab collider.
            entity.tryRemoveComponent<IsdkPanelResize>()
            entity.tryRemoveComponent<IsdkPanelGrabHandle>()
            entity.tryRemoveComponent<IsdkGrabbable>()
        }
    }
}
