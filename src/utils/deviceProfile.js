import { useEffect, useState } from 'react'

const DEG2RAD = Math.PI / 180
const RAD2DEG = 180 / Math.PI

// Locked Desktop Default Chase Camera (100% preserved on desktop viewports!)
export const DESKTOP_CAMERA_POS = [6.29, 2.56, 5.6]
export const DESKTOP_CAMERA_TARGET = [-0.5, 1.0, -0.1]
export const DESKTOP_CAMERA_FOV = 50

const DESKTOP_DX = DESKTOP_CAMERA_POS[0] - DESKTOP_CAMERA_TARGET[0]
const DESKTOP_DY = DESKTOP_CAMERA_POS[1] - DESKTOP_CAMERA_TARGET[1]
const DESKTOP_DZ = DESKTOP_CAMERA_POS[2] - DESKTOP_CAMERA_TARGET[2]
export const DESKTOP_DISTANCE = Math.hypot(DESKTOP_DX, DESKTOP_DY, DESKTOP_DZ)
export const DESKTOP_YAW = Math.atan2(DESKTOP_DX, DESKTOP_DZ) * RAD2DEG
export const DESKTOP_PITCH =
  Math.asin(Math.max(-0.999, Math.min(0.999, DESKTOP_DY / DESKTOP_DISTANCE))) * RAD2DEG

export const DESKTOP_MENU_POS = [8.5, 3.05, 9.6]
export const DESKTOP_MENU_TARGET = [-1.6, 0.95, 2.4]
export const DESKTOP_MENU_FOV = 50

export const DESKTOP_HEIST_POS = [6.35, 2.48, 7.65]
export const DESKTOP_HEIST_TARGET = [-0.95, 0.92, 1.75]

function lerp(a, b, t) {
  return a + (b - a) * t
}

function clamp01(v) {
  return Math.max(0, Math.min(1, v))
}

export function sphericalPoseToCartesian(pose) {
  const p = pose.pitch * DEG2RAD
  const y = pose.yaw * DEG2RAD
  const horiz = pose.distance * Math.cos(p)
  return [
    pose.tx + horiz * Math.sin(y),
    pose.ty + pose.distance * Math.sin(p),
    pose.tz + horiz * Math.cos(y),
  ]
}

/**
 * Inspect browser hardware & display cues once to classify first-visit default graphics tier.
 * Never overrides saved user preferences in localStorage!
 */
export function detectDeviceHardware() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      isTouch: false,
      isMobileDevice: false,
      hardwareTier: 'high',
      recommendedPreset: 'high',
      nativeDpr: 1,
      cores: 8,
      memoryGb: 8,
      reducedMotion: false,
    }
  }

  const ua = navigator.userAgent || ''
  const coarsePointer = window.matchMedia?.('(pointer: coarse)')?.matches ?? false
  const hasTouch = coarsePointer || (navigator.maxTouchPoints || 0) > 0
  const mobileUa = /Android|iPhone|iPad|iPod|Mobile|webOS|BlackBerry|Opera Mini/i.test(ua)
  const minScreen = Math.min(window.screen?.width || window.innerWidth, window.screen?.height || window.innerHeight)
  const isMobileDevice = Boolean(mobileUa || (hasTouch && minScreen <= 920))

  const cores = typeof navigator.hardwareConcurrency === 'number' ? navigator.hardwareConcurrency : 4
  const memoryGb = typeof navigator.deviceMemory === 'number' ? navigator.deviceMemory : null
  const nativeDpr = window.devicePixelRatio || 1
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false

  // Heuristic hardware tier:
  // - Low-end mobile or constrained CPU (<= 4 cores) / RAM (<= 3 GB) -> 'low' (zero postFX, reduced overdraw, 0.8x DPR)
  // - Standard modern smartphone / tablet -> 'medium' (crisp 1.0x DPR, lightweight bloom/particles, 60 FPS target)
  // - Desktop / workstation -> 'high' (full visual fidelity)
  let hardwareTier = 'high'
  if (
    reducedMotion ||
    (memoryGb !== null && memoryGb <= 3) ||
    cores <= 2 ||
    (isMobileDevice && (cores <= 4 || (memoryGb !== null && memoryGb <= 4)))
  ) {
    hardwareTier = 'low'
  } else if (isMobileDevice || cores <= 4) {
    hardwareTier = 'medium'
  }

  return {
    isTouch: hasTouch,
    isMobileDevice,
    hardwareTier,
    recommendedPreset: hardwareTier,
    nativeDpr,
    cores,
    memoryGb,
    reducedMotion,
  }
}

