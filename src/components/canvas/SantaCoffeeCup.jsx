import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { getToonMaterial } from '../../utils/toonMaterial'

const STEAM_COUNT = 3
const SIDEWALK_Y = 0.14

/**
 * Cel-shaded 3D Yuki Cafe Festive Coffee Cup + animated curling white steam puffs!
 *
 * - While `mode === 'held'`: tracks Santa's live `Hand_R` bone world matrix seamlessly
 *   as he sips hot winter coffee outside Yuki Cafe.
 * - The exact frame `mode` flips `'held' -> 'dropped'` (when Grinch steals the sleigh!):
 *   launches into a lively spinning parabolic drop onto Yuki Cafe's snowy sidewalk,
 *   bounces softly once, and stays behind scrolling naturally with the receding street!
 * - Zero overhead during normal gameplay (`visible = false` once behind camera).
 */
export function SantaCoffeeCup({ handBoneRef, introDirectorRef }) {
  const cupGroupRef = useRef(null)
  const cupBodyRef = useRef(null)
  const steamRefs = useRef([])

  const resources = useMemo(() => {
    // Stylized chunky cafe takeaway cup proportions so it reads crisply from the Main Menu camera!
    const cupGeo = new THREE.CylinderGeometry(0.076, 0.056, 0.185, 14)
    const cupOutlineGeo = new THREE.CylinderGeometry(0.088, 0.068, 0.198, 14)
    const lidGeo = new THREE.CylinderGeometry(0.084, 0.081, 0.032, 14)
    const lidOutlineGeo = new THREE.CylinderGeometry(0.095, 0.092, 0.042, 14)
    const sleeveGeo = new THREE.CylinderGeometry(0.074, 0.064, 0.072, 14)
    const coffeeGeo = new THREE.CylinderGeometry(0.064, 0.064, 0.01, 12)
    const handleGeo = new THREE.TorusGeometry(0.048, 0.013, 8, 14, Math.PI * 1.15)
    const steamGeo = new THREE.SphereGeometry(0.052, 9, 7)

    const redMat =
      getToonMaterial('Mat_Env_RedAccent') ||
      getToonMaterial('Mat_Santa_CoatRed') ||
      new THREE.MeshBasicMaterial({ color: '#d82634' })
    const creamMat =
      getToonMaterial('Mat_Env_WallCream') ||
      getToonMaterial('Mat_Env_Snow') ||
      new THREE.MeshBasicMaterial({ color: '#f7f1e3' })
    const woodMat =
      getToonMaterial('Mat_Env_Wood') ||
      new THREE.MeshBasicMaterial({ color: '#6b3e26' })
    const outlineMat =
      getToonMaterial('Mat_ToonOutline') ||
      new THREE.MeshBasicMaterial({ color: '#0b1120', side: THREE.BackSide })

    const coffeeMat = new THREE.MeshBasicMaterial({ color: '#2b160c' })
    const steamMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
    })

    return {
      cupGeo,
      cupOutlineGeo,
      lidGeo,
      lidOutlineGeo,
      sleeveGeo,
      coffeeGeo,
      handleGeo,
      steamGeo,
      redMat,
      creamMat,
      woodMat,
      outlineMat,
      coffeeMat,
      steamMat,
    }
  }, [])

  useEffect(() => {
    return () => {
      resources.cupGeo.dispose()
      resources.cupOutlineGeo.dispose()
      resources.lidGeo.dispose()
      resources.lidOutlineGeo.dispose()
      resources.sleeveGeo.dispose()
      resources.coffeeGeo.dispose()
      resources.handleGeo.dispose()
      resources.steamGeo.dispose()
      resources.coffeeMat.dispose()
      resources.steamMat.dispose()
    }
  }, [resources])

  const stateRef = useRef({
    prevMode: 'hidden',
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    rot: new THREE.Euler(),
    angVel: new THREE.Vector3(),
    grounded: false,
    steamClock: 0,
    tmpPos: new THREE.Vector3(),
    tmpQuat: new THREE.Quaternion(),
    tmpScale: new THREE.Vector3(),
    tmpOff: new THREE.Vector3(),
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
      return
    }

    if (mode === 'held') {
      const handBone = handBoneRef?.current
      if (!handBone) {
        grp.visible = false
        return
      }
      handBone.updateWorldMatrix(true, false)
      handBone.matrixWorld.decompose(st.tmpPos, st.tmpQuat, st.tmpScale)

      // Offset slightly forward along Santa's facing vector (+X/+Z) & upward so the red Yuki Cafe
      // cup sits crisply in Santa's mitten palm clearly in front of his beard (never hidden!)
      const yaw = dir.santa.yaw || 0
      const fwdX = Math.sin(yaw)
      const fwdZ = Math.cos(yaw)
      st.pos.set(
        st.tmpPos.x + fwdX * 0.14,
        st.tmpPos.y + 0.04,
        st.tmpPos.z + fwdZ * 0.14,
      )

      grp.visible = true
      grp.position.copy(st.pos)
      grp.quaternion.identity()
      // Keep the steaming cafe cup upright in Santa's hand with gentle natural sip tilt as hand rises!
      const sipHeight = THREE.MathUtils.clamp((st.tmpPos.y - (dir.santa.y + 1.16)) / 0.24, 0, 1)
      body.rotation.set(-0.24 * sipHeight, yaw + 0.45, 0.12 * sipHeight)
      st.prevMode = 'held'
      st.grounded = false
    } else if (mode === 'dropped') {
      if (st.prevMode !== 'dropped') {
        // Launch out of Santa's startled flung mitten onto Yuki Cafe's snowy sidewalk!
        if (st.prevMode !== 'held') {
          st.pos.set(dir.santa.x + 0.25, dir.santa.y + 1.25, dir.santa.z + 0.15)
        }
        st.vel.set(0.65, 2.55, 0.42)
        st.rot.set(0.25, 0.4, -0.35)
        st.angVel.set(7.5, 4.2, -9.2)
        st.grounded = false
        st.prevMode = 'dropped'
      }

      // Scroll backward with Yuki Cafe's snowy sidewalk!
      st.pos.z -= (dir.roadSpeed || 0) * dt

      if (!st.grounded) {
        st.vel.y -= 13.5 * dt
        st.pos.x += st.vel.x * dt
        st.pos.y += st.vel.y * dt
        st.pos.z += st.vel.z * dt
        st.rot.x += st.angVel.x * dt
        st.rot.y += st.angVel.y * dt
        st.rot.z += st.angVel.z * dt

        const floorY = SIDEWALK_Y + 0.055
        if (st.pos.y <= floorY) {
          st.pos.y = floorY
          if (Math.abs(st.vel.y) > 0.75) {
            // Cute single crisp snow bounce!
            st.vel.y = -st.vel.y * 0.32
            st.vel.x *= 0.45
            st.vel.z *= 0.45
            st.angVel.multiplyScalar(0.42)
          } else {
            st.grounded = true
            st.vel.set(0, 0, 0)
            st.rot.x = Math.PI * 0.47
          }
        }
      }

      grp.visible = st.pos.z > -22
      grp.position.copy(st.pos)
      grp.quaternion.identity()
      body.rotation.copy(st.rot)
    }

    // Animate 3 curling cartoon white steam wisps rising warmly from the mug!
    const showSteam = mode === 'held' || (!st.grounded && st.pos.z > -16)
    for (let i = 0; i < STEAM_COUNT; i += 1) {
      const puff = steamRefs.current[i]
      if (!puff) continue
      puff.visible = showSteam
      if (!showSteam) continue
      const phase = (st.steamClock * 0.85 + i / STEAM_COUNT) % 1
      const swirl = Math.sin(phase * Math.PI * 2 + i * 2.1) * 0.052
      puff.position.set(swirl, 0.13 + phase * 0.34, Math.cos(phase * Math.PI * 2 + i) * 0.035)
      const s = Math.sin(phase * Math.PI) * (0.62 + phase * 0.95)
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
      name="Santa_YukiCafe_CoffeeCup"
    >
      <group ref={cupBodyRef}>
        {/* Festive red takeaway mug body + toon outline */}
        <mesh geometry={resources.cupGeo} material={resources.redMat} castShadow />
        <mesh geometry={resources.cupOutlineGeo} material={resources.outlineMat} />
        {/* Warm kraft café cup sleeve */}
        <mesh geometry={resources.sleeveGeo} material={resources.woodMat} position={[0, -0.006, 0]} />
        {/* White ceramic/cafe rim lid + outline + roasted dark coffee surface */}
        <mesh geometry={resources.lidGeo} material={resources.creamMat} position={[0, 0.098, 0]} />
        <mesh geometry={resources.lidOutlineGeo} material={resources.outlineMat} position={[0, 0.098, 0]} />
        <mesh geometry={resources.coffeeGeo} material={resources.coffeeMat} position={[0, 0.112, 0]} />
        {/* Little ceramic handle loop */}
        <mesh
          geometry={resources.handleGeo}
          material={resources.creamMat}
          position={[0.072, 0.006, 0]}
          rotation={[0, 0, -Math.PI * 0.55]}
        />
      </group>

      {/* Curling white cartoon coffee steam puffs rising vertically in world Y */}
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
