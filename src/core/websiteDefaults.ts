// Public startup preferences, independent of any workspace content or media.
// Keep image-derived palettes, user assets, and session identities out of this object.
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
        "click": {
          "life": 0.225,
          "speed": 150,
          "stops": -1.3,
          "waves": 3,
          "width": 26.65,
          "spread": 180,
          "enabled": true,
          "spacing": 45,
          "emission": true,
          "velocity": 0,
          "highlight": 1,
          "distortion": 50,
          "refraction": true,
          "wavelength": 14,
          "dissipation": 0.275,
          "distribution": -1
        },
        "movement": {
          "life": 0.225,
          "speed": 40,
          "stops": 0,
          "waves": 2,
          "width": 0.349999999999994,
          "spread": 41,
          "enabled": true,
          "spacing": 180,
          "emission": true,
          "velocity": 0,
          "highlight": 1,
          "distortion": 0,
          "refraction": false,
          "wavelength": 6,
          "dissipation": 1.7,
          "distribution": 1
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
  "appearance": {
    "text": {
      "glow": 2,
      "color": "#ffc294",
      "embolden": 1,
      "fontName": "A Optimus",
      "fontSize": 14,
      "glowColor": "#15edf0",
      "glowSpread": 20,
      "documentFontSize": 20
    },
    "nodes": {
      "glow": 2,
      "color": "#ff7000",
      "opacity": 1,
      "glowColor": "#ff7000",
      "brightness": 1,
      "translucency": 0.82,
      "translucencyRadius": 1
    },
    "background": {
      "color": "#000000",
      "translucency": 0.8
    },
    "imageColors": {
      "default": {
        "manual": [],
        "enabled": true,
        "imageV2": {
          "scale": 1,
          "inkFilters": {
            "shared": {},
            "components": {
              "icon": {
                "local": {
                  "brightness": 0,
                  "fillOffset": 0.36,
                  "transparency": 0,
                  "edgeSaturationGap": 0.2
                }
              },
              "text": {
                "local": {
                  "brightness": 0,
                  "fillOffset": 0.36,
                  "transparency": 0,
                  "edgeSaturationGap": 0.2,
                  "adaptiveContrastThreshold": -0.19,
                  "edgeSaturationGapConditional": true
                }
              },
              "nodes": {
                "local": {
                  "color": null,
                  "bwCutoff": 0.17,
                  "fillGain": 1,
                  "brightness": 0,
                  "edgeHueGap": 0.05,
                  "fillOffset": 0.05,
                  "saturation": 0.31000000000000005,
                  "transparency": 0,
                  "neutralBlackOnly": true,
                  "edgeSaturationGap": -0.29
                }
              },
              "border": {
                "local": {
                  "color": null,
                  "bwCutoff": 0.24,
                  "fillGain": 1,
                  "brightness": 0,
                  "edgeHueGap": 0.05,
                  "fillOffset": 0.05,
                  "saturation": 1,
                  "transparency": 0,
                  "neutralBlackOnly": true,
                  "edgeSaturationGap": -0.29
                }
              },
              "button": {
                "local": {
                  "color": null,
                  "brightness": -0.5,
                  "transparency": 0.5
                }
              },
              "ripple": {
                "local": {
                  "color": null,
                  "bwCutoff": 0.17,
                  "fillGain": 1,
                  "brightness": 0,
                  "edgeHueGap": 0.05,
                  "fillOffset": 0.05,
                  "saturation": 0.31000000000000005,
                  "transparency": 0,
                  "neutralBlackOnly": true,
                  "edgeSaturationGap": -0.29
                }
              },
              "binders": {
                "local": {
                  "color": null,
                  "bwCutoff": 0.17,
                  "fillGain": 1,
                  "brightness": 0,
                  "edgeHueGap": 0.05,
                  "fillOffset": 0.05,
                  "saturation": 0.31000000000000005,
                  "transparency": 0,
                  "neutralBlackOnly": true,
                  "edgeSaturationGap": -0.29
                }
              },
              "checkbox": {
                "local": {
                  "color": "#ff0000",
                  "bwCutoff": 0.17,
                  "fillGain": 1,
                  "brightness": 0,
                  "edgeHueGap": 0.05,
                  "fillOffset": 0.05,
                  "saturation": 0.31000000000000005,
                  "transparency": 0,
                  "neutralBlackOnly": true,
                  "edgeSaturationGap": -0.29
                }
              },
              "nodeGlow": {
                "local": {
                  "core": {
                    "mode": "coupled"
                  },
                  "sharp": false,
                  "stops": -4,
                  "spread": -6,
                  "uniform": 3.5,
                  "hueShift": -0.16,
                  "highlight": 0,
                  "sourceMode": "rgb",
                  "distribution": 0.09999999999999998,
                  "hueShiftReverse": true,
                  "textEmissionEnabled": true,
                  "textAccumulationLimit": null
                }
              },
              "glyphGlow": {
                "local": {
                  "core": {
                    "mode": "coupled"
                  },
                  "sharp": true,
                  "stops": 1.8,
                  "spread": 6,
                  "uniform": 0,
                  "hueShift": 0,
                  "highlight": 0,
                  "sourceMode": "rgb",
                  "distribution": 0,
                  "neutralFilter": {
                    "cutoff": 0,
                    "exclude": true,
                    "blackOnly": false
                  },
                  "textureSpread": 0,
                  "hueShiftReverse": false,
                  "textureGlowEnabled": false,
                  "textEmissionEnabled": true,
                  "textAccumulationLimit": null,
                  "patternIntensityCoupled": false,
                  "patternAccumulationLimit": null
                }
              },
              "trailGlow": {
                "local": {
                  "core": {
                    "mode": "coupled"
                  },
                  "sharp": false,
                  "stops": -4,
                  "spread": -6,
                  "uniform": 3.5,
                  "hueShift": -0.16,
                  "highlight": 0,
                  "sourceMode": "rgb",
                  "distribution": 0.09999999999999998,
                  "hueShiftReverse": true,
                  "textEmissionEnabled": true
                }
              },
              "background": {
                "local": {
                  "color": "#ff8800",
                  "brightness": -1,
                  "transparency": 1
                }
              },
              "binderGlow": {
                "local": {
                  "core": {
                    "mode": "coupled"
                  },
                  "sharp": false,
                  "stops": -4,
                  "spread": -6,
                  "uniform": 3.5,
                  "hueShift": -0.16,
                  "highlight": 0,
                  "sourceMode": "rgb",
                  "distribution": 0.09999999999999998,
                  "hueShiftReverse": true,
                  "textEmissionEnabled": true,
                  "textAccumulationLimit": null
                }
              },
              "borderGlow": {
                "local": {
                  "core": {
                    "mode": "coupled"
                  },
                  "sharp": true,
                  "stops": -4,
                  "spread": 2,
                  "uniform": 3.95,
                  "hueShift": -0.16,
                  "highlight": 0,
                  "sourceMode": "rgb",
                  "distribution": 0.09999999999999998,
                  "neutralFilter": {
                    "cutoff": 0.24,
                    "exclude": false,
                    "blackOnly": true
                  },
                  "textureSpread": 1,
                  "hueShiftReverse": true,
                  "textureGlowEnabled": false,
                  "textEmissionEnabled": true,
                  "textAccumulationLimit": null,
                  "patternIntensityCoupled": false,
                  "patternAccumulationLimit": null
                }
              },
              "textContour": {
                "local": {
                  "color": null,
                  "brightness": 0,
                  "edgeHueGap": 0.22,
                  "fillOffset": 0.05,
                  "saturation": 1,
                  "contourWidth": -0.6,
                  "transparency": 0,
                  "edgeExcludeBW": true,
                  "edgeSaturationGap": 0.33
                }
              },
              "buttonBorder": {
                "local": {
                  "color": "#ff0000",
                  "bwCutoff": 0.17,
                  "fillGain": 1,
                  "brightness": 0,
                  "edgeHueGap": 0.05,
                  "fillOffset": 0.05,
                  "saturation": 0.31000000000000005,
                  "transparency": 0,
                  "neutralBlackOnly": true,
                  "edgeSaturationGap": -0.29
                }
              },
              "buttonBorderGlow": {
                "local": {
                  "core": {
                    "mode": "coupled"
                  },
                  "sharp": false,
                  "stops": -4,
                  "spread": -6,
                  "uniform": 3.5,
                  "hueShift": -0.16,
                  "highlight": 0,
                  "sourceMode": "rgb",
                  "distribution": 0.09999999999999998,
                  "neutralFilter": {
                    "cutoff": 0.17,
                    "exclude": false,
                    "blackOnly": true
                  },
                  "textureSpread": 1,
                  "hueShiftReverse": true,
                  "textureGlowEnabled": false,
                  "textEmissionEnabled": true,
                  "textAccumulationLimit": null,
                  "patternIntensityCoupled": false,
                  "patternAccumulationLimit": null
                }
              }
            }
          },
          "motifRanks": [
            2
          ],
          "paleAmount": 0.51,
          "uiEmission": {
            "glow": {
              "cap": false,
              "sharp": false,
              "stops": -4,
              "spread": 14,
              "uniform": 3.5,
              "coreLock": false,
              "hueShift": 0.04,
              "coreLevel": 1,
              "coreStops": -4,
              "highlight": 0,
              "sourceMode": "rgb",
              "coreUniform": 8,
              "propagation": "separate",
              "distribution": -0.9,
              "textureSpread": 21,
              "coreIndependent": false,
              "hueShiftReverse": true,
              "textureGlowEnabled": false,
              "textEmissionEnabled": true,
              "textAccumulationLimit": null,
              "patternIntensityCoupled": false,
              "patternAccumulationLimit": null
            },
            "enabled": true,
            "bwCutoff": 0.17,
            "fillGain": 2,
            "edgeHueGap": 0.05,
            "fillOffset": 0.05,
            "paleAmount": 0,
            "saturation": 1.31,
            "textEffect": "contour",
            "bwThreshold": 1,
            "edgeContrast": "off",
            "edgeThickness": 0.4,
            "emissionFloor": 0,
            "neutralNoGlow": false,
            "backgroundMode": "global",
            "nearTextRadius": 0.75,
            "backgroundOffset": 0,
            "neutralBlackOnly": true,
            "neutralEdgesOnly": true,
            "visibleColorOnly": true,
            "edgeSaturationGap": -0.29,
            "nearTextBrightness": 1,
            "backgroundBrightness": 1,
            "edgeContrastStrength": 1,
            "brightnessInheritance": 0,
            "edgeContrastThickness": 0.149999999999999
          },
          "glowProfiles": {
            "nodeGlow": {
              "cap": false,
              "sharp": true,
              "stops": 0,
              "spread": 20,
              "uniform": 0,
              "coreLock": true,
              "highlight": 0,
              "propagation": "separate",
              "distribution": -1
            },
            "glyphGlow": {
              "cap": false,
              "sharp": true,
              "stops": 0,
              "spread": 20,
              "uniform": 0,
              "coreLock": true,
              "highlight": 0,
              "propagation": "joint",
              "distribution": -1
            },
            "trailGlow": {
              "cap": false,
              "sharp": true,
              "stops": 0,
              "spread": 20,
              "uniform": 0,
              "coreLock": true,
              "highlight": 0,
              "propagation": "separate",
              "distribution": -1
            },
            "binderGlow": {
              "cap": false,
              "sharp": true,
              "stops": 0,
              "spread": 20,
              "uniform": 0,
              "coreLock": true,
              "highlight": 0,
              "propagation": "separate",
              "distribution": -1
            },
            "borderGlow": {
              "cap": false,
              "sharp": true,
              "stops": 0,
              "spread": 20,
              "uniform": 0,
              "coreLock": true,
              "highlight": 0,
              "propagation": "separate",
              "distribution": -1
            },
            "buttonBorderGlow": {
              "cap": false,
              "sharp": true,
              "stops": 0,
              "spread": 20,
              "uniform": 0,
              "coreLock": true,
              "highlight": 0,
              "propagation": "separate",
              "distribution": -1
            }
          },
          "motifMapping": false,
          "autoMotifMode": "count",
          "glowAboveFill": false,
          "glowTechnique": "mipmap",
          "motifChannels": [],
          "autoMotifColor": false,
          "blackWhiteFlood": true,
          "selectiveShadow": 1,
          "autoMotifPercent": 53,
          "diagnosticLinear": true,
          "diagnosticNative": true,
          "centerImagePixels": false,
          "diagnosticContour": true,
          "inverseOccupation": false,
          "selectiveContrast": false,
          "diagnosticContrast": true,
          "pixelContourTuning": {
            "width": 0.9
          },
          "excludeNeutralMotifs": true,
          "selectiveContrastRatio": 7,
          "absolutePixelSaturation": 2,
          "diagnosticClassification": true
        },
        "acChannels": [
          "text",
          "border",
          "buttonBorder",
          "background",
          "button",
          "icon",
          "nodes",
          "binders",
          "checkbox",
          "ripple",
          "glyphGlow",
          "borderGlow",
          "nodeGlow",
          "binderGlow",
          "buttonBorderGlow",
          "trailGlow"
        ],
        "paintLocks": [
          "ordinary:border",
          "ordinary:buttonBorder",
          "ordinary:background",
          "ordinary:button",
          "ordinary:nodes",
          "ordinary:binders",
          "ordinary:textContour",
          "ordinary:checkbox",
          "ordinary:ripple",
          "ordinary:borderGlow",
          "ordinary:nodeGlow",
          "ordinary:binderGlow",
          "ordinary:buttonBorderGlow",
          "ordinary:trailGlow"
        ]
      }
    }
  },
  "shortcuts": {
    "Omnium/world:L": "E",
    "Omnium/comparison.toggle": "Alt+Shift+B",
    "Omnium/comparison.capture": "Alt+Shift+A"
  }
} as const;