/**
 * Compute responsive chase, lane, menu & intro camera profiles for the active viewport:
 *  - Desktop (`>= 1024px` wide & `aspect >= 1.25` & non-compact): 100.00% locked Desktop framing!
 *  - Mobile Portrait (`aspect < 1.0`): elevated 3/4 diagonal chase view (`cam.x <= 10.7m`, clear of all
 *    near-side trees!) framing Santa (all 3 lanes), Sleigh/Cart, Reindeer AND 15m of oncoming traffic!
 *  - Mobile Landscape (`min(w, h) <= 540 && aspect >= 1.35` or compact touch screen): pulled-back chase
 *    view (`yaw = 96°`, `dist = 11.6m`, `cam.x = 10.7m`) capturing Santa, Cart, Reindeer & 15m oncoming traffic!
 */
export function computeViewportCameraProfile(width, height, isTouchHint = false) {
  const w = Math.max(240, width || 1280)
  const h = Math.max(240, height || 720)
  const aspect = w / h
  const minDim = Math.min(w, h)
  const isPortrait = aspect < 1.0
  const isCompactLandscape = !isPortrait && (minDim <= 540 || (isTouchHint && w <= 1024))
  const isNarrowSquare = !isPortrait && aspect < 1.25
  const isMobileLayout = isPortrait || isCompactLandscape || isNarrowSquare

  // 1. Standard Desktop -> exact locked defaults (zero change on desktop!)
  if (!isMobileLayout) {
    const centerPose = {
      distance: DESKTOP_DISTANCE,
      yaw: DESKTOP_YAW,
      pitch: DESKTOP_PITCH,
      tx: DESKTOP_CAMERA_TARGET[0],
      ty: DESKTOP_CAMERA_TARGET[1],
      tz: DESKTOP_CAMERA_TARGET[2],
      fov: DESKTOP_CAMERA_FOV,
    }
    const lanePresets = {
      [-1]: {
        ...centerPose,
        distance: Number((DESKTOP_DISTANCE - 0.55).toFixed(2)),
        yaw: Number((DESKTOP_YAW - 5.0).toFixed(1)),
        // Pull Top-lane panX to -1.40 -> camPos [4.48, 2.47, 5.79], cleanly INSIDE Shrine Torii pillars,
        // City TrafficLight STOP sign / overhanging pedestrian signal visor, and StreetLamp poles!
        tx: -1.4,
      },
      0: centerPose,
      1: {
        ...centerPose,
        distance: Number((DESKTOP_DISTANCE + 0.55).toFixed(2)),
        yaw: Number((DESKTOP_YAW + 5.0).toFixed(1)),
      },
    }
    return {
      layoutMode: 'desktop',
      isMobileLayout: false,
      isPortrait: false,
      isCompactLandscape: false,
      width: w,
      height: h,
      aspect,
      playPose: centerPose,
      playPos: [...DESKTOP_CAMERA_POS],
      playTarget: [...DESKTOP_CAMERA_TARGET],
      playFov: DESKTOP_CAMERA_FOV,
      lanePresets,
      menuPos: [...DESKTOP_MENU_POS],
      menuTarget: [...DESKTOP_MENU_TARGET],
      menuFov: DESKTOP_MENU_FOV,
      heistPos: [...DESKTOP_HEIST_POS],
      heistTarget: [...DESKTOP_HEIST_TARGET],
    }
  }

  // 2. Mobile / Phone Landscape (e.g. 844x390, 915x412):
  //    Pulls back & swings slightly side-on (`yaw = 96°`, `cam.x = 10.7m` clear of trees!) so
  //    Santa (all 3 lanes) + Cart + Reindeer + 15m of oncoming traffic are all crisp & large!
  if (isCompactLandscape) {
    const wideT = clamp01((aspect - 1.45) / 0.75)
    const centerPose = {
      distance: Number(lerp(12.6, 11.5, wideT).toFixed(2)),
      yaw: Number(lerp(104.0, 96.0, wideT).toFixed(1)),
      pitch: Number(lerp(17.5, 15.5, wideT).toFixed(1)),
      tx: -0.4,
      ty: 1.0,
      tz: Number(lerp(1.5, 1.9, wideT).toFixed(2)),
      fov: Number(lerp(56, 53, wideT).toFixed(1)),
    }
    const lanePresets = {
      [-1]: {
        ...centerPose,
        distance: Number((centerPose.distance - 0.35).toFixed(2)),
        yaw: Number((centerPose.yaw - 3.2).toFixed(1)),
        tx: Number((centerPose.tx - 0.35).toFixed(2)),
      },
      0: centerPose,
      1: {
        ...centerPose,
        distance: Number((centerPose.distance + 0.35).toFixed(2)),
        yaw: Number((centerPose.yaw + 3.2).toFixed(1)),
        tx: Number((centerPose.tx + 0.35).toFixed(2)),
      },
    }
    const playPos = sphericalPoseToCartesian(centerPose)
    const playTarget = [centerPose.tx, centerPose.ty, centerPose.tz]
    return {
      layoutMode: 'mobile-landscape',
      isMobileLayout: true,
      isPortrait: false,
      isCompactLandscape: true,
      width: w,
      height: h,
      aspect,
      playPose: centerPose,
      playPos,
      playTarget,
      playFov: centerPose.fov,
      lanePresets,
      // Keep Yuki Cafe + Santa + Sleigh + Grinch framed cleanly right of compact landscape menu
      menuPos: [9.4, 3.35, 10.6],
      menuTarget: [-1.4, 0.9, 2.2],
      menuFov: 53,
      heistPos: [7.6, 2.9, 8.6],
      heistTarget: [-0.8, 0.92, 1.8],
    }
  }

  // 3. Portrait Phone & Narrow Tablet (`aspect < 1.25`):
  //    Smoothly interpolates from narrow phone portrait (`aspect = 0.45`, e.g. 390x844 / 360x800)
  //    to tablet portrait (`aspect = 0.75`, e.g. 768x1024) and square split-screen (`aspect = 1.15`).
  //    `cam.x` stays strictly <= 10.7m across the entire curve (ZERO near-side tree clipping!),
  //    while framing Santa, Sleigh, Reindeer AND 15m of approaching traffic cleanly on screen!
  const portraitT = clamp01((1.0 - aspect) / 0.55) // 1.0 at phone portrait (0.45), 0.45 at iPad (0.75), 0.0 at square (1.0)
  const narrowExtra = aspect < 0.46 ? (0.46 - aspect) * 28.0 : 0.0

  const centerPose = {
    distance: Number((lerp(14.4, 19.6, portraitT) + narrowExtra).toFixed(2)),
    yaw: Number(lerp(116.0, 148.0, portraitT).toFixed(1)),
    pitch: Number(lerp(18.5, 24.0, portraitT).toFixed(1)),
    tx: Number(lerp(-0.45, -0.75, portraitT).toFixed(2)),
    ty: Number(lerp(0.95, 0.85, portraitT).toFixed(2)),
    tz: Number(lerp(1.25, 0.35, portraitT).toFixed(2)),
    fov: Number(lerp(56, 66, portraitT).toFixed(1)),
  }

  // Dynamic lane tracking on narrow screens gently centers Santa & his gift sack cleanly inside
  // the viewport when dodging into Top (-1) or Bottom (+1) lane while keeping 12-15m of traffic visible!
  const topShiftX = Number(lerp(0.3, 0.5, portraitT).toFixed(2))
  const topShiftZ = Number(lerp(0.4, 1.0, portraitT).toFixed(2))
  const botShiftX = Number(lerp(0.3, 0.6, portraitT).toFixed(2))
  const botShiftZ = Number(lerp(0.25, 0.4, portraitT).toFixed(2))
  const lanePresets = {
    [-1]: {
      ...centerPose,
      distance: Number((centerPose.distance + 0.2).toFixed(2)),
      yaw: Number((centerPose.yaw + lerp(2.2, 4.5, portraitT)).toFixed(1)),
      tx: Number((centerPose.tx - topShiftX).toFixed(2)),
      tz: Number((centerPose.tz - topShiftZ).toFixed(2)),
    },
    0: centerPose,
    1: {
      ...centerPose,
      distance: Number((centerPose.distance - 0.2).toFixed(2)),
      yaw: Number((centerPose.yaw - lerp(2.0, 3.5, portraitT)).toFixed(1)),
      tx: Number((centerPose.tx + botShiftX).toFixed(2)),
      tz: Number((centerPose.tz + botShiftZ).toFixed(2)),
    },
  }

  const playPos = sphericalPoseToCartesian(centerPose)
  const playTarget = [centerPose.tx, centerPose.ty, centerPose.tz]

  // Portrait Main Menu camera: places Yuki Cafe, Santa sipping coffee, Parked Sleigh & Grinch cleanly
  // in the upper ~45% of the portrait viewport right above the bottom-docked mobile menu card!
  const menuPos = [
    Number(lerp(9.2, 10.4, portraitT).toFixed(2)),
    Number(lerp(3.6, 4.8, portraitT).toFixed(2)),
    Number(lerp(12.2, 16.6, portraitT).toFixed(2)),
  ]
  const menuTarget = [
    Number(lerp(-1.0, 0.25, portraitT).toFixed(2)),
    Number(lerp(0.4, -1.75, portraitT).toFixed(2)),
    Number(lerp(1.8, 0.85, portraitT).toFixed(2)),
  ]
  const menuFov = Number(lerp(55, 64, portraitT).toFixed(1))

  const heistPos = [
    Number(lerp(7.8, 9.6, portraitT).toFixed(2)),
    Number(lerp(3.2, 5.2, portraitT).toFixed(2)),
    Number(lerp(8.6, 10.8, portraitT).toFixed(2)),
  ]
  const heistTarget = [
    Number(lerp(-0.9, -0.35, portraitT).toFixed(2)),
    Number(lerp(0.9, 0.85, portraitT).toFixed(2)),
    Number(lerp(1.6, 1.1, portraitT).toFixed(2)),
  ]

  return {
    layoutMode: isPortrait ? 'mobile-portrait' : 'tablet',
    isMobileLayout: true,
    isPortrait,
    isCompactLandscape: false,
    width: w,
    height: h,
    aspect,
    playPose: centerPose,
    playPos,
    playTarget,
    playFov: centerPose.fov,
    lanePresets,
    menuPos,
    menuTarget,
    menuFov,
    heistPos,
    heistTarget,
  }
}

