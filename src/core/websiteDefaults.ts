// Public startup preferences, independent of any workspace content or media.
// Keep image-derived palettes, user assets, and session identities out of this object.
import {DEFAULT_TEXT_FONT} from '../properties/defaultFont.ts';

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
          "speed": 160,
          "life": 0.5,
          "width": 25.075,
          "waves": 1,
          "wavelength": 20,
          "dissipation": 4,
          "distortion": 50,
          "spread": 40,
          "stops": 5,
          "distribution": 0,
          "highlight": 1,
          "spacing": 137,
          "velocity": 1,
          "refractionConfig": {
            "mode": "independent",
            "width": 100,
            "timing": {
              "speed": 900,
              "life": 0.592708333334,
              "waves": 2,
              "wavelength": 91.25,
              "dissipation": 4
            },
            "motion": {
              "spacing": 74.8888888889,
              "velocity": 1
            }
          }
        },
        "click": {
          "enabled": true,
          "refraction": true,
          "emission": true,
          "speed": 355,
          "life": 1,
          "width": 3.125,
          "waves": 1,
          "wavelength": 5,
          "dissipation": 4,
          "distortion": 50,
          "spread": 28.75,
          "stops": 5,
          "distribution": -0.75,
          "highlight": 1,
          "spacing": 45,
          "velocity": 0,
          "refractionConfig": {
            "mode": "independent",
            "width": 50,
            "timing": {
              "speed": 177,
              "life": 0.807531738281,
              "waves": 1,
              "wavelength": 5,
              "dissipation": 1.421875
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
    "source": "label",
    "presets": {},
    "variable": "subject",
    "normalization": {
      "enabled": true,
      "contrastMax": 1,
      "contrastMin": 0,
      "balanceLimit": 0.2,
      "luminanceMax": 1,
      "luminanceMin": 0.166666666667,
      "contrastLimit": 0,
      "exposureLimit": 2,
      "saturationMax": 1,
      "saturationMin": 0.525,
      "saturationLimit": 0.75,
      "balanceTolerance": 0.3
    },
    "autoColorPresets": {
      "image": [
        {
          "name": "???",
          "paint": {
            "font": DEFAULT_TEXT_FONT,
            "embolden": 0,
            "fontName": "A Optimus",
            "fontSize": 14
          },
          "manual": [],
          "enabled": true,
          "settings": {
            "uiEmission": {
              "glow": {
                "cap": false,
                "sharp": true,
                "stops": -4,
                "spread": 17,
                "uniform": 16.3,
                "coreLock": false,
                "hueShift": 0.1,
                "coreLevel": 1,
                "coreStops": -4,
                "highlight": 0,
                "sourceMode": "rgb",
                "coreUniform": 8,
                "propagation": "joint",
                "distribution": -0.9,
                "textureSpread": 24,
                "coreIndependent": false,
                "hueShiftReverse": false,
                "textureGlowEnabled": false,
                "textEmissionEnabled": true,
                "textAccumulationLimit": 0.07075715383765259,
                "patternIntensityCoupled": false,
                "patternAccumulationLimit": 1.9936050305870483
              },
              "enabled": true,
              "fillGain": 1,
              "fillOffset": 0.05,
              "paleAmount": 0,
              "saturation": 1,
              "textEffect": "contour",
              "bwThreshold": 1,
              "edgeContrast": "outer-stroke",
              "edgeThickness": 1,
              "emissionFloor": 0,
              "backgroundMode": "local",
              "nearTextRadius": 1,
              "backgroundOffset": 0,
              "neutralEdgesOnly": true,
              "visibleColorOnly": true,
              "backgroundBrightness": 1,
              "edgeContrastStrength": 1,
              "brightnessInheritance": 0,
              "edgeContrastThickness": 0.1
            }
          }
        },
        {
          "name": "latest",
          "paint": {
            "font": DEFAULT_TEXT_FONT,
            "embolden": 1,
            "fontName": "A Optimus",
            "fontSize": 17
          },
          "manual": [],
          "enabled": true,
          "settings": {
            "uiEmission": {
              "glow": {
                "cap": false,
                "sharp": false,
                "stops": 4.6,
                "spread": 19,
                "uniform": 0,
                "coreLock": false,
                "hueShift": 0.04,
                "coreLevel": 1,
                "coreStops": -4,
                "highlight": 0,
                "sourceMode": "rgb",
                "coreUniform": 8,
                "propagation": "joint",
                "distribution": -1,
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
              "fillGain": 1,
              "fillOffset": 0.02,
              "paleAmount": 0,
              "saturation": 1,
              "textEffect": "contour",
              "bwThreshold": 1,
              "edgeContrast": "outer-stroke",
              "edgeThickness": 1,
              "emissionFloor": 0,
              "backgroundMode": "local",
              "nearTextRadius": 0.75,
              "backgroundOffset": 0,
              "neutralEdgesOnly": true,
              "visibleColorOnly": true,
              "backgroundBrightness": 0,
              "edgeContrastStrength": 1,
              "brightnessInheritance": 0,
              "edgeContrastThickness": 0.6
            }
          }
        },
        {
          "name": "SH + C",
          "paint": {
            "font": DEFAULT_TEXT_FONT,
            "embolden": 0,
            "fontName": "A Optimus",
            "fontSize": 14
          },
          "manual": [],
          "enabled": true,
          "settings": {
            "uiEmission": {
              "glow": {
                "cap": false,
                "sharp": true,
                "stops": 0.6,
                "spread": 9,
                "uniform": 8,
                "coreLock": false,
                "coreLevel": 1,
                "coreStops": -4,
                "highlight": 0,
                "sourceMode": "rgb",
                "coreUniform": 8,
                "propagation": "separate",
                "distribution": -1,
                "coreIndependent": false
              },
              "enabled": true,
              "fillGain": 1.02,
              "fillOffset": 0,
              "paleAmount": 0,
              "saturation": 1.02,
              "textEffect": "contour",
              "edgeContrast": "outer-stroke",
              "edgeThickness": 0.75,
              "emissionFloor": 0,
              "backgroundMode": "local",
              "nearTextRadius": 2.25,
              "backgroundOffset": 0,
              "backgroundBrightness": 0.66,
              "edgeContrastStrength": 1,
              "brightnessInheritance": 0
            }
          }
        },
        {
          "name": "glitter",
          "paint": {
            "font": DEFAULT_TEXT_FONT,
            "embolden": 1,
            "fontName": "A Optimus",
            "fontSize": 17
          },
          "manual": [],
          "enabled": true,
          "settings": {
            "uiEmission": {
              "glow": {
                "cap": false,
                "sharp": true,
                "stops": 2.4,
                "spread": 27,
                "uniform": 0,
                "coreLock": false,
                "hueShift": 0.04,
                "coreLevel": 1,
                "coreStops": -4,
                "highlight": 0,
                "sourceMode": "rgb",
                "coreUniform": 8,
                "propagation": "joint",
                "distribution": -1,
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
              "fillGain": 1,
              "fillOffset": 0.02,
              "paleAmount": 0,
              "saturation": 1,
              "textEffect": "contour",
              "bwThreshold": 1,
              "edgeContrast": "outer-stroke",
              "edgeThickness": 0.4,
              "emissionFloor": 0,
              "backgroundMode": "global",
              "nearTextRadius": 0.75,
              "backgroundOffset": 0,
              "neutralEdgesOnly": true,
              "visibleColorOnly": true,
              "nearTextBrightness": 0,
              "backgroundBrightness": 1,
              "edgeContrastStrength": 1,
              "brightnessInheritance": 0,
              "edgeContrastThickness": 0.6
            },
            "paintTuning": {
              "ordinary:background": {
                "brightness": 1,
                "transparency": 0.43
              }
            }
          }
        },
        {
          "name": "Hollow",
          "paint": {
            "font": DEFAULT_TEXT_FONT,
            "embolden": 1,
            "fontName": "A Optimus",
            "fontSize": 16
          },
          "manual": [],
          "enabled": true,
          "settings": {
            "uiEmission": {
              "glow": {
                "cap": false,
                "sharp": true,
                "stops": 2.3,
                "spread": 17,
                "uniform": 0,
                "coreLock": false,
                "hueShift": 0.1,
                "coreLevel": 1,
                "coreStops": -4,
                "highlight": 0,
                "sourceMode": "hue",
                "coreUniform": 8,
                "propagation": "joint",
                "distribution": -1,
                "textureSpread": 37,
                "coreIndependent": false,
                "hueShiftReverse": false,
                "textureGlowEnabled": false,
                "textEmissionEnabled": true,
                "textAccumulationLimit": 0.16718169836485572,
                "patternIntensityCoupled": true,
                "patternAccumulationLimit": 0.008479997479298618
              },
              "enabled": true,
              "bwCutoff": 0,
              "fillGain": 1,
              "edgeHueGap": -0.13,
              "fillOffset": 0.02,
              "paleAmount": 0,
              "saturation": 1,
              "textEffect": "contour",
              "bwThreshold": 1,
              "edgeContrast": "off",
              "edgeThickness": 0.4,
              "emissionFloor": 0,
              "backgroundMode": "global",
              "nearTextRadius": 1.5,
              "backgroundOffset": 0,
              "neutralEdgesOnly": false,
              "visibleColorOnly": true,
              "edgeSaturationGap": 0.56,
              "nearTextBrightness": 1,
              "backgroundBrightness": 1,
              "edgeContrastStrength": 1,
              "brightnessInheritance": 0,
              "edgeContrastThickness": 0.75
            },
            "paintTuning": {
              "ordinary:background": {
                "brightness": 0,
                "transparency": 0.75
              }
            },
            "glowProfiles": {
              "ordinary:glyphGlow": {
                "cap": false,
                "sharp": true,
                "stops": 3.3,
                "spread": 18,
                "uniform": 0,
                "coreLock": false,
                "hueShift": 0.1,
                "coreLevel": 1,
                "coreStops": -4,
                "highlight": 0,
                "sourceMode": "rgb",
                "coreUniform": 8,
                "propagation": "separate",
                "distribution": -1,
                "textureSpread": 37,
                "coreIndependent": false,
                "hueShiftReverse": false,
                "textureGlowEnabled": false,
                "textEmissionEnabled": true,
                "textAccumulationLimit": null,
                "patternIntensityCoupled": true,
                "patternAccumulationLimit": 0.008479997479298618
              }
            }
          }
        },
        {
          "name": "glow? :D",
          "paint": {
            "font": DEFAULT_TEXT_FONT,
            "embolden": 1,
            "fontName": "A Optimus",
            "fontSize": 14
          },
          "manual": [],
          "enabled": true,
          "settings": {
            "inkFilters": {
              "shared": {},
              "components": {
                "icon": {
                  "local": {
                    "color": null,
                    "bwCutoff": 0.1,
                    "fillGain": 1,
                    "brightness": 0,
                    "edgeHueGap": -0.04,
                    "fillOffset": 0.15,
                    "transparency": 0,
                    "edgeExcludeBW": true,
                    "edgeSaturationGap": -0.14
                  }
                },
                "text": {
                  "local": {
                    "color": null,
                    "bwCutoff": 0.1,
                    "fillGain": 1,
                    "brightness": 0,
                    "edgeHueGap": -0.04,
                    "fillOffset": 0.15,
                    "transparency": 0,
                    "edgeExcludeBW": true,
                    "edgeSaturationGap": -0.14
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
                    "stops": 1.7,
                    "spread": -4,
                    "uniform": 0,
                    "hueShift": -0.16,
                    "highlight": 0,
                    "sourceMode": "hue",
                    "distribution": 0.09999999999999998,
                    "neutralFilter": {
                      "cutoff": 0.1,
                      "exclude": false,
                      "blackOnly": false
                    },
                    "textureSpread": 1,
                    "hueShiftReverse": true,
                    "textureGlowEnabled": false,
                    "textEmissionEnabled": true,
                    "textAccumulationLimit": 0.590895418743913,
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
                    "color": "#1a408d",
                    "brightness": 0,
                    "transparency": 0.72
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
                    "bwCutoff": 0.17,
                    "fillGain": 1,
                    "brightness": 0,
                    "edgeHueGap": 0.05,
                    "fillOffset": 0.05,
                    "saturation": 0.31000000000000005,
                    "contourWidth": -0.6,
                    "transparency": 0,
                    "neutralBlackOnly": true,
                    "edgeSaturationGap": -0.29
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
                "propagation": "separate",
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
            }
          }
        },
        {
          "name": "oij",
          "paint": {},
          "manual": [],
          "enabled": false,
          "partial": true,
          "settings": {
            "inkFilters": {
              "shared": {},
              "components": {
                "icon": {
                  "local": {
                    "color": null,
                    "bwCutoff": 0.34,
                    "brightness": 0,
                    "fillOffset": 0.05,
                    "transparency": 0,
                    "edgeSaturationGap": -0.35
                  }
                },
                "text": {
                  "local": {
                    "color": null,
                    "bwCutoff": 0.34,
                    "brightness": 0,
                    "fillOffset": 0.05,
                    "transparency": 0,
                    "edgeSaturationGap": -0.35,
                    "adaptiveContrastThreshold": -0.42,
                    "edgeSaturationGapConditional": true
                  }
                },
                "glyphGlow": {
                  "local": {
                    "core": {
                      "mode": "coupled"
                    },
                    "sharp": true,
                    "stops": 3.1,
                    "spread": 1,
                    "uniform": 0,
                    "hueShift": 0,
                    "highlight": 0,
                    "sourceMode": "rgb",
                    "distribution": 0,
                    "neutralFilter": {
                      "cutoff": 0.34,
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
                }
              }
            },
            "glowProfiles": {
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
              }
            }
          },
          "carrierUiEmission": {
            "textEffect": "contour",
            "edgeThickness": 1,
            "neutralEdgesOnly": true
          }
        },
        {
          "id": "g1",
          "name": "Filter 1",
          "paint": {},
          "config": {
            "color": null,
            "bwCutoff": 0,
            "fillGain": 0,
            "brightness": 0,
            "edgeHueGap": 0,
            "fillOffset": 0,
            "paleAmount": 0,
            "saturation": 0,
            "transparency": 0,
            "edgeExcludeBW": false,
            "neutralBlackOnly": false,
            "edgeSaturationGap": 0,
            "adaptiveContrastThreshold": 0,
            "edgeSaturationGapConditional": false
          },
          "manual": [],
          "enabled": false,
          "partial": true,
          "settings": {}
        },
        {
          "name": "xx",
          "paint": {},
          "manual": [],
          "enabled": false,
          "partial": true,
          "settings": {
            "inkFilters": {
              "shared": {},
              "components": {
                "icon": {
                  "local": {
                    "color": null,
                    "brightness": 0,
                    "fillOffset": 0.03,
                    "saturation": 1,
                    "transparency": 0
                  }
                },
                "text": {
                  "local": {
                    "color": null,
                    "brightness": 0,
                    "fillOffset": 0.03,
                    "saturation": 1,
                    "transparency": 0,
                    "textColorLimit": {
                      "enabled": true,
                      "brightness": 1,
                      "saturation": 0.45
                    },
                    "adaptiveContrastThreshold": -0.5
                  }
                },
                "glyphGlow": {
                  "local": {
                    "core": {
                      "mode": "coupled"
                    },
                    "sharp": true,
                    "stops": 2.5,
                    "spread": -5,
                    "uniform": 0,
                    "hueShift": 0,
                    "highlight": 0,
                    "colorLimit": {
                      "enabled": true,
                      "brightness": 0.63,
                      "saturation": 1
                    },
                    "sourceMode": "rgb",
                    "distribution": 0,
                    "neutralFilter": {
                      "cutoff": 0,
                      "exclude": false,
                      "blackOnly": false
                    },
                    "textureSpread": -10,
                    "hueShiftReverse": false,
                    "textureGlowEnabled": false,
                    "textEmissionEnabled": true,
                    "textAccumulationLimit": null,
                    "patternIntensityCoupled": false,
                    "patternAccumulationLimit": 1.3338982081046673
                  }
                }
              }
            },
            "glowProfiles": {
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
              }
            }
          },
          "carrierUiEmission": {
            "textEffect": "contour",
            "edgeThickness": 1,
            "neutralEdgesOnly": true
          }
        },
        {
          "name": "xxx",
          "paint": {},
          "manual": [],
          "enabled": false,
          "partial": true,
          "settings": {
            "inkFilters": {
              "shared": {},
              "components": {
                "icon": {
                  "local": {
                    "color": null,
                    "brightness": 0,
                    "fillOffset": 0.03,
                    "saturation": 1,
                    "transparency": 0
                  }
                },
                "text": {
                  "local": {
                    "color": null,
                    "brightness": 0,
                    "fillOffset": 0.03,
                    "saturation": 1,
                    "transparency": 0,
                    "textColorLimit": {
                      "enabled": true,
                      "brightness": 1,
                      "saturation": 0.45
                    },
                    "adaptiveContrastThreshold": -0.5
                  }
                },
                "glyphGlow": {
                  "local": {
                    "core": {
                      "mode": "coupled"
                    },
                    "sharp": true,
                    "stops": 2.5,
                    "spread": -5,
                    "uniform": 0,
                    "hueShift": 0,
                    "highlight": 0,
                    "colorLimit": {
                      "enabled": true,
                      "brightness": 0.63,
                      "saturation": 1
                    },
                    "sourceMode": "rgb",
                    "distribution": 0,
                    "neutralFilter": {
                      "cutoff": 0,
                      "exclude": false,
                      "blackOnly": false
                    },
                    "textureSpread": -10,
                    "hueShiftReverse": false,
                    "textureGlowEnabled": false,
                    "textEmissionEnabled": true,
                    "textAccumulationLimit": null,
                    "patternIntensityCoupled": false,
                    "patternAccumulationLimit": 1.3338982081046673
                  }
                }
              }
            },
            "glowProfiles": {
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
              }
            }
          },
          "carrierUiEmission": {
            "textEffect": "contour",
            "edgeThickness": 1,
            "neutralEdgesOnly": true
          }
        },
        {
          "name": "raw",
          "paint": {},
          "manual": [],
          "enabled": false,
          "partial": true,
          "settings": {
            "inkFilters": {
              "shared": {},
              "components": {
                "icon": {
                  "local": {
                    "color": null,
                    "brightness": 0,
                    "transparency": 0
                  }
                },
                "text": {
                  "local": {
                    "color": null,
                    "brightness": 0,
                    "transparency": 0,
                    "textColorLimit": {
                      "enabled": false,
                      "brightness": 1,
                      "saturation": 1
                    }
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
                    "bwCutoff": 0.04,
                    "fillGain": 1,
                    "brightness": 0,
                    "edgeHueGap": -0.12,
                    "fillOffset": 0.05,
                    "saturation": 0.33000000000000007,
                    "transparency": 0
                  }
                },
                "button": {
                  "local": {
                    "color": null,
                    "brightness": 0,
                    "transparency": 0.51
                  }
                },
                "ripple": {
                  "local": {
                    "color": null,
                    "fillGain": 1,
                    "brightness": 0,
                    "transparency": 0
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
                    "saturation": 1,
                    "transparency": 0,
                    "neutralBlackOnly": true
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
                    "stops": 0,
                    "spread": -20,
                    "uniform": 0,
                    "hueShift": 0,
                    "highlight": 0,
                    "colorLimit": {
                      "enabled": false,
                      "brightness": 1,
                      "saturation": 1
                    },
                    "sourceMode": "rgb",
                    "distribution": 0,
                    "neutralFilter": {
                      "cutoff": 0,
                      "exclude": false,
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
                    "color": "#955db9",
                    "bwCutoff": 0.22,
                    "brightness": -0.44999999999999996,
                    "transparency": 1,
                    "backgroundRawHue": true,
                    "backgroundAutoColor": true,
                    "backgroundAutoExcludeNeutral": true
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
                    "stops": 0.5,
                    "spread": 70,
                    "uniform": 0,
                    "hueShift": 0,
                    "highlight": 0,
                    "colorLimit": {
                      "enabled": true,
                      "brightness": 1,
                      "saturation": 1
                    },
                    "sourceMode": "hue",
                    "clipInterior": true,
                    "distribution": 0,
                    "neutralFilter": {
                      "cutoff": 0.04,
                      "exclude": true,
                      "blackOnly": false
                    },
                    "textureSpread": 0,
                    "hueShiftReverse": false,
                    "clipInteriorMode": "spatial",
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
                    "fillGain": 1,
                    "brightness": 0,
                    "fillOffset": 1,
                    "contourWidth": 0,
                    "transparency": 0,
                    "edgeSaturationGap": 0.1
                  }
                },
                "buttonBorder": {
                  "local": {
                    "color": null,
                    "bwCutoff": 0.1,
                    "fillGain": 0.010000000000000009,
                    "brightness": 0,
                    "transparency": 0
                  }
                },
                "buttonBorderGlow": {
                  "local": {
                    "core": {
                      "mode": "coupled"
                    },
                    "sharp": false,
                    "stops": 2.9,
                    "spread": 2,
                    "uniform": 0,
                    "hueShift": -0.16,
                    "highlight": 0,
                    "sourceMode": "rgb",
                    "distribution": 0.09999999999999998,
                    "neutralFilter": {
                      "cutoff": 0.1,
                      "exclude": false,
                      "blackOnly": false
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
                "propagation": "joint",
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
            }
          }
        },
        {
          "name": "..",
          "paint": {},
          "manual": [],
          "enabled": false,
          "partial": true,
          "settings": {
            "inkFilters": {
              "shared": {},
              "components": {
                "icon": {
                  "local": {
                    "color": null,
                    "brightness": 0,
                    "fillOffset": 0.03,
                    "saturation": 1,
                    "transparency": 0
                  }
                },
                "text": {
                  "local": {
                    "color": null,
                    "brightness": 0,
                    "fillOffset": 0.03,
                    "saturation": 1,
                    "transparency": 0,
                    "textColorLimit": {
                      "enabled": true,
                      "brightness": 1,
                      "saturation": 0.45
                    },
                    "adaptiveContrastThreshold": -0.5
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
                    "bwCutoff": 0.04,
                    "fillGain": 1,
                    "brightness": 0,
                    "edgeHueGap": -0.12,
                    "fillOffset": 0.05,
                    "saturation": 0.33000000000000007,
                    "transparency": 0
                  }
                },
                "button": {
                  "local": {
                    "color": null,
                    "brightness": 0,
                    "transparency": 0.51
                  }
                },
                "ripple": {
                  "local": {
                    "color": null,
                    "fillGain": 1,
                    "brightness": 0,
                    "edgeHueGap": -0.12,
                    "saturation": 1,
                    "transparency": 0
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
                    "saturation": 1,
                    "transparency": 0,
                    "neutralBlackOnly": true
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
                    "stops": 2.5,
                    "spread": -5,
                    "uniform": 0,
                    "hueShift": 0,
                    "highlight": 0,
                    "colorLimit": {
                      "enabled": true,
                      "brightness": 0.63,
                      "saturation": 1
                    },
                    "sourceMode": "rgb",
                    "distribution": 0,
                    "neutralFilter": {
                      "cutoff": 0,
                      "exclude": false,
                      "blackOnly": false
                    },
                    "textureSpread": -10,
                    "hueShiftReverse": false,
                    "textureGlowEnabled": false,
                    "textEmissionEnabled": true,
                    "textAccumulationLimit": null,
                    "patternIntensityCoupled": false,
                    "patternAccumulationLimit": 1.3338982081046673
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
                    "color": "#955db9",
                    "bwCutoff": 0.22,
                    "brightness": -0.44999999999999996,
                    "transparency": 0.68,
                    "backgroundRawHue": true,
                    "backgroundAutoColor": true,
                    "backgroundAutoExcludeNeutral": true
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
                    "stops": 0.5,
                    "spread": 70,
                    "uniform": 0,
                    "hueShift": 0,
                    "highlight": 0,
                    "colorLimit": {
                      "enabled": true,
                      "brightness": 1,
                      "saturation": 1
                    },
                    "sourceMode": "hue",
                    "clipInterior": true,
                    "distribution": 0,
                    "neutralFilter": {
                      "cutoff": 0.04,
                      "exclude": true,
                      "blackOnly": false
                    },
                    "textureSpread": 0,
                    "hueShiftReverse": false,
                    "clipInteriorMode": "spatial",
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
                    "fillGain": 1,
                    "brightness": 0,
                    "fillOffset": 1,
                    "contourWidth": 0,
                    "transparency": 0,
                    "edgeSaturationGap": 0.1
                  }
                },
                "buttonBorder": {
                  "local": {
                    "color": null,
                    "bwCutoff": 0.1,
                    "fillGain": 0.010000000000000009,
                    "brightness": 0,
                    "transparency": 0
                  }
                },
                "buttonBorderGlow": {
                  "local": {
                    "core": {
                      "mode": "coupled"
                    },
                    "sharp": false,
                    "stops": 2.9,
                    "spread": 2,
                    "uniform": 0,
                    "hueShift": -0.16,
                    "highlight": 0,
                    "sourceMode": "rgb",
                    "distribution": 0.09999999999999998,
                    "neutralFilter": {
                      "cutoff": 0.1,
                      "exclude": false,
                      "blackOnly": false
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
                "propagation": "joint",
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
            }
          }
        },
        {
          "name": "styled",
          "paint": {},
          "manual": [],
          "enabled": false,
          "partial": true,
          "settings": {
            "inkFilters": {
              "shared": {},
              "components": {
                "icon": {
                  "local": {
                    "color": null,
                    "brightness": 0,
                    "fillOffset": 0.02,
                    "saturation": 0.33000000000000007,
                    "transparency": 0
                  }
                },
                "text": {
                  "local": {
                    "color": null,
                    "brightness": 0,
                    "fillOffset": 0.02,
                    "saturation": 0.33000000000000007,
                    "transparency": 0,
                    "textColorLimit": {
                      "enabled": true,
                      "brightness": 1,
                      "saturation": 0.34
                    }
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
                    "brightness": 0,
                    "fillOffset": 0.05,
                    "saturation": 1,
                    "transparency": 0
                  }
                },
                "button": {
                  "local": {
                    "color": null,
                    "brightness": 0,
                    "transparency": 0.51
                  }
                },
                "ripple": {
                  "local": {
                    "color": null,
                    "fillGain": 1,
                    "brightness": 0,
                    "transparency": 0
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
                    "saturation": 1,
                    "transparency": 0,
                    "neutralBlackOnly": true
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
                    "stops": 3,
                    "spread": -3.3333333333000006,
                    "uniform": 0,
                    "hueShift": 0,
                    "highlight": 0,
                    "colorLimit": {
                      "enabled": true,
                      "brightness": 0.82,
                      "saturation": 1
                    },
                    "sourceMode": "rgb",
                    "distribution": 0,
                    "neutralFilter": {
                      "cutoff": 0,
                      "exclude": false,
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
                    "color": "#828b6d",
                    "bwCutoff": 0.1,
                    "brightness": -0.3333333333330001,
                    "transparency": 0.75,
                    "backgroundRawHue": true,
                    "backgroundAutoColor": true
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
                    "stops": 2.25,
                    "spread": 70,
                    "uniform": 0,
                    "hueShift": 0,
                    "highlight": 0,
                    "colorLimit": {
                      "enabled": true,
                      "brightness": 1,
                      "saturation": 1
                    },
                    "sourceMode": "rgb",
                    "clipInterior": true,
                    "distribution": 0,
                    "neutralFilter": {
                      "cutoff": 0,
                      "exclude": false,
                      "blackOnly": false
                    },
                    "textureSpread": 0,
                    "hueShiftReverse": false,
                    "clipInteriorMode": "spatial",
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
                    "fillGain": 1,
                    "brightness": 0,
                    "fillOffset": 1,
                    "contourWidth": -0.5,
                    "transparency": 0,
                    "edgeSaturationGap": 0.1
                  }
                },
                "buttonBorder": {
                  "local": {
                    "color": null,
                    "bwCutoff": 0.1,
                    "fillGain": 0.010000000000000009,
                    "brightness": 0,
                    "transparency": 0
                  }
                },
                "buttonBorderGlow": {
                  "local": {
                    "core": {
                      "mode": "coupled"
                    },
                    "sharp": false,
                    "stops": 2.9,
                    "spread": 2,
                    "uniform": 0,
                    "hueShift": -0.16,
                    "highlight": 0,
                    "sourceMode": "rgb",
                    "distribution": 0.09999999999999998,
                    "neutralFilter": {
                      "cutoff": 0.1,
                      "exclude": false,
                      "blackOnly": false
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
                "propagation": "joint",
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
            }
          }
        },
        {
          "name": "real",
          "paint": {},
          "manual": [],
          "enabled": false,
          "partial": true,
          "settings": {
            "inkFilters": {
              "shared": {},
              "components": {
                "icon": {
                  "local": {
                    "color": null,
                    "brightness": 0,
                    "fillOffset": 0.02,
                    "transparency": 0
                  }
                },
                "text": {
                  "local": {
                    "color": null,
                    "brightness": 0,
                    "fillOffset": 0.02,
                    "transparency": 0,
                    "textColorLimit": {
                      "enabled": true,
                      "brightness": 1,
                      "saturation": 1
                    }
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
                    "brightness": 0,
                    "fillOffset": 0.05,
                    "saturation": 1,
                    "transparency": 0
                  }
                },
                "button": {
                  "local": {
                    "color": null,
                    "brightness": 0,
                    "transparency": 0.51
                  }
                },
                "ripple": {
                  "local": {
                    "color": null,
                    "fillGain": 1,
                    "brightness": 0,
                    "transparency": 0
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
                    "saturation": 1,
                    "transparency": 0,
                    "neutralBlackOnly": true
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
                    "stops": 3,
                    "spread": -3.3333333333000006,
                    "uniform": 0,
                    "hueShift": 0,
                    "highlight": 0,
                    "colorLimit": {
                      "enabled": true,
                      "brightness": 0.53,
                      "saturation": 1
                    },
                    "sourceMode": "rgb",
                    "distribution": 0,
                    "neutralFilter": {
                      "cutoff": 0,
                      "exclude": false,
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
                    "color": "#828b6d",
                    "bwCutoff": 0.1,
                    "brightness": -0.3333333333330001,
                    "transparency": 0.75,
                    "backgroundRawHue": true,
                    "backgroundAutoColor": true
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
                    "stops": 2.25,
                    "spread": 70,
                    "uniform": 0,
                    "hueShift": 0,
                    "highlight": 0,
                    "colorLimit": {
                      "enabled": true,
                      "brightness": 1,
                      "saturation": 1
                    },
                    "sourceMode": "rgb",
                    "clipInterior": true,
                    "distribution": 0,
                    "neutralFilter": {
                      "cutoff": 0,
                      "exclude": false,
                      "blackOnly": false
                    },
                    "textureSpread": 0,
                    "hueShiftReverse": false,
                    "clipInteriorMode": "spatial",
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
                    "fillGain": 1,
                    "brightness": 0,
                    "fillOffset": 1,
                    "contourWidth": -0.5,
                    "transparency": 0,
                    "edgeSaturationGap": 0.1
                  }
                },
                "buttonBorder": {
                  "local": {
                    "color": null,
                    "bwCutoff": 0.1,
                    "fillGain": 0.010000000000000009,
                    "brightness": 0,
                    "transparency": 0
                  }
                },
                "buttonBorderGlow": {
                  "local": {
                    "core": {
                      "mode": "coupled"
                    },
                    "sharp": false,
                    "stops": 2.9,
                    "spread": 2,
                    "uniform": 0,
                    "hueShift": -0.16,
                    "highlight": 0,
                    "sourceMode": "rgb",
                    "distribution": 0.09999999999999998,
                    "neutralFilter": {
                      "cutoff": 0.1,
                      "exclude": false,
                      "blackOnly": false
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
                "propagation": "joint",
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
            }
          }
        },
        {
          "name": "smoothing",
          "paint": {},
          "manual": [],
          "enabled": false,
          "partial": true,
          "settings": {
            "inkFilters": {
              "shared": {},
              "components": {
                "icon": {
                  "local": {
                    "color": null,
                    "fillGain": 1,
                    "brightness": 0,
                    "fillOffset": 0.02,
                    "saturation": 0.33333333333000015,
                    "transparency": 0
                  }
                },
                "text": {
                  "local": {
                    "color": null,
                    "fillGain": 1,
                    "brightness": 0,
                    "fillOffset": 0.02,
                    "saturation": 0.33333333333000015,
                    "transparency": 0,
                    "textColorLimit": {
                      "enabled": true,
                      "brightness": 1,
                      "saturation": 0.76
                    }
                  }
                },
                "glyphGlow": {
                  "local": {
                    "core": {
                      "mode": "coupled"
                    },
                    "sharp": true,
                    "stops": 2.5,
                    "spread": 0,
                    "uniform": 0,
                    "hueShift": 0,
                    "highlight": 0,
                    "colorLimit": {
                      "enabled": true,
                      "brightness": 0.84,
                      "saturation": 1
                    },
                    "sourceMode": "rgb",
                    "distribution": 0,
                    "neutralFilter": {
                      "cutoff": 0,
                      "exclude": false,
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
                }
              }
            },
            "glowProfiles": {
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
              }
            }
          },
          "carrierUiEmission": {
            "textEffect": "contour",
            "edgeThickness": 0.5,
            "neutralEdgesOnly": true
          }
        },
        {
          "name": "whitening",
          "paint": {},
          "manual": [],
          "enabled": false,
          "partial": true,
          "settings": {
            "inkFilters": {
              "shared": {},
              "components": {
                "icon": {
                  "local": {
                    "color": null,
                    "fillGain": 1,
                    "brightness": 0,
                    "fillOffset": 0.02,
                    "transparency": 0
                  }
                },
                "text": {
                  "local": {
                    "color": null,
                    "fillGain": 1,
                    "brightness": 0,
                    "fillOffset": 0.02,
                    "transparency": 0,
                    "textColorLimit": {
                      "enabled": true,
                      "brightness": 1,
                      "saturation": 0.54
                    }
                  }
                },
                "glyphGlow": {
                  "local": {
                    "core": {
                      "mode": "coupled"
                    },
                    "sharp": true,
                    "stops": 2.5,
                    "spread": 0,
                    "uniform": 0,
                    "hueShift": 0,
                    "highlight": 0,
                    "colorLimit": {
                      "enabled": true,
                      "brightness": 0.56,
                      "saturation": 1
                    },
                    "sourceMode": "rgb",
                    "distribution": 0,
                    "neutralFilter": {
                      "cutoff": 0,
                      "exclude": false,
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
                }
              }
            },
            "glowProfiles": {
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
              }
            }
          },
          "carrierUiEmission": {
            "textEffect": "contour",
            "edgeThickness": 0.5,
            "neutralEdgesOnly": true
          }
        },
        {
          "name": "blast",
          "paint": {},
          "manual": [],
          "enabled": false,
          "partial": true,
          "settings": {
            "inkFilters": {
              "shared": {},
              "components": {
                "ripple": {
                  "local": {
                    "color": null,
                    "fillGain": 1,
                    "brightness": 0,
                    "saturation": 0.33333333333000015,
                    "transparency": 0
                  }
                }
              }
            }
          }
        },
        {
          "name": "ring",
          "paint": {},
          "manual": [],
          "enabled": false,
          "partial": true,
          "settings": {
            "inkFilters": {
              "shared": {},
              "components": {
                "ripple": {
                  "local": {
                    "color": null,
                    "fillGain": 1,
                    "brightness": 0,
                    "saturation": 1,
                    "transparency": 0
                  }
                }
              }
            }
          }
        }
      ]
    }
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
      "documentFontSize": 17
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
                  "fillGain": 1,
                  "brightness": 0,
                  "transparency": 0,
                  "color": null,
                  "fillOffset": 1
                }
              },
              "text": {
                "local": {
                  "fillGain": 1,
                  "brightness": 0,
                  "transparency": 0,
                  "textColorLimit": {
                    "enabled": true,
                    "saturation": 0.56,
                    "brightness": 1
                  },
                  "color": null,
                  "fillOffset": 1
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
                  "fillGain": 1,
                  "brightness": 0,
                  "transparency": 0,
                  "saturation": 0.75,
                  "fillOffset": 0.05,
                  "color": null
                }
              },
              "button": {
                "local": {
                  "color": null,
                  "brightness": 0,
                  "transparency": 0.5
                }
              },
              "ripple": {
                "local": {
                  "color": null,
                  "fillGain": 1,
                  "brightness": 0,
                  "saturation": 0.33333333333000015,
                  "transparency": 0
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
                  "saturation": 1,
                  "transparency": 0,
                  "neutralBlackOnly": true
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
                  "stops": 2.5,
                  "spread": -4,
                  "uniform": 0,
                  "hueShift": 0,
                  "highlight": 0,
                  "colorLimit": {
                    "enabled": true,
                    "saturation": 1,
                    "brightness": 0.77
                  },
                  "sourceMode": "hue",
                  "distribution": 0,
                  "neutralFilter": {
                    "cutoff": 0,
                    "exclude": false,
                    "blackOnly": false
                  },
                  "textureSpread": 0,
                  "hueShiftReverse": false,
                  "textureGlowEnabled": false,
                  "textEmissionEnabled": true,
                  "textAccumulationLimit": null,
                  "patternIntensityCoupled": false,
                  "patternAccumulationLimit": null,
                  "rawHueStrength": -0.5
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
                  "color": "#828b6d",
                  "brightness": -0.25,
                  "transparency": 0.75,
                  "bwCutoff": 0.1,
                  "backgroundRawHue": true,
                  "backgroundAutoColor": true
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
                  "stops": 1,
                  "spread": 70,
                  "uniform": 0,
                  "hueShift": 0,
                  "highlight": 0,
                  "colorLimit": {
                    "enabled": true,
                    "brightness": 1,
                    "saturation": 1
                  },
                  "sourceMode": "rgb",
                  "distribution": 0,
                  "neutralFilter": {
                    "cutoff": 0,
                    "exclude": false,
                    "blackOnly": false
                  },
                  "textureSpread": 0,
                  "hueShiftReverse": false,
                  "textureGlowEnabled": false,
                  "textEmissionEnabled": true,
                  "textAccumulationLimit": null,
                  "patternIntensityCoupled": false,
                  "patternAccumulationLimit": null,
                  "clipInterior": true,
                  "clipInteriorMode": "spatial"
                }
              },
              "textContour": {
                "local": {
                  "color": null,
                  "fillGain": 1,
                  "brightness": 0,
                  "fillOffset": 1,
                  "contourWidth": -0.5,
                  "transparency": 0,
                  "edgeSaturationGap": 0.1
                }
              },
              "buttonBorder": {
                "local": {
                  "color": null,
                  "fillGain": 1,
                  "brightness": 0,
                  "transparency": 0,
                  "bwCutoff": 0.1
                }
              },
              "buttonBorderGlow": {
                "local": {
                  "core": {
                    "mode": "coupled"
                  },
                  "sharp": false,
                  "stops": -4,
                  "spread": -11,
                  "uniform": 4,
                  "hueShift": -0.16,
                  "highlight": 0,
                  "sourceMode": "rgb",
                  "distribution": 0.09999999999999998,
                  "neutralFilter": {
                    "cutoff": 0.1,
                    "exclude": false,
                    "blackOnly": false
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
            "enabled": true,
            "backgroundMode": "global",
            "backgroundBrightness": 1,
            "backgroundOffset": 0,
            "fillGain": 2,
            "fillOffset": 0.05,
            "emissionFloor": 0,
            "brightnessInheritance": 0,
            "paleAmount": 0,
            "saturation": 1.31,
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
            "bwCutoff": 0.17,
            "edgeHueGap": 0.05,
            "textEffect": "contour",
            "bwThreshold": 1,
            "edgeContrast": "off",
            "edgeThickness": 0.5,
            "neutralNoGlow": false,
            "nearTextRadius": 0.75,
            "neutralBlackOnly": true,
            "neutralEdgesOnly": true,
            "visibleColorOnly": true,
            "edgeSaturationGap": -0.29,
            "nearTextBrightness": 1,
            "edgeContrastStrength": 1,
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
              "propagation": "joint",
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
          "diagnosticClassification": true,
          "motifFit": true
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
          "ordinary:text",
          "ordinary:border",
          "ordinary:buttonBorder",
          "ordinary:background",
          "ordinary:button",
          "ordinary:icon",
          "ordinary:nodes",
          "ordinary:binders",
          "ordinary:textContour",
          "ordinary:checkbox",
          "ordinary:glyphGlow",
          "ordinary:borderGlow",
          "ordinary:nodeGlow",
          "ordinary:binderGlow",
          "ordinary:buttonBorderGlow",
          "ordinary:trailGlow"
        ]
      }
    }
  },
  "editor": {
    "acSliderModes": {
      "spread": "emission",
      "intensity": "uniform"
    },
    "glyphSmoothing": {
      "amount": 50,
      "enabled": true
    }
  },
  "shortcuts": {
    "Omnium/world:L": "E",
    "Omnium/comparison.toggle": "Alt+Shift+B",
    "Omnium/comparison.capture": "Alt+Shift+A"
  }
} as const;
