import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { getCustomToonMaterial, getToonMaterial } from '../../utils/toonMaterial'
import { soundEngine } from '../../utils/soundEngine'

const STEAM_COUNT = 3
const SIDEWALK_Y = 0.14

// Exact center of Santa's right mitten palm in `Hand_R` bone local space (measured directly
// from all 182 `Hand_R`-weighted vertices of `Santa_Mittens` in `santa.blend`!)
const PALM_LOCAL = new THREE.Vector3(0.037, 0.089, -0.043)

// Exact center of the ceramic mug's C-handle outer grip bar in mug-body local space.
// Keeping the mug body centered at (0, 0, 0) means:
//  - While held: locking HANDLE_GRIP_LOCAL to `handBone.localToWorld(PALM_LOCAL)` places the
//    C-handle squarely inside Santa's mitten with ZERO floating!
//  - The instant it's tossed: the mug tumbles smoothly around its true physical center of mass
//    with ZERO position pop or rotation snap!
const HANDLE_GRIP_LOCAL = new THREE.Vector3(-0.122, 0.0, 0.0)

function createCeramicMugGeometries() {
  // 1. Sculpted cozy stoneware ceramic mug profile (LatheGeometry around +Y axis):
  //    Recessed stoneware foot -> gently curved belly -> thick rolled lip -> real hollow inner cup!
  const bodyPts = [
    new THREE.Vector2(0.0, -0.084),
    new THREE.Vector2(0.048, -0.084),
    new THREE.Vector2(0.056, -0.086), // foot ring bottom
    new THREE.Vector2(0.062, -0.078), // foot taper
    new THREE.Vector2(0.067, -0.044), // lower belly
    new THREE.Vector2(0.073, 0.008), // full cozy stoneware belly
    new THREE.Vector2(0.075, 0.058), // upper wall
    new THREE.Vector2(0.078, 0.078), // gentle flared ceramic lip
    new THREE.Vector2(0.076, 0.086), // rolled rim crest outer
    new THREE.Vector2(0.068, 0.086), // rolled rim crest inner
    new THREE.Vector2(0.064, 0.077), // inner rim bevel
    new THREE.Vector2(0.063, 0.052), // hollow inner wall down below coffee surface
    new THREE.Vector2(0.0, 0.052),
  ]
  const bodyGeo = new THREE.LatheGeometry(bodyPts, 24)
  bodyGeo.computeVertexNormals()

  // 2. Clean BackSide cel-shaded ink outline shell matching Santa's crisp anime line weight
  const outlinePts = [
    new THREE.Vector2(0.0, -0.091),
    new THREE.Vector2(0.062, -0.092),
    new THREE.Vector2(0.070, -0.079),
    new THREE.Vector2(0.075, -0.044),
    new THREE.Vector2(0.081, 0.008),
    new THREE.Vector2(0.083, 0.058),
    new THREE.Vector2(0.086, 0.080),
    new THREE.Vector2(0.080, 0.092),
    new THREE.Vector2(0.066, 0.092),
    new THREE.Vector2(0.061, 0.082),
  ]
  const bodyOutlineGeo = new THREE.LatheGeometry(outlinePts, 24)
  bodyOutlineGeo.computeVertexNormals()

  // 3. Subtle artisan darker-tan glazed stoneware accent band wrapping the lower-mid belly
  const bandPts = [
    new THREE.Vector2(0.0685, -0.046),
    new THREE.Vector2(0.0718, -0.024),
    new THREE.Vector2(0.0742, -0.002),
  ]
  const bandGeo = new THREE.LatheGeometry(bandPts, 24)
  bandGeo.computeVertexNormals()

  // 4. Warm cream glazed lip ring accentuating the thick ceramic rim
  const rimPts = [
    new THREE.Vector2(0.0772, 0.074),
    new THREE.Vector2(0.079, 0.080),
    new THREE.Vector2(0.0766, 0.0872),
    new THREE.Vector2(0.0674, 0.0872),
    new THREE.Vector2(0.0634, 0.078),
  ]
  const rimGeo = new THREE.LatheGeometry(rimPts, 24)
  rimGeo.computeVertexNormals()

  // 5. Proper ergonomic ceramic C-handle cleanly welded into upper & lower -X mug walls
  //    (outer spine passes right through x = -0.128 so Santa's right mitten wraps cleanly around it!)
  const handleCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.064, 0.050, 0),
    new THREE.Vector3(-0.104, 0.055, 0),
    new THREE.Vector3(-0.128, 0.026, 0),
    new THREE.Vector3(-0.128, -0.024, 0),
    new THREE.Vector3(-0.102, -0.053, 0),
    new THREE.Vector3(-0.062, -0.047, 0),
  ])
  const handleGeo = new THREE.TubeGeometry(handleCurve, 20, 0.0145, 10, false)
  const handleOutlineGeo = new THREE.TubeGeometry(handleCurve, 20, 0.0205, 10, false)

  // 6. Hot freshly brewed dark coffee + warm hazelnut crema highlight nestled below the rim
  const coffeeGeo = new THREE.CircleGeometry(0.0635, 20)
  coffeeGeo.rotateX(-Math.PI / 2)

  const cremaGeo = new THREE.RingGeometry(0.048, 0.0625, 20)
  cremaGeo.rotateX(-Math.PI / 2)

  const steamGeo = new THREE.SphereGeometry(0.042, 9, 7)

  return {
    bodyGeo,
    bodyOutlineGeo,
    bandGeo,
    rimGeo,
    handleGeo,
    handleOutlineGeo,
    coffeeGeo,
    cremaGeo,
    steamGeo,
  }
}