export const INITIAL_HARDWARE = detectDeviceHardware()

/**
 * Live viewport & device profile hook reacting smoothly to window resizes & phone rotation.
 */
export function useViewportProfile() {
  const [profile, setProfile] = useState(() => {
    if (typeof window === 'undefined') {
      return {
        ...computeViewportCameraProfile(1280, 720, false),
        isTouch: false,
        isMobileDevice: false,
        hardwareTier: 'high',
        nativeDpr: 1,
      }
    }
    const hw = INITIAL_HARDWARE
    return {
      ...computeViewportCameraProfile(window.innerWidth, window.innerHeight, hw.isTouch),
      isTouch: hw.isTouch,
      isMobileDevice: hw.isMobileDevice,
      hardwareTier: hw.hardwareTier,
      nativeDpr: hw.nativeDpr,
    }
  })

  useEffect(() => {
    let rafId = null
    const handleResize = () => {
      if (rafId !== null) return
      rafId = window.requestAnimationFrame(() => {
        rafId = null
        const coarseNow = window.matchMedia?.('(pointer: coarse)')?.matches ?? false
        const touchNow = coarseNow || INITIAL_HARDWARE.isTouch || (navigator.maxTouchPoints || 0) > 0
        const nextCam = computeViewportCameraProfile(window.innerWidth, window.innerHeight, touchNow)
        setProfile((prev) => {
          if (
            prev.width === nextCam.width &&
            prev.height === nextCam.height &&
            prev.isTouch === touchNow
          ) {
            return prev
          }
          return {
            ...nextCam,
            isTouch: touchNow,
            isMobileDevice: INITIAL_HARDWARE.isMobileDevice || (touchNow && Math.min(nextCam.width, nextCam.height) <= 920),
            hardwareTier: INITIAL_HARDWARE.hardwareTier,
            nativeDpr: window.devicePixelRatio || 1,
          }
        })
      })
    }

    window.addEventListener('resize', handleResize, { passive: true })
    window.addEventListener('orientationchange', handleResize, { passive: true })
    return () => {
      window.removeEventListener('resize', handleResize)
      window.removeEventListener('orientationchange', handleResize)
      if (rafId !== null) window.cancelAnimationFrame(rafId)
    }
  }, [])

  return profile
}
