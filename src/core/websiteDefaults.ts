// Public startup preferences, independent of any workspace content or media.
// Appearance defaults live separately so fresh workspaces and resets share one canonical profile.
import { WEBSITE_APPEARANCE_DEFAULTS } from './websiteAppearanceDefaults.ts';
export const WEBSITE_DEFAULTS = {
  "settings": {
    "names": "all",
    "mouseTrail": {
      "fade": 4,
      "taper": 0.75,
      "enabled": true,
      "opacity": 1,
      "lifetime": 400,
      "thickness": 36
    },
    "latticeScale": 1
  },
  "scene": {
    "vfx": {
      "waves": true,
      "maxFps": 120,
      "ripples": {
  "movement": {
    "enabled": true,
    "refraction": true,
    "emission": true,
    "speed": 470,
    "life": 0.592708333334,
    "width": 100,
    "waves": 2,
    "wavelength": 91.25,
    "dissipation": 4,
    "distortion": 50,
    "spread": 20,
    "stops": 5,
    "distribution": -0.25,
    "highlight": 1,
    "spacing": 74.8888888889,
    "velocity": 1,
    "refractionConfig": {
      "mode": "independent",
      "width": 50.05,
      "timing": {
        "speed": 900,
        "life": 0.592708333334,
        "waves": 4,
        "wavelength": 120,
        "dissipation": 4
      },
      "motion": {
        "spacing": 55.7777777778,
        "velocity": 1
      }
    }
  },
  "click": {
    "enabled": true,
    "refraction": true,
    "emission": true,
    "speed": 613.333333333,
    "life": 0.625,
    "width": 8,
    "waves": 2,
    "wavelength": 20,
    "dissipation": 4,
    "distortion": 50,
    "spread": 40,
    "stops": 5,
    "distribution": -0.25,
    "highlight": 1,
    "spacing": 45,
    "velocity": 0,
    "refractionConfig": {
      "mode": "independent",
      "width": 22.3,
      "timing": {
        "speed": 900,
        "life": 2.525,
        "waves": 1,
        "wavelength": 5,
        "dissipation": 0.25
      },
      "motion": {
        "spacing": 45,
        "velocity": 0
      }
    }
  }
},
      "lightMix": 0.12,
      "bassHzMax": 65,
      "bassHzMin": 31,
      "glitching": 0.3,
      "imageTint": "#ff00ea",
      "lightGain": 12,
      "audioLight": "#aa3300",
      "bassAttack": 12,
      "distortion": 0.4,
      "lightModel": "pulse",
      "pulseHzMax": 20000,
      "pulseHzMin": 20,
      "waveSpeedX": 3,
      "waveSpeedY": 4,
      "audioBounce": 1.1,
      "bassRelease": 45,
      "pulseAmount": 0.5,
      "pulseTintLow": "#ffffff",
      "pulseTrigger": 0.05,
      "audioResponse": {
        "version": 2,
        "lightMax": 0.55,
        "bounceMax": 0.1,
        "cooldownMs": 300
      },
      "bassSmoothing": 0.15,
      "lightHueInner": 180,
      "lightHueOuter": 0,
      "pulseAudioLow": 0.01,
      "pulseDuration": 200,
      "pulseExponent": 0.1,
      "pulseInterval": 100,
      "pulsePeakGain": 4,
      "pulseTintHigh": "#701c00",
      "audioNoiseKnee": 0.02,
      "bassFloorRatio": 0.02,
      "lightAudioGain": 8,
      "lightFarRadius": 0,
      "pulseAudioHigh": 1,
      "pulseGlowReach": 4,
      "pulseOnsetTime": 20,
      "pulseRangeMode": "auto",
      "waveAmplitudeX": 0.1,
      "waveAmplitudeY": 0,
      "waveFrequencyX": 1,
      "waveFrequencyY": 40,
      "audioNoiseFloor": 0.01,
      "lightAudioPower": 8,
      "lightNearRadius": 0.2,
      "pulseGlowTravel": 100,
      "pulseOnsetFloor": 0.01,
      "bassReferenceMin": 0.08,
      "imageTintEnabled": false,
      "lightFarStrength": 1,
      "lightSourcePower": 2.78,
      "pulseSensitivity": 2,
      "bassReferenceTime": 12,
      "lightCoreStrength": 8,
      "lightNearStrength": 8,
      "pulseDropContrast": 1,
      "pulseFrequencyMax": 15,
      "pulseFrequencyMin": 14,
      "pulseGlowStrength": 6,
      "pulseIntervalFill": 0.8,
      "pulseReferenceMin": 0.01,
      "pulseReferenceTime": 8,
      "lightTintSaturation": 2,
      "pulseAttackFraction": 0.25,
      "pulseReferenceWeight": 0.25
    },
    "normalization": {
      "enabled": true,
      "contrastMax": 1,
      "contrastMin": 0,
      "balanceLimit": 0.2,
      "luminanceMax": 1,
      "luminanceMin": 0,
      "contrastLimit": 0,
      "exposureLimit": 2,
      "saturationMax": 1,
      "saturationMin": 0.42,
      "saturationLimit": 0.75,
      "balanceTolerance": 0.3
    },
    "presets": {},
    "source": "label",
    "variable": "subject"
  },
  "appearance": WEBSITE_APPEARANCE_DEFAULTS,
  "shortcuts": {
    "Omnium/world:L": "E",
    "Omnium/comparison.toggle": "Alt+Shift+B",
    "Omnium/comparison.capture": "Alt+Shift+A"
  }
} as const;