/**
 * Cel-shaded Light-Brown Ceramic Coffee Mug + Ergonomic C-Handle + curling hot steam wisps!
 *
 * - While `mode === 'held'`: anchors the ceramic C-handle squarely inside Santa's live `Hand_R`
 *   mitten palm (`PALM_LOCAL`) so he grips the handle cleanly with zero floating, keeps the hot
 *   coffee level while raising it, tilts smoothly toward his mustache on each cozy sip, and
 *   follows his natural wrist flick during his genuine double-take & side-toss!
 * - The exact frame `mode` flips `'held' -> 'dropped'` (at `u = 0.48` of `Santa_Startled_Chase`):
 *   releases cleanly along Santa's outward-right side-toss onto Yuki Cafe's snowy sidewalk with
 *   grounded low-arc physics, natural end-over-end tumble, and a soft snow landing!
 */
export function SantaCoffeeCup({ handBoneRef, introDirectorRef }) {
  const cupGroupRef = useRef(null)
  const cupBodyRef = useRef(null)
  const steamRefs = useRef([])

  const resources = useMemo(() => {
    const geos = createCeramicMugGeometries()

    // Warm cafe-latte light-brown glazed ceramic stoneware (true project NG_ToonShader!)
    const mugBodyMat = getCustomToonMaterial('Mat_Santa_CoffeeMug_Body', {
      baseColor: [0.585, 0.305, 0.145], // warm light brown (#c9966a)
      shadowColor: [0.245, 0.102, 0.038], // rich roasted umber shadow
      highlightColor: [0.89, 0.74, 0.58], // crisp ceramic glaze shine
      rimColor: [0.92, 0.75, 0.56],
      rimStrength: 0.36,
      specularStrength: 0.48,
      specularRoughness: 0.16,
      shadowThreshold: 0.33,
    })

    // Subtle darker toasted-caramel stoneware stripe for hand-thrown pottery depth
    const mugBandMat = getCustomToonMaterial('Mat_Santa_CoffeeMug_Band', {
      baseColor: [0.385, 0.178, 0.072],
      shadowColor: [0.155, 0.058, 0.022],
      highlightColor: [0.68, 0.44, 0.27],
      rimColor: [0.74, 0.50, 0.32],
      rimStrength: 0.26,
      specularStrength: 0.34,
      specularRoughness: 0.22,
      shadowThreshold: 0.33,
    })

    // Warm cream stoneware glaze on the thick rolled ceramic lip
    const mugRimMat = getCustomToonMaterial('Mat_Santa_CoffeeMug_Rim', {
      baseColor: [0.76, 0.56, 0.38],
      shadowColor: [0.36, 0.22, 0.12],
      highlightColor: [0.96, 0.90, 0.80],
      rimColor: [0.96, 0.86, 0.72],
      rimStrength: 0.34,
      specularStrength: 0.52,
      specularRoughness: 0.14,
      shadowThreshold: 0.33,
    })

    // Matching crisp anime BackSide ink outline
    const baseOutline = getToonMaterial('Mat_ToonOutline')
    const outlineMat = new THREE.MeshBasicMaterial({
      color: baseOutline ? baseOutline.color.clone() : new THREE.Color('#0b1120'),
      side: THREE.BackSide,
    })

    const coffeeMat = new THREE.MeshBasicMaterial({ color: '#241108' })
    const cremaMat = new THREE.MeshBasicMaterial({ color: '#7a4a24' })
    const steamMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
    })

    return {
      ...geos,
      mugBodyMat,
      mugBandMat,
      mugRimMat,
      outlineMat,
      coffeeMat,
      cremaMat,
      steamMat,
    }
  }, [])

  useEffect(() => {
    return () => {
      resources.bodyGeo.dispose()
      resources.bodyOutlineGeo.dispose()
      resources.bandGeo.dispose()
      resources.rimGeo.dispose()
      resources.handleGeo.dispose()
      resources.handleOutlineGeo.dispose()
      resources.coffeeGeo.dispose()
      resources.cremaGeo.dispose()
      resources.steamGeo.dispose()
      resources.outlineMat.dispose()
      resources.coffeeMat.dispose()
      resources.cremaMat.dispose()
      resources.steamMat.dispose()
    }
  }, [resources])

  const stateRef = useRef({
    prevMode: 'hidden',
    pos: new THREE.Vector3(),
    prevPos: new THREE.Vector3(),
    handVel: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    quat: new THREE.Quaternion(),
    angVel: new THREE.Vector3(),
    grounded: false,
    playedImpactSfx: false,
    steamClock: 0,
    tmpPalm: new THREE.Vector3(),
    tmpGripOff: new THREE.Vector3(),
    tmpEuler: new THREE.Euler(0, 0, 0, 'YZX'),
    tmpStepQuat: new THREE.Quaternion(),
    tmpAxis: new THREE.Vector3(),
  })

  useFrame((_, rawDelta) => {
    const grp = cupGroupRef.current
    const body = cupBodyRef.current
    const dir = introDirectorRef?.current
    if (!grp || !body || !dir) return

    const mode = dir.santa.coffeeCupMode || 'hidden'
    const st = stateRef.current
    const dt = Math.min(rawDelta, 0.05)
    st.steamClock += dt

    if (mode === 'hidden') {
      grp.visible = false
      st.prevMode = 'hidden'
      st.grounded = false
      st.playedImpactSfx = false
      return
    }

    if (mode === 'held') {
      const handBone = handBoneRef?.current
      if (!handBone) {
        grp.visible = false
        return
      }

      // 1. Exact world position of Santa's right mitten palm (`Hand_R` bone local -> world)
      handBone.updateWorldMatrix(true, false)
      st.tmpPalm.copy(PALM_LOCAL)
      handBone.localToWorld(st.tmpPalm)

      // 2. Smooth natural mug orientation:
      //    - Idle: mug body extends forward-inward (-52 deg relative to Santa +X) completely clear
      //      of Santa's belly & beard; as his hand lifts to sip, mug swings slightly inward &
      //      tilts gently toward his mustache/lips!
      //    - Genuine reaction (`coffeeReactionU` in 0..0.48): stays steady on double-take, then
      //      follows his natural outward-right arm sweep & wrist flick right up to release!
      const yaw = dir.santa.yaw || 0
      const reactU = dir.santa.coffeeReactionU || 0

      let localYaw = -0.908 // -52 deg: mug sits forward-inward cleanly in front of coat/beard
      let tiltZ = 0.0
      let tiltX = 0.0

      if (reactU <= 0.001) {
        // Relaxed coffee idle:
        // - `sipS` smoothly swings the mug inward from -52 deg (chest hold) to -8 deg (directly at lips)
        //   as Santa lifts his mitten from 0.94m up to 1.28m.
        // - `pourS` keeps the hot coffee level while lifting past his beard, then smoothly tilts the
        //   mug rim right beneath his mustache (-26 deg inward, -16 deg lip-back / base-forward) so
        //   the rim reaches his mouth cleanly with ZERO beard overlap!
        const handRelY = st.tmpPalm.y - (dir.santa.y || 0)
        const sipLift = THREE.MathUtils.clamp((handRelY - 0.94) / 0.34, 0, 1)
        const sipSmooth = sipLift * sipLift * (3 - 2 * sipLift)
        const pourLift = THREE.MathUtils.clamp((handRelY - 1.12) / 0.17, 0, 1)
        const pourSmooth = pourLift * pourLift * (3 - 2 * pourLift)
        localYaw = -0.908 + 0.768 * sipSmooth
        tiltZ = -0.454 * pourSmooth
        tiltX = -0.279 * pourSmooth
      } else {
        // Genuine double-take -> chest windup -> outward-right side-toss sweep (u = 0..0.48)
        const tossSweep = THREE.MathUtils.clamp((reactU - 0.30) / 0.18, 0, 1)
        const tossEase = tossSweep * tossSweep * (3 - 2 * tossSweep)
        localYaw = -0.908 - 0.46 * tossEase
        tiltZ = 0.46 * tossEase // tilts naturally outward as wrist flicks to discard!
        tiltX = 0.14 * tossEase
      }

      st.tmpEuler.set(tiltX, yaw + localYaw, tiltZ, 'YZX')
      st.quat.setFromEuler(st.tmpEuler)

      // 3. Place mug center so `HANDLE_GRIP_LOCAL` sits IDENTICALLY on `tmpPalm` (ZERO float!)
      st.tmpGripOff.copy(HANDLE_GRIP_LOCAL).applyQuaternion(st.quat)
      st.prevPos.copy(st.pos)
      st.pos.copy(st.tmpPalm).sub(st.tmpGripOff)

      if (st.prevMode === 'held' && dt > 1e-4) {
        st.handVel
          .copy(st.pos)
          .sub(st.prevPos)
          .divideScalar(dt)
      } else {
        st.handVel.set(0, 0, 0)
      }

      grp.visible = true
      grp.position.copy(st.pos)
      grp.quaternion.identity()
      body.quaternion.copy(st.quat)
      st.prevMode = 'held'
      st.grounded = false
      st.playedImpactSfx = false
    } else if (mode === 'dropped') {
      if (st.prevMode !== 'dropped') {
        if (st.prevMode !== 'held') {
          st.pos.set(dir.santa.x - 0.42, dir.santa.y + 1.0, dir.santa.z + 0.45)
          st.quat.identity()
          st.handVel.set(0, 0, 0)
        }

        // Grounded, genuine outward-right side-toss onto Yuki Cafe's snowy sidewalk!
        // Santa's right vector = (-cos(yaw), 0, +sin(yaw)); blends subtle actual hand velocity
        // with a realistic low toss arc (NOT a dramatic sky-high cartoon pop!) keeping the mug
        // cleanly on Yuki Cafe's snowbank well clear of both the cafe wall and the street lanes!
        const yaw = dir.santa.yaw || 0
        const rightX = -Math.cos(yaw)
        const rightZ = Math.sin(yaw)
        const fwdX = Math.sin(yaw)
        const fwdZ = Math.cos(yaw)

        const tossSide = 1.48
        const tossFwd = 0.24
        st.vel.set(
          rightX * tossSide + fwdX * tossFwd + THREE.MathUtils.clamp(st.handVel.x * 0.22, -0.55, 0.55),
          0.95 + THREE.MathUtils.clamp(st.handVel.y * 0.16, -0.25, 0.35),
          rightZ * tossSide + fwdZ * tossFwd + THREE.MathUtils.clamp(st.handVel.z * 0.22, -0.55, 0.55),
        )

        // Authentic tumble rolling naturally around Santa's outward toss axis
        st.angVel.set(
          fwdX * 5.8 + 1.4,
          -2.4,
          fwdZ * 5.8 - 2.2,
        )
        st.grounded = false
        st.prevMode = 'dropped'
      }

      // Scroll smoothly backward with Yuki Cafe's snowy sidewalk as the chase launches!
      st.pos.z -= (dir.roadSpeed || 0) * dt

      if (!st.grounded) {
        st.vel.y -= 12.8 * dt
        st.pos.x += st.vel.x * dt
        st.pos.y += st.vel.y * dt
        st.pos.z += st.vel.z * dt

        // Keep mug cleanly inside Yuki Cafe's snowy sidewalk (never clipping into the storefront wall!)
        if (st.pos.x < -6.92) {
          st.pos.x = -6.92
          st.vel.x = Math.abs(st.vel.x) * 0.25
        }

        const angSpeed = st.angVel.length()
        if (angSpeed > 1e-4) {
          st.tmpAxis.copy(st.angVel).divideScalar(angSpeed)
          st.tmpStepQuat.setFromAxisAngle(st.tmpAxis, angSpeed * dt)
          st.quat.premultiply(st.tmpStepQuat).normalize()
        }

        const floorY = SIDEWALK_Y + 0.072
        if (st.pos.y <= floorY) {
          st.pos.y = floorY
          if (!st.playedImpactSfx) {
            st.playedImpactSfx = true
            soundEngine.playMugShatter()
          }
          if (Math.abs(st.vel.y) > 0.65) {
            // Soft cushioned landing in fresh sidewalk snow!
            st.vel.y = -st.vel.y * 0.18
            st.vel.x *= 0.34
            st.vel.z *= 0.34
            st.angVel.multiplyScalar(0.32)
          } else {
            st.grounded = true
            st.vel.set(0, 0, 0)
            st.angVel.set(0, 0, 0)
            // Settle naturally resting on its ceramic side in the soft snow
            st.tmpEuler.set(Math.PI * 0.46, 0.55, 0.25, 'YXZ')
            st.quat.setFromEuler(st.tmpEuler)
          }
        }
      }

      grp.visible = st.pos.z > -22
      grp.position.copy(st.pos)
      grp.quaternion.identity()
      body.quaternion.copy(st.quat)
    }

    // Animate 3 subtle curling steam wisps rising warmly from the hot coffee!
    const showSteam = mode === 'held' || (!st.grounded && st.pos.z > -16)
    for (let i = 0; i < STEAM_COUNT; i += 1) {
      const puff = steamRefs.current[i]
      if (!puff) continue
      puff.visible = showSteam
      if (!showSteam) continue
      const phase = (st.steamClock * 0.78 + i / STEAM_COUNT) % 1
      const swirl = Math.sin(phase * Math.PI * 2 + i * 2.1) * 0.044
      puff.position.set(swirl, 0.11 + phase * 0.30, Math.cos(phase * Math.PI * 2 + i) * 0.030)
      const s = Math.sin(phase * Math.PI) * (0.52 + phase * 0.82)
      puff.scale.setScalar(Math.max(0.001, s))
    }
  })

  return (
    <group
      ref={(el) => {
        cupGroupRef.current = el
        if (el && !el.userData.rrInit) {
          el.userData.rrInit = true
          el.visible = false
        }
      }}
      name="Santa_YukiCafe_CoffeeMug"
    >
      <group ref={cupBodyRef}>
        {/* Sculpted light-brown ceramic stoneware mug body + crisp anime BackSide outline */}
        <mesh geometry={resources.bodyGeo} material={resources.mugBodyMat} castShadow receiveShadow />
        <mesh geometry={resources.bodyOutlineGeo} material={resources.outlineMat} />

        {/* Subtle artisan darker-tan pottery accent stripe + warm cream glazed rolled lip */}
        <mesh geometry={resources.bandGeo} material={resources.mugBandMat} />
        <mesh geometry={resources.rimGeo} material={resources.mugRimMat} />

        {/* Proper ergonomic ceramic C-handle cleanly welded to mug wall + crisp BackSide outline */}
        <mesh geometry={resources.handleGeo} material={resources.mugBodyMat} castShadow receiveShadow />
        <mesh geometry={resources.handleOutlineGeo} material={resources.outlineMat} />

        {/* Recessed dark roasted coffee + warm hazelnut crema ring */}
        <mesh geometry={resources.coffeeGeo} material={resources.coffeeMat} position={[0, 0.068, 0]} />
        <mesh geometry={resources.cremaGeo} material={resources.cremaMat} position={[0, 0.069, 0]} />
      </group>

      {/* Subtle warm steam puffs rising vertically in world Y */}
      {[0, 1, 2].map((i) => (
        <mesh
          key={i}
          ref={(el) => {
            steamRefs.current[i] = el
          }}
          geometry={resources.steamGeo}
          material={resources.steamMat}
          renderOrder={3}
        />
      ))}
    </group>
  )
}
