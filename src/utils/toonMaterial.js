import * as THREE from 'three'
import toonPalette from '../config/toonPalette.json'

const RAMP_WIDTH = 512

const materialCache = new Map()
const rampTextureCache = new Map()
const emissiveRegistry = []

// Live real-time lighting uniforms shared by ALL non-emissive toon shaders (zero shader recompiles!)
// - `uWorldLight`: dims/brightens all world surfaces (road, snow, buildings, trees, characters)
//   into deep realistic midnight contrast while keeping every light source blazing!
// - `uLocalBounce`: scales warm golden / crimson local point-light bounce onto nearby surfaces!
const GLOBAL_LIGHT_UNIFORMS = {
  uWorldLight: { value: 1.0 },
  uLocalBounce: { value: 1.0 },
}

const LIVE_LIGHT_CTRL = {
  worldLight: 1.0,
  localBounce: 1.0,
  emissiveScale: 1.0,
  carBeams: 1.0,
}

function linearColor(rgb) {
  return new THREE.Color().setRGB(rgb[0], rgb[1], rgb[2], THREE.LinearSRGBColorSpace)
}

function linearToSrgbByte(value) {
  const clamped = Math.max(0, Math.min(1, value))
  const srgb = clamped <= 0.0031308
    ? clamped * 12.92
    : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055
  return Math.round(Math.max(0, Math.min(1, srgb)) * 255)
}

function createRampTexture(stops, cacheKey) {
  if (rampTextureCache.has(cacheKey)) {
    return rampTextureCache.get(cacheKey)
  }

  const sorted = [...stops].sort((a, b) => a.pos - b.pos)
  const data = new Uint8Array(RAMP_WIDTH * 4)

  for (let i = 0; i < RAMP_WIDTH; i += 1) {
    const t = i / (RAMP_WIDTH - 1)
    let rgb = sorted[0].color

    if (t >= sorted[sorted.length - 1].pos) {
      rgb = sorted[sorted.length - 1].color
    } else if (t > sorted[0].pos) {
      for (let j = 0; j < sorted.length - 1; j += 1) {
        const a = sorted[j]
        const b = sorted[j + 1]
        if (t >= a.pos && t <= b.pos) {
          const span = Math.max(1e-5, b.pos - a.pos)
          const f = (t - a.pos) / span
          rgb = [
            a.color[0] + (b.color[0] - a.color[0]) * f,
            a.color[1] + (b.color[1] - a.color[1]) * f,
            a.color[2] + (b.color[2] - a.color[2]) * f,
          ]
          break
        }
      }
    }

    const offset = i * 4
    data[offset] = linearToSrgbByte(rgb[0])
    data[offset + 1] = linearToSrgbByte(rgb[1])
    data[offset + 2] = linearToSrgbByte(rgb[2])
    data[offset + 3] = 255
  }

  const texture = new THREE.DataTexture(data, RAMP_WIDTH, 1, THREE.RGBAFormat)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.minFilter = THREE.LinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.wrapS = THREE.ClampToEdgeWrapping
  texture.wrapT = THREE.ClampToEdgeWrapping
  texture.generateMipmaps = false
  texture.needsUpdate = true

  rampTextureCache.set(cacheKey, texture)
  return texture
}

const SHARED_TOON_LIGHT_ACCUMULATOR = /* glsl */ `
float rrDiffuseLum = 0.0;
float rrSpecPeak = 0.0;
float rrSpecRoughnessLocal = 0.22;
float rrRimFacing = 0.0;
`

// Deterministic 9-tap (3x3 Tent) Hardware-PCF shadow filter replacing Three.js 0.187's
// randomized Interleaved Gradient Noise (IGN) Vogel disk sampler, which otherwise creates
// stippled/checkerboard dots when quantized by a sharp cel shader.
const RR_TOON_SHADOW_HELPER_GLSL = /* glsl */ `
#ifdef USE_SHADOWMAP
  #if defined( SHADOWMAP_TYPE_PCF )
    float rrGetToonShadow( sampler2DShadow shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
      float shadow = 1.0;
      shadowCoord.xyz /= shadowCoord.w;
      #ifdef USE_REVERSED_DEPTH_BUFFER
        shadowCoord.z -= shadowBias;
      #else
        shadowCoord.z += shadowBias;
      #endif
      bool inFrustum = shadowCoord.x >= 0.0 && shadowCoord.x <= 1.0 && shadowCoord.y >= 0.0 && shadowCoord.y <= 1.0;
      if ( inFrustum && shadowCoord.z <= 1.0 ) {
        vec2 texelSize = ( vec2( 1.0 ) / shadowMapSize ) * max( shadowRadius, 1.0 );
        float s = 0.0;
        s += texture( shadowMap, vec3( shadowCoord.xy + vec2( -1.0, -1.0 ) * texelSize, shadowCoord.z ) ) * 1.0;
        s += texture( shadowMap, vec3( shadowCoord.xy + vec2(  0.0, -1.0 ) * texelSize, shadowCoord.z ) ) * 2.0;
        s += texture( shadowMap, vec3( shadowCoord.xy + vec2(  1.0, -1.0 ) * texelSize, shadowCoord.z ) ) * 1.0;
        s += texture( shadowMap, vec3( shadowCoord.xy + vec2( -1.0,  0.0 ) * texelSize, shadowCoord.z ) ) * 2.0;
        s += texture( shadowMap, vec3( shadowCoord.xy + vec2(  0.0,  0.0 ) * texelSize, shadowCoord.z ) ) * 4.0;
        s += texture( shadowMap, vec3( shadowCoord.xy + vec2(  1.0,  0.0 ) * texelSize, shadowCoord.z ) ) * 2.0;
        s += texture( shadowMap, vec3( shadowCoord.xy + vec2( -1.0,  1.0 ) * texelSize, shadowCoord.z ) ) * 1.0;
        s += texture( shadowMap, vec3( shadowCoord.xy + vec2(  0.0,  1.0 ) * texelSize, shadowCoord.z ) ) * 2.0;
        s += texture( shadowMap, vec3( shadowCoord.xy + vec2(  1.0,  1.0 ) * texelSize, shadowCoord.z ) ) * 1.0;
        shadow = s / 16.0;
      }
      return mix( 1.0, shadow, shadowIntensity );
    }
  #else
    float rrGetToonShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
      return getShadow( shadowMap, shadowMapSize, shadowIntensity, shadowBias, shadowRadius, shadowCoord );
    }
  #endif
#endif
`

// Patch Three.js's lights_fragment_begin once so directional shadow attenuation is captured
// cleanly in `rrCastShadow` instead of contaminating `directLight.color` before cel quantization.
const PATCHED_LIGHTS_FRAGMENT_BEGIN = THREE.ShaderChunk.lights_fragment_begin.replace(
  'directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;',
  `{
    float rrSh = ( directLight.visible && receiveShadow ) ? rrGetToonShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;
    rrCastShadow = min( rrCastShadow, rrSh );
  }`,
)

function patchToonLightPipeline(
  shader,
  {
    needsRestPos,
    extraUniformDecls,
    specRoughnessExpr,
    evalColorGlsl,
    diffuseWrap = 0.0,
    ambientWeight = 0.12,
  },
) {
  const ndlExpr =
    diffuseWrap > 0.001
      ? `clamp( ( dot( geometryNormal, directLight.direction ) + ${diffuseWrap.toFixed(3)} ) / ${(1.0 + diffuseWrap).toFixed(3)}, 0.0, 1.0 )`
      : 'max( dot( geometryNormal, directLight.direction ), 0.0 )'
  const ambWeightLiteral = ambientWeight.toFixed(3)

  if (needsRestPos) {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vRestBlenderPos;`,
      )
      .replace(
        '#include <begin_vertex>',
        `vRestBlenderPos = vec3( position.x, -position.z, position.y );
#include <begin_vertex>`,
      )
  }

  shader.uniforms.uWorldLight = GLOBAL_LIGHT_UNIFORMS.uWorldLight
  shader.uniforms.uLocalBounce = GLOBAL_LIGHT_UNIFORMS.uLocalBounce

  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>
uniform float uWorldLight;
uniform float uLocalBounce;
${needsRestPos ? 'varying vec3 vRestBlenderPos;' : ''}
${extraUniformDecls}`,
    )
    .replace(
      '#include <shadowmap_pars_fragment>',
      `#include <shadowmap_pars_fragment>
${RR_TOON_SHADOW_HELPER_GLSL}`,
    )
    .replace(
      '#include <lights_toon_pars_fragment>',
      `varying vec3 vViewPosition;
struct ToonMaterial {
  vec3 diffuseColor;
  float diffuseLum;
  float specPeak;
  float specRoughness;
};
void RE_Direct_Toon( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in ToonMaterial material, inout ReflectedLight reflectedLight ) {
  float lightStrength = max( directLight.color.r, max( directLight.color.g, directLight.color.b ) );
  if ( lightStrength < 0.001 ) return;
  float ndl = ${ndlExpr};
  // Accumulate pure smooth vertex-normal diffuse (cast shadow stays separated in rrCastShadow!)
  reflectedLight.directDiffuse.r += ndl * lightStrength;

  vec3 halfDir = normalize( directLight.direction + geometryViewDir );
  float ndh = max( dot( geometryNormal, halfDir ), 0.0 );
  float shininess = mix( 110.0, 10.0, clamp( material.specRoughness, 0.05, 0.55 ) );
  float specVal = pow( ndh, shininess ) * min( lightStrength, 1.0 );
  reflectedLight.directDiffuse.g = max( reflectedLight.directDiffuse.g, specVal );

  // Subtle colored local-light bounce (ONLY activates for saturated colored point lights like
  // the warm golden train & pulsing red crossing lamps — leaves white moonlight 100% untouched!)
  float minC = min( directLight.color.r, min( directLight.color.g, directLight.color.b ) );
  float satFactor = smoothstep( 0.16, 0.42, ( lightStrength - minC ) / max( lightStrength, 1e-4 ) );
  reflectedLight.directSpecular += directLight.color * ( 0.22 + 0.78 * ndl ) * satFactor * 0.24;
}
void RE_IndirectDiffuse_Toon( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in ToonMaterial material, inout ReflectedLight reflectedLight ) {
  float ambLum = dot( irradiance, vec3( 0.2126, 0.7152, 0.0722 ) );
  reflectedLight.indirectDiffuse.r += ambLum * ${ambWeightLiteral};
}
#define RE_Direct          RE_Direct_Toon
#define RE_IndirectDiffuse RE_IndirectDiffuse_Toon`,
    )
    .replace(
      '#include <lights_toon_fragment>',
      `ToonMaterial material;
material.diffuseColor = diffuseColor.rgb;
material.diffuseLum = 0.0;
material.specPeak = 0.0;
material.specRoughness = ${specRoughnessExpr};
float rrCastShadow = 1.0;`,
    )
    .replace('#include <lights_fragment_begin>', PATCHED_LIGHTS_FRAGMENT_BEGIN)
    .replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
{
  ${SHARED_TOON_LIGHT_ACCUMULATOR}
  rrDiffuseLum = clamp( reflectedLight.directDiffuse.r + reflectedLight.indirectDiffuse.r, 0.0, 1.0 );
  // Slice the smooth 3x3 Tent PCF shadow contour at 0.52 with fwidth() anti-aliasing:
  // yields vector-crisp curved anime cast shadows while rejecting grazing shadow ripples!
  float rrFwCast = max( fwidth( rrCastShadow ) * 0.85, 0.045 );
  float rrCastLit = smoothstep( 0.52 - rrFwCast, 0.52 + rrFwCast, rrCastShadow );
  rrSpecPeak = reflectedLight.directDiffuse.g * rrCastLit;
  rrRimFacing = 1.0 - pow( clamp( dot( geometryNormal, geometryViewDir ), 0.0, 1.0 ), 0.5 );
  vec3 rrFinalColor = vec3( 1.0 );
  ${evalColorGlsl}
  // Smoothly dim world surfaces into deep midnight indigo as uWorldLight drops (< 1.0)
  // so every glowing window, lamp, headlight, and lantern pops realistically!
  vec3 rrNightTint = mix( vec3( 0.70, 0.78, 1.0 ), vec3( 1.0 ), clamp( uWorldLight, 0.0, 1.0 ) );
  vec3 rrWorldLit = rrFinalColor * uWorldLight * rrNightTint;
  // Local colored point-light bounce stays full-strength even in deep midnight darkness!
  rrFinalColor = min( rrWorldLit + reflectedLight.directSpecular * 0.42 * uLocalBounce, vec3( 0.94 ) );
  reflectedLight.directDiffuse = rrFinalColor;
  reflectedLight.indirectDiffuse = vec3( 0.0 );
  reflectedLight.directSpecular = vec3( 0.0 );
}`,
    )
}

function createNgToonMaterial(name, entry) {
  const mat = new THREE.MeshToonMaterial({
    color: linearColor(entry.baseColor),
    side: THREE.FrontSide,
  })

  // Crisp anime cel shading with subtle organic fur contour on reindeer legs/ears
  // and glossy dual-lobe automotive clearcoat / diagonal anime windshield reflections on vehicles!
  const isReindeerFur = name === 'Mat_Reindeer_Fur' || name === 'Mat_Reindeer_Cream'
  const isVehicleGlass = name === 'Mat_Veh_Glass'
  const isVehiclePaint =
    (name.startsWith('Mat_Veh_') &&
      !isVehicleGlass &&
      name !== 'Mat_Veh_Rubber' &&
      name !== 'Mat_Veh_Snow' &&
      name !== 'Mat_Veh_CartWood') ||
    name === 'Mat_Train_BodyCream' ||
    name === 'Mat_Train_GoldStripe' ||
    name === 'Mat_Train_RoofSilver' ||
    name === 'Mat_Train_MaskCharcoal'

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uBaseColor = { value: linearColor(entry.baseColor) }
    shader.uniforms.uShadowColor = { value: linearColor(entry.shadowColor) }
    shader.uniforms.uHighlightColor = { value: linearColor(entry.highlightColor) }
    shader.uniforms.uRimColor = { value: linearColor(entry.rimColor) }
    shader.uniforms.uRimStrength = { value: entry.rimStrength }
    shader.uniforms.uSpecStrength = { value: entry.specularStrength }
    shader.uniforms.uSpecRoughness = { value: entry.specularRoughness }
    shader.uniforms.uShadowThreshold = { value: entry.shadowThreshold }

    let evalGlsl = /* glsl */ `
float rrFwForm = max( fwidth( rrDiffuseLum ) * 0.85, 0.012 );
float rrFormLit = smoothstep( uShadowThreshold - rrFwForm, uShadowThreshold + rrFwForm, rrDiffuseLum );
float lit = min( rrFormLit, rrCastLit );
vec3 col = mix( uShadowColor, uBaseColor, lit );
float specMask = smoothstep( 0.56, 0.62, rrSpecPeak ) * uSpecStrength;
col = mix( col, uHighlightColor, specMask );
float rimMask = smoothstep( 0.66, 0.72, rrRimFacing ) * lit * uRimStrength;
col = mix( col, uRimColor, rimMask );
rrFinalColor = col;`

    if (isReindeerFur) {
      evalGlsl = /* glsl */ `
float rrFwForm = max( fwidth( rrDiffuseLum ) * 0.9, 0.024 );
float rrFormLit = smoothstep( uShadowThreshold + 0.05 - rrFwForm, uShadowThreshold + 0.05 + rrFwForm, rrDiffuseLum );
float lit = min( rrFormLit, rrCastLit );
vec3 col = mix( uShadowColor, uBaseColor, lit );
float specMask = smoothstep( 0.56, 0.62, rrSpecPeak ) * uSpecStrength;
col = mix( col, uHighlightColor, specMask );
float rimMask = smoothstep( 0.64, 0.74, rrRimFacing ) * lit * uRimStrength;
col = mix( col, uRimColor, rimMask );
rrFinalColor = col;`
    } else if (isVehicleGlass) {
      evalGlsl = /* glsl */ `
float rrFwForm = max( fwidth( rrDiffuseLum ) * 0.85, 0.015 );
float rrFormLit = smoothstep( uShadowThreshold - rrFwForm, uShadowThreshold + rrFwForm, rrDiffuseLum );
float lit = min( rrFormLit, rrCastLit );
// Deep midnight anime glass with crisp diagonal sky-reflection sheen bands!
vec3 col = mix( uShadowColor, uBaseColor, lit );
float diagCoord = vRestBlenderPos.x * 0.95 + vRestBlenderPos.z * 1.45 - vRestBlenderPos.y * 0.35 + dot( geometryViewDir, vec3( 0.25, 0.18, 0.12 ) );
float bandWide = smoothstep( 0.56, 0.61, fract( diagCoord * 0.72 ) ) * ( 1.0 - smoothstep( 0.74, 0.79, fract( diagCoord * 0.72 ) ) );
float bandThin = smoothstep( 0.83, 0.86, fract( diagCoord * 0.72 ) ) * ( 1.0 - smoothstep( 0.89, 0.92, fract( diagCoord * 0.72 ) ) );
col = mix( col, uHighlightColor, bandWide * 0.24 + bandThin * 0.44 );
float specMask = smoothstep( 0.42, 0.48, rrSpecPeak ) * uSpecStrength;
col = mix( col, uHighlightColor, specMask );
float rimMask = smoothstep( 0.56, 0.68, rrRimFacing ) * uRimStrength;
col = mix( col, uRimColor, rimMask * 0.75 );
rrFinalColor = col;`
    } else if (isVehiclePaint) {
      evalGlsl = /* glsl */ `
float rrFwForm = max( fwidth( rrDiffuseLum ) * 0.85, 0.012 );
float rrFormLit = smoothstep( uShadowThreshold - rrFwForm, uShadowThreshold + rrFwForm, rrDiffuseLum );
float lit = min( rrFormLit, rrCastLit );
vec3 col = mix( uShadowColor, uBaseColor, lit );
// Dual-lobe glossy anime automotive clearcoat: soft roof/hood sheen + sharp pinpoint highlight!
float coatSheen = smoothstep( 0.28, 0.36, rrSpecPeak ) * uSpecStrength * 0.34;
float coatGlint = smoothstep( 0.58, 0.64, rrSpecPeak ) * uSpecStrength;
col = mix( col, uHighlightColor, clamp( coatSheen + coatGlint, 0.0, 0.92 ) );
float rimMask = smoothstep( 0.58, 0.68, rrRimFacing ) * ( 0.35 + 0.65 * lit ) * uRimStrength;
col = mix( col, uRimColor, rimMask );
rrFinalColor = col;`
    }

    patchToonLightPipeline(shader, {
      needsRestPos: isVehicleGlass,
      diffuseWrap: isReindeerFur ? 0.16 : isVehiclePaint ? 0.06 : 0.0,
      ambientWeight: isReindeerFur ? 0.15 : 0.12,
      extraUniformDecls: /* glsl */ `
uniform vec3 uBaseColor;
uniform vec3 uShadowColor;
uniform vec3 uHighlightColor;
uniform vec3 uRimColor;
uniform float uRimStrength;
uniform float uSpecStrength;
uniform float uSpecRoughness;
uniform float uShadowThreshold;`,
      specRoughnessExpr: 'uSpecRoughness',
      evalColorGlsl: evalGlsl,
    })
  }
  mat.customProgramCacheKey = () => {
    if (isReindeerFur) return 'rr_reindeer_fur_toon_v2'
    if (isVehicleGlass) return 'rr_veh_glass_toon_v1'
    if (isVehiclePaint) return 'rr_veh_paint_toon_v1'
    return 'rr_ng_toon_v2'
  }
  return mat
}

function createColorRampMaterial(name, entry) {
  const mat = new THREE.MeshToonMaterial({
    color: linearColor(entry.fallbackColor),
    side: THREE.FrontSide,
  })
  const rampTex = createRampTexture(entry.stops, `${name}_ramp`)
  const spec = entry.specular

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRampTex = { value: rampTex }
    shader.uniforms.uSpecMin = { value: spec ? spec.min : 0.6 }
    shader.uniforms.uSpecMax = { value: spec ? spec.max : 0.66 }
    shader.uniforms.uSpecStrength = { value: spec ? spec.strength : 0.0 }
    shader.uniforms.uSpecRoughness = { value: spec ? spec.roughness : 0.24 }
    shader.uniforms.uSpecColor = { value: spec ? linearColor(spec.color) : new THREE.Color(1, 1, 1) }

    patchToonLightPipeline(shader, {
      needsRestPos: false,
      extraUniformDecls: /* glsl */ `
uniform sampler2D uRampTex;
uniform float uSpecMin;
uniform float uSpecMax;
uniform float uSpecStrength;
uniform float uSpecRoughness;
uniform vec3 uSpecColor;`,
      specRoughnessExpr: 'uSpecRoughness',
      evalColorGlsl: /* glsl */ `
// Crisp anime cast shadow shifts the ramp lookup cleanly into the dark shadow band
float rrRampLum = min( rrDiffuseLum, mix( 0.08, 1.0, rrCastLit ) );
vec3 col = texture2D( uRampTex, vec2( rrRampLum, 0.5 ) ).rgb;
if ( uSpecStrength > 0.001 ) {
  float specMask = smoothstep( uSpecMin, uSpecMax, rrSpecPeak ) * uSpecStrength;
  col = mix( col, uSpecColor, specMask );
}
rrFinalColor = col;`,
    })
  }
  mat.customProgramCacheKey = () => 'rr_color_ramp_v2'
  return mat
}

function createReindeerCoatMaterial(entry) {
  const mat = new THREE.MeshToonMaterial({
    color: linearColor(entry.coat.baseColor),
    side: THREE.FrontSide,
  })

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uCoatBase = { value: linearColor(entry.coat.baseColor) }
    shader.uniforms.uCoatShadow = { value: linearColor(entry.coat.shadowColor) }
    shader.uniforms.uCoatHighlight = { value: linearColor(entry.coat.highlightColor) }
    shader.uniforms.uCoatRim = { value: linearColor(entry.coat.rimColor) }
    shader.uniforms.uCreamBase = { value: linearColor(entry.cream.baseColor) }
    shader.uniforms.uCreamShadow = { value: linearColor(entry.cream.shadowColor) }
    shader.uniforms.uCreamHighlight = { value: linearColor(entry.cream.highlightColor) }
    shader.uniforms.uCreamRim = { value: linearColor(entry.cream.rimColor) }
    shader.uniforms.uRimStrength = { value: entry.rimStrength }
    shader.uniforms.uSpecStrength = { value: entry.specularStrength }
    shader.uniforms.uSpecRoughness = { value: entry.specularRoughness }
    shader.uniforms.uShadowThreshold = { value: entry.shadowThreshold }

    patchToonLightPipeline(shader, {
      needsRestPos: true,
      diffuseWrap: 0.16,
      ambientWeight: 0.15,
      extraUniformDecls: /* glsl */ `
uniform vec3 uCoatBase;
uniform vec3 uCoatShadow;
uniform vec3 uCoatHighlight;
uniform vec3 uCoatRim;
uniform vec3 uCreamBase;
uniform vec3 uCreamShadow;
uniform vec3 uCreamHighlight;
uniform vec3 uCreamRim;
uniform float uRimStrength;
uniform float uSpecStrength;
uniform float uSpecRoughness;
uniform float uShadowThreshold;

float rrSmoothMin( float a, float b, float k ) {
  float h = max( k - abs( a - b ), 0.0 ) / max( k, 1e-5 );
  return min( a, b ) - h * h * k * 0.25;
}
vec3 rrRotateX( vec3 v, float angle ) {
  float c = cos( angle );
  float s = sin( angle );
  return vec3( v.x, c * v.y - s * v.z, s * v.y + c * v.z );
}`,
      specRoughnessExpr: 'uSpecRoughness',
      evalColorGlsl: /* glsl */ `
// Exact Blender Mat_Reindeer_Coat procedural cream neck/chest/belly/muzzle/tail mask
vec3 p = vRestBlenderPos;
vec3 p0 = rrRotateX( p - vec3( 0.0, -0.655, 1.075 ), -0.4887 ) / vec3( 0.086, 0.072, 0.195 );
vec3 p1 = ( p - vec3( 0.0, -0.565, 0.79 ) ) / vec3( 0.118, 0.115, 0.185 );
vec3 p2 = ( p - vec3( 0.0, -0.09, 0.545 ) ) / vec3( 0.15, 0.395, 0.168 );
vec3 p3 = ( p - vec3( 0.0, -1.035, 1.225 ) ) / vec3( 0.068, 0.09, 0.056 );
vec3 p4 = ( p - vec3( 0.0, 0.585, 0.945 ) ) / vec3( 0.075, 0.138, 0.138 );
float d = rrSmoothMin( length( p0 ), length( p1 ), 0.14 );
d = rrSmoothMin( d, length( p2 ), 0.14 );
d = rrSmoothMin( d, length( p3 ), 0.02 );
d = rrSmoothMin( d, length( p4 ), 0.02 );
float creamMask = clamp( 1.0 - ( d - 0.98 ) / ( 1.015 - 0.98 ), 0.0, 1.0 );

vec3 baseC = mix( uCoatBase, uCreamBase, creamMask );
vec3 shadowC = mix( uCoatShadow, uCreamShadow, creamMask );
vec3 highC = mix( uCoatHighlight, uCreamHighlight, creamMask );
vec3 rimC = mix( uCoatRim, uCreamRim, creamMask );

// Crisp anime toon cel shading matching Mat_Reindeer_Fur on legs & ears seamlessly
float rrFwForm = max( fwidth( rrDiffuseLum ) * 0.9, 0.024 );
float rrFormLit = smoothstep( uShadowThreshold + 0.05 - rrFwForm, uShadowThreshold + 0.05 + rrFwForm, rrDiffuseLum );
float lit = min( rrFormLit, rrCastLit );
vec3 col = mix( shadowC, baseC, lit );
float specMask = smoothstep( 0.56, 0.62, rrSpecPeak ) * uSpecStrength;
col = mix( col, highC, specMask );
float rimMask = smoothstep( 0.64, 0.74, rrRimFacing ) * lit * uRimStrength;
col = mix( col, rimC, rimMask );
rrFinalColor = col;`,
    })
  }
  mat.customProgramCacheKey = () => 'rr_reindeer_coat_toon_v2'
  return mat
}

function createGrinchHeadMaterial(entry) {
  const mat = new THREE.MeshToonMaterial({
    color: linearColor(entry.fallbackColor),
    side: THREE.FrontSide,
  })
  const furRampTex = createRampTexture(entry.furStops, 'Mat_Grinch_Head_fur')
  const faceRampTex = createRampTexture(entry.faceStops, 'Mat_Grinch_Head_face')

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uFurRampTex = { value: furRampTex }
    shader.uniforms.uFaceRampTex = { value: faceRampTex }
    shader.uniforms.uLipTint = { value: linearColor(entry.lipTint) }

    patchToonLightPipeline(shader, {
      needsRestPos: true,
      extraUniformDecls: /* glsl */ `
uniform sampler2D uFurRampTex;
uniform sampler2D uFaceRampTex;
uniform vec3 uLipTint;`,
      specRoughnessExpr: '0.25',
      evalColorGlsl: /* glsl */ `
vec3 p = vRestBlenderPos;
float rrRampLum = min( rrDiffuseLum, mix( 0.08, 1.0, rrCastLit ) );
vec3 furCol = texture2D( uFurRampTex, vec2( rrRampLum, 0.5 ) ).rgb;
vec3 faceCol = texture2D( uFaceRampTex, vec2( rrRampLum, 0.5 ) ).rgb;

float nx = p.x / 0.098;
float nz = ( p.z - 1.298 ) / 0.062;
float e = nx * nx + nz * nz;
float frontMask = clamp( ( p.y - ( -0.042 ) ) / ( -0.065 - ( -0.042 ) ), 0.0, 1.0 );
float ellipseMask = clamp( ( e - 1.03 ) / ( 0.94 - 1.03 ), 0.0, 1.0 );
vec3 col = mix( furCol, faceCol, ellipseMask * frontMask );

float lipRing = clamp( ( abs( e - 0.985 ) - 0.036 ) / ( 0.014 - 0.036 ), 0.0, 1.0 );
float lipHeight = clamp( ( p.z - 1.298 ) / ( 1.32 - 1.298 ), 0.0, 1.0 );
float lipFactor = lipRing * lipHeight * frontMask * 0.68;
rrFinalColor = mix( col, uLipTint, lipFactor );`,
    })
  }
  mat.customProgramCacheKey = () => 'rr_grinch_head_v2'
  return mat
}

function createGrinchEyeMaterial(name, entry) {
  const mat = new THREE.MeshToonMaterial({
    color: linearColor(entry.fallbackColor),
    side: THREE.FrontSide,
  })
  const irisRampTex = createRampTexture(entry.irisStops, `${name}_iris`)
  const shadeRampTex = createRampTexture(entry.shadeStops, `${name}_shade`)

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uIrisRampTex = { value: irisRampTex }
    shader.uniforms.uShadeRampTex = { value: shadeRampTex }
    shader.uniforms.uBboxMin = { value: new THREE.Vector3(...entry.bboxMin) }
    shader.uniforms.uBboxSize = {
      value: new THREE.Vector3(
        entry.bboxMax[0] - entry.bboxMin[0],
        entry.bboxMax[1] - entry.bboxMin[1],
        entry.bboxMax[2] - entry.bboxMin[2],
      ),
    }
    shader.uniforms.uCenterXZ = { value: new THREE.Vector2(entry.centerX, entry.centerZ) }

    patchToonLightPipeline(shader, {
      needsRestPos: true,
      extraUniformDecls: /* glsl */ `
uniform sampler2D uIrisRampTex;
uniform sampler2D uShadeRampTex;
uniform vec3 uBboxMin;
uniform vec3 uBboxSize;
uniform vec2 uCenterXZ;`,
      specRoughnessExpr: '0.1',
      evalColorGlsl: /* glsl */ `
vec3 gen = ( vRestBlenderPos - uBboxMin ) / max( uBboxSize, vec3( 1e-5 ) );
float dx = gen.x - uCenterXZ.x;
float dz = gen.z - uCenterXZ.y;
float r = sqrt( dx * dx + dz * dz );
vec3 irisCol = texture2D( uIrisRampTex, vec2( clamp( r, 0.0, 1.0 ), 0.5 ) ).rgb;
float rrRampLum = min( rrDiffuseLum, mix( 0.08, 1.0, rrCastLit ) );
vec3 shadeCol = texture2D( uShadeRampTex, vec2( rrRampLum, 0.5 ) ).rgb;
vec3 col = irisCol * shadeCol;

float gx = dx + 0.055;
float gz = dz - 0.05;
float glintDist = sqrt( gx * gx + gz * gz );
float glint = ( glintDist < 0.044 && gen.y < 0.5 ) ? 1.0 : 0.0;
rrFinalColor = mix( col, vec3( 1.0 ), glint );`,
    })
  }
  mat.customProgramCacheKey = () => 'rr_grinch_eye_v2'
  return mat
}

// Per-category HDR bloom radiance multipliers for all emissive light sources across
// all 6 environments, trains, vehicles, traffic lights, lanterns, signs & fairy bulbs.
// Non-emissive toon surfaces stay <= 0.94 (below Bloom luminanceThreshold = 1.0), so
// ONLY genuine light sources radiate crisp selective Kawase mipmap bloom halos!
const EMISSIVE_HDR_GAINS = {
  // Blazing point beacons & headlights (crisp luminous star-like halos)
  Mat_Cross_LampRedOn: 3.1,
  Mat_Train_GlowHeadlight: 2.95,
  Mat_Veh_Headlight: 2.85,
  Mat_Env_GlowStarGold: 2.8,
  Mat_Env_GlowTrafficRed: 2.75,
  Mat_Veh_Taillight: 2.65,
  Mat_Env_GlowStreetLamp: 2.6,
  Mat_Train_GlowLED: 2.55,
  Mat_Env_GlowTrafficGreen: 2.45,
  Mat_Veh_AmberLight: 2.4,
  Mat_Env_GlowFairy: 2.38,
  Mat_Env_GlowFairyPink: 2.35,
  Mat_Env_GlowFairyCyan: 2.35,
  Mat_Veh_TaxiSignGlow: 2.3,

  // Warm paper chochin & stone garden lanterns
  Mat_Canal_ChochinRed: 2.35,
  Mat_Env_GlowRedLantern: 2.25,
  Mat_Veh_LanternRed: 2.25,
  Mat_Env_GlowLantern: 2.15,
  Mat_Env_GlowWarmAmber: 2.15,

  // Neon Japanese vending machines & glowing storefront signage
  Mat_Env_GlowVendCyan: 1.85,
  Mat_Env_GlowVendPink: 1.8,
  Mat_Env_GlowVendMint: 1.8,
  Mat_Env_GlowSignCyan: 1.72,
  Mat_Env_GlowSignWhite: 1.5,

  // Glowing train glass windows, cockpit windshields & cozy vehicle cabins
  Mat_Train_GlowWindow: 1.72,
  Mat_Train_GlowCabGlass: 1.62,
  Mat_Veh_WarmCabinGlow: 1.65,

  // Cozy warm shop, cafe, ramen stall, guard shack & houseboat windows
  Mat_Env_GlowWarmWindow: 1.5,
  Mat_Env_GlowSoftWindow: 1.4,
  Mat_Env_GlowWindowShelf: 1.2,

  // Shimmering wet-road, canal & frosted crossing rail glints
  Mat_Env_RoadGlintPink: 1.48,
  Mat_Env_WaterGlowCyan: 1.44,
  Mat_Env_WaterGlowWarm: 1.44,
  Mat_Cross_RailFrost: 1.38,
}

function getEmissiveHdrGain(name, entry) {
  if (EMISSIVE_HDR_GAINS[name] !== undefined) {
    return EMISSIVE_HDR_GAINS[name]
  }
  const s = entry?.strength ?? 1.5
  return Math.max(1.25, Math.min(2.6, s))
}

export function getToonMaterial(name) {
  if (!name) return null
  if (materialCache.has(name)) {
    return materialCache.get(name)
  }

  const entry = toonPalette[name]
  if (!entry) return null

  let mat = null
  switch (entry.type) {
    case 'outline':
      mat = new THREE.MeshBasicMaterial({
        color: linearColor(entry.color),
        side: THREE.FrontSide,
      })
      break
    case 'flat':
      mat = new THREE.MeshBasicMaterial({
        color: linearColor(entry.color),
        side: THREE.DoubleSide,
      })
      break
    case 'emissive': {
      const baseHdrColor = linearColor(entry.color).multiplyScalar(getEmissiveHdrGain(name, entry))
      const liveHdrColor = baseHdrColor.clone().multiplyScalar(LIVE_LIGHT_CTRL.emissiveScale)
      mat = new THREE.MeshBasicMaterial({
        color: liveHdrColor,
        side: THREE.FrontSide,
        toneMapped: false,
      })
      emissiveRegistry.push({ mat, baseHdrColor })
      break
    }
    case 'ng_toon':
      mat = createNgToonMaterial(name, entry)
      break
    case 'color_ramp':
      mat = createColorRampMaterial(name, entry)
      break
    case 'reindeer_coat':
      mat = createReindeerCoatMaterial(entry)
      break
    case 'grinch_head':
      mat = createGrinchHeadMaterial(entry)
      break
    case 'grinch_eye':
      mat = createGrinchEyeMaterial(name, entry)
      break
    default:
      return null
  }

  mat.name = name
  materialCache.set(name, mat)
  return mat
}

/**
 * Create & cache a custom cel-shaded NG_ToonShader material for procedural hero props
 * (e.g., Santa's light-brown ceramic Yuki Cafe coffee mug) with full night-contrast
 * `uWorldLight`, crisp shadow quantization, glaze specular highlight, and rim light.
 */
export function getCustomToonMaterial(name, entry) {
  if (!name) return null
  if (materialCache.has(name)) {
    return materialCache.get(name)
  }
  const mat = createNgToonMaterial(name, {
    baseColor: entry.baseColor,
    shadowColor: entry.shadowColor,
    highlightColor: entry.highlightColor || entry.baseColor,
    rimColor: entry.rimColor || entry.highlightColor || entry.baseColor,
    rimStrength: entry.rimStrength ?? 0.3,
    specularStrength: entry.specularStrength ?? 0.32,
    specularRoughness: entry.specularRoughness ?? 0.18,
    shadowThreshold: entry.shadowThreshold ?? 0.33,
  })
  mat.name = name
  materialCache.set(name, mat)
  return mat
}

export const GIFT_PALETTE_NAMES = [
  'Mat_Gift_Blue',
  'Mat_Gift_Green',
  'Mat_Gift_Pink',
  'Mat_Gift_Purple',
  'Mat_Gift_Red',
  'Mat_Gift_Teal',
  'Mat_Gift_Yellow',
]

export function getGiftPaletteIndex(matName) {
  const idx = GIFT_PALETTE_NAMES.indexOf(matName)
  return idx >= 0 ? idx : 4 // default Mat_Gift_Red
}

let instancedGiftMatCache = null

/**
 * Single shared NG_ToonShader material for GPU `THREE.InstancedMesh` gifts.
 * Reads per-instance `aGiftPaletteIdx` (0..6) to apply the exact Blender base,
 * shadow, and rim colors in ONE draw call for all 60+ sleigh or falling gifts.
 */
export function getInstancedGiftToonMaterial() {
  if (instancedGiftMatCache) return instancedGiftMatCache

  const fallbackEntry = toonPalette.Mat_Gift_Red || {
    baseColor: [0.62, 0.085, 0.075],
    shadowColor: [0.3, 0.03, 0.032],
    rimColor: [0.82, 0.21, 0.185],
    rimStrength: 0.24,
    shadowThreshold: 0.33,
    specularRoughness: 0.22,
  }

  const baseColors = GIFT_PALETTE_NAMES.map((name) =>
    linearColor((toonPalette[name] || fallbackEntry).baseColor),
  )
  const shadowColors = GIFT_PALETTE_NAMES.map((name) =>
    linearColor((toonPalette[name] || fallbackEntry).shadowColor),
  )
  const rimColors = GIFT_PALETTE_NAMES.map((name) =>
    linearColor((toonPalette[name] || fallbackEntry).rimColor),
  )

  const mat = new THREE.MeshToonMaterial({
    color: new THREE.Color(1, 1, 1),
    side: THREE.FrontSide,
  })

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uGiftBase = { value: baseColors }
    shader.uniforms.uGiftShadow = { value: shadowColors }
    shader.uniforms.uGiftRim = { value: rimColors }
    shader.uniforms.uRimStrength = { value: fallbackEntry.rimStrength ?? 0.24 }
    shader.uniforms.uShadowThreshold = { value: fallbackEntry.shadowThreshold ?? 0.33 }

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute float aGiftPaletteIdx;
varying float vGiftPaletteIdx;`,
      )
      .replace(
        '#include <begin_vertex>',
        `vGiftPaletteIdx = aGiftPaletteIdx;
#include <begin_vertex>`,
      )

    patchToonLightPipeline(shader, {
      needsRestPos: false,
      extraUniformDecls: /* glsl */ `
varying float vGiftPaletteIdx;
uniform vec3 uGiftBase[7];
uniform vec3 uGiftShadow[7];
uniform vec3 uGiftRim[7];
uniform float uRimStrength;
uniform float uShadowThreshold;`,
      specRoughnessExpr: '0.22',
      evalColorGlsl: /* glsl */ `
int gIdx = int( floor( vGiftPaletteIdx + 0.5 ) );
vec3 gBase = uGiftBase[4];
vec3 gShadow = uGiftShadow[4];
vec3 gRim = uGiftRim[4];
if ( gIdx == 0 ) { gBase = uGiftBase[0]; gShadow = uGiftShadow[0]; gRim = uGiftRim[0]; }
else if ( gIdx == 1 ) { gBase = uGiftBase[1]; gShadow = uGiftShadow[1]; gRim = uGiftRim[1]; }
else if ( gIdx == 2 ) { gBase = uGiftBase[2]; gShadow = uGiftShadow[2]; gRim = uGiftRim[2]; }
else if ( gIdx == 3 ) { gBase = uGiftBase[3]; gShadow = uGiftShadow[3]; gRim = uGiftRim[3]; }
else if ( gIdx == 5 ) { gBase = uGiftBase[5]; gShadow = uGiftShadow[5]; gRim = uGiftRim[5]; }
else if ( gIdx == 6 ) { gBase = uGiftBase[6]; gShadow = uGiftShadow[6]; gRim = uGiftRim[6]; }

float rrFwForm = max( fwidth( rrDiffuseLum ) * 0.85, 0.012 );
float rrFormLit = smoothstep( uShadowThreshold - rrFwForm, uShadowThreshold + rrFwForm, rrDiffuseLum );
float lit = min( rrFormLit, rrCastLit );
vec3 col = mix( gShadow, gBase, lit );
float rimMask = smoothstep( 0.66, 0.72, rrRimFacing ) * lit * uRimStrength;
col = mix( col, gRim, rimMask );
rrFinalColor = col;`,
    })
  }

  mat.customProgramCacheKey = () => 'rr_instanced_gift_toon_v2'
  mat.name = 'Mat_Instanced_Gift_Toon'
  instancedGiftMatCache = mat
  return mat
}

let vehicleHeadlightBeamMatCache = null
let vehicleTaillightGlowMatCache = null

/**
 * Shared zero-cost additive volumetric shaders for oncoming vehicle headlight cones
 * and wet-asphalt ruby taillight reflection pools (matching the reference concept art!).
 */
export function getVehicleLightBeamMaterials() {
  if (!vehicleHeadlightBeamMatCache) {
    vehicleHeadlightBeamMatCache = new THREE.ShaderMaterial({
      uniforms: {
        uColorCore: { value: new THREE.Color('#fff1b3') },
        uColorOuter: { value: new THREE.Color('#f7a93b') },
        uIntensity: { value: LIVE_LIGHT_CTRL.carBeams },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying float vCamDist;
        void main() {
          vUv = uv;
          vec4 mvPosition = modelViewMatrix * vec4( position, 1.0 );
          vCamDist = length( mvPosition.xyz );
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColorCore;
        uniform vec3 uColorOuter;
        uniform float uIntensity;
        varying vec2 vUv;
        varying float vCamDist;
        void main() {
          // vUv.y = 0 at lamp lens -> 1 at far forward tip; vUv.x = 0..1 across beam cone width
          float axial = pow( clamp( 1.0 - vUv.y, 0.0, 1.0 ), 1.65 ) * smoothstep( 0.0, 0.08, vUv.y );
          float edge = abs( vUv.x - 0.5 ) * 2.0;
          float lateral = pow( clamp( 1.0 - edge, 0.0, 1.0 ), 1.45 );
          float fogFade = 1.0 - smoothstep( 24.0, 64.0, vCamDist );
          float alpha = axial * lateral * 0.50 * fogFade * clamp( uIntensity, 0.0, 2.5 );
          vec3 col = mix( uColorOuter, uColorCore * ( 1.0 + 0.45 * clamp( uIntensity, 0.0, 2.0 ) ), clamp( ( 1.0 - vUv.y ) * lateral * 1.35, 0.0, 1.0 ) );
          gl_FragColor = vec4( col, alpha );
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    })
    vehicleHeadlightBeamMatCache.name = 'Mat_Veh_HeadlightBeam'
  }

  if (!vehicleTaillightGlowMatCache) {
    vehicleTaillightGlowMatCache = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color('#ff2924') },
        uIntensity: { value: LIVE_LIGHT_CTRL.carBeams },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying float vCamDist;
        void main() {
          vUv = uv;
          vec4 mvPosition = modelViewMatrix * vec4( position, 1.0 );
          vCamDist = length( mvPosition.xyz );
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uIntensity;
        varying vec2 vUv;
        varying float vCamDist;
        void main() {
          vec2 d = ( vUv - 0.5 ) * 2.0;
          float r = length( d );
          float fogFade = 1.0 - smoothstep( 24.0, 64.0, vCamDist );
          float alpha = pow( clamp( 1.0 - r, 0.0, 1.0 ), 2.1 ) * 0.46 * fogFade * clamp( uIntensity, 0.0, 2.5 );
          gl_FragColor = vec4( uColor * ( 0.9 + 0.45 * clamp( uIntensity, 0.0, 2.0 ) ), alpha );
        }
      `,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    })
    vehicleTaillightGlowMatCache.name = 'Mat_Veh_TaillightGlow'
  }

  return {
    headlightBeamMat: vehicleHeadlightBeamMatCache,
    taillightGlowMat: vehicleTaillightGlowMatCache,
  }
}

/**
 * Push live HUD lighting & world-darkness slider values directly into all cached toon,
 * emissive, and vehicle-beam materials with ZERO shader recompiles or allocations!
 */
export function syncGlobalToonLighting({
  worldLight = 1.0,
  localBounce = 1.0,
  emissiveScale = 1.0,
  carBeams = 1.0,
} = {}) {
  LIVE_LIGHT_CTRL.worldLight = worldLight
  LIVE_LIGHT_CTRL.localBounce = localBounce
  LIVE_LIGHT_CTRL.emissiveScale = emissiveScale
  LIVE_LIGHT_CTRL.carBeams = carBeams

  GLOBAL_LIGHT_UNIFORMS.uWorldLight.value = worldLight
  GLOBAL_LIGHT_UNIFORMS.uLocalBounce.value = localBounce

  for (let i = 0; i < emissiveRegistry.length; i += 1) {
    const entry = emissiveRegistry[i]
    entry.mat.color.copy(entry.baseHdrColor).multiplyScalar(emissiveScale)
  }

  if (vehicleHeadlightBeamMatCache) {
    vehicleHeadlightBeamMatCache.uniforms.uIntensity.value = carBeams
  }
  if (vehicleTaillightGlowMatCache) {
    vehicleTaillightGlowMatCache.uniforms.uIntensity.value = carBeams
  }
}

// 6 curated winter-night Japanese street outfits (each uses our exact NG_ToonShader
// with cool moonlight shadows & rims matching the winter environment seamlessly!)
const CHARACTER_OUTFIT_PALETTES = [
  {
    name: 'navy_crimson',
    jacket: { baseColor: [0.13, 0.28, 0.54], shadowColor: [0.04, 0.10, 0.25], highlightColor: [0.42, 0.62, 0.88], rimColor: [0.54, 0.76, 0.98] },
    scarf: { baseColor: [0.84, 0.16, 0.16], shadowColor: [0.36, 0.045, 0.068], highlightColor: [1.0, 0.52, 0.44], rimColor: [1.0, 0.58, 0.50] },
    pants: { baseColor: [0.11, 0.14, 0.22], shadowColor: [0.038, 0.052, 0.095], highlightColor: [0.28, 0.34, 0.46], rimColor: [0.38, 0.46, 0.62] },
    helmet: { baseColor: [0.92, 0.74, 0.14], shadowColor: [0.42, 0.28, 0.04], highlightColor: [1.0, 0.96, 0.60], rimColor: [1.0, 0.92, 0.55] },
  },
  {
    name: 'forest_ochre',
    jacket: { baseColor: [0.11, 0.40, 0.28], shadowColor: [0.032, 0.15, 0.14], highlightColor: [0.38, 0.74, 0.56], rimColor: [0.48, 0.82, 0.68] },
    scarf: { baseColor: [0.92, 0.58, 0.12], shadowColor: [0.42, 0.22, 0.04], highlightColor: [1.0, 0.86, 0.44], rimColor: [1.0, 0.84, 0.46] },
    pants: { baseColor: [0.16, 0.14, 0.14], shadowColor: [0.055, 0.048, 0.068], highlightColor: [0.34, 0.30, 0.30], rimColor: [0.44, 0.42, 0.46] },
    helmet: { baseColor: [0.84, 0.88, 0.94], shadowColor: [0.32, 0.38, 0.54], highlightColor: [1.0, 1.0, 1.0], rimColor: [0.86, 0.94, 1.0] },
  },
  {
    name: 'mustard_cream',
    jacket: { baseColor: [0.84, 0.56, 0.12], shadowColor: [0.38, 0.21, 0.042], highlightColor: [1.0, 0.84, 0.42], rimColor: [1.0, 0.86, 0.48] },
    scarf: { baseColor: [0.86, 0.84, 0.76], shadowColor: [0.36, 0.36, 0.40], highlightColor: [1.0, 0.99, 0.95], rimColor: [0.92, 0.94, 0.98] },
    pants: { baseColor: [0.13, 0.20, 0.34], shadowColor: [0.042, 0.075, 0.16], highlightColor: [0.32, 0.42, 0.60], rimColor: [0.42, 0.56, 0.76] },
    helmet: { baseColor: [0.14, 0.50, 0.46], shadowColor: [0.042, 0.20, 0.22], highlightColor: [0.48, 0.88, 0.80], rimColor: [0.56, 0.92, 0.86] },
  },
  {
    name: 'plum_mint',
    jacket: { baseColor: [0.44, 0.16, 0.38], shadowColor: [0.18, 0.05, 0.19], highlightColor: [0.76, 0.44, 0.70], rimColor: [0.84, 0.56, 0.80] },
    scarf: { baseColor: [0.22, 0.68, 0.58], shadowColor: [0.068, 0.28, 0.28], highlightColor: [0.58, 0.94, 0.86], rimColor: [0.64, 0.96, 0.90] },
    pants: { baseColor: [0.14, 0.14, 0.20], shadowColor: [0.048, 0.048, 0.09], highlightColor: [0.32, 0.32, 0.42], rimColor: [0.42, 0.44, 0.58] },
    helmet: { baseColor: [0.82, 0.18, 0.20], shadowColor: [0.34, 0.045, 0.075], highlightColor: [1.0, 0.56, 0.52], rimColor: [1.0, 0.62, 0.58] },
  },
  {
    name: 'crimson_gold',
    jacket: { baseColor: [0.72, 0.15, 0.17], shadowColor: [0.30, 0.042, 0.072], highlightColor: [0.98, 0.48, 0.44], rimColor: [1.0, 0.56, 0.54] },
    scarf: { baseColor: [0.92, 0.74, 0.18], shadowColor: [0.44, 0.30, 0.045], highlightColor: [1.0, 0.94, 0.56], rimColor: [1.0, 0.92, 0.54] },
    pants: { baseColor: [0.10, 0.15, 0.22], shadowColor: [0.032, 0.055, 0.10], highlightColor: [0.26, 0.34, 0.46], rimColor: [0.38, 0.48, 0.62] },
    helmet: { baseColor: [0.20, 0.44, 0.72], shadowColor: [0.065, 0.16, 0.34], highlightColor: [0.58, 0.80, 1.0], rimColor: [0.68, 0.88, 1.0] },
  },
  {
    name: 'slate_coral',
    jacket: { baseColor: [0.24, 0.36, 0.48], shadowColor: [0.085, 0.14, 0.24], highlightColor: [0.54, 0.70, 0.84], rimColor: [0.64, 0.80, 0.94] },
    scarf: { baseColor: [0.92, 0.38, 0.26], shadowColor: [0.44, 0.12, 0.10], highlightColor: [1.0, 0.72, 0.58], rimColor: [1.0, 0.74, 0.62] },
    pants: { baseColor: [0.20, 0.15, 0.12], shadowColor: [0.075, 0.052, 0.052], highlightColor: [0.40, 0.32, 0.26], rimColor: [0.50, 0.42, 0.38] },
    helmet: { baseColor: [0.94, 0.46, 0.18], shadowColor: [0.44, 0.16, 0.05], highlightColor: [1.0, 0.78, 0.46], rimColor: [1.0, 0.80, 0.52] },
  },
]

let characterOutfitsCache = null

/**
 * Returns 6 cached winter street-character toon material outfits (Jacket, Scarf, Pants, Helmet)
 * so every spawned bike rider & street-cart puller gets a vivid random dress code with zero
 * runtime shader recompilation!
 */
export function getCharacterOutfitMaterials() {
  if (characterOutfitsCache) return characterOutfitsCache

  const buildMat = (key, spec, rimStrength, specStrength, specRoughness) => {
    const m = createNgToonMaterial(key, {
      baseColor: spec.baseColor,
      shadowColor: spec.shadowColor,
      highlightColor: spec.highlightColor,
      rimColor: spec.rimColor,
      rimStrength,
      specularStrength: specStrength,
      specularRoughness: specRoughness,
      shadowThreshold: 0.34,
    })
    m.name = key
    return m
  }

  characterOutfitsCache = CHARACTER_OUTFIT_PALETTES.map((p) => ({
    Mat_Char_Jacket: buildMat(`Mat_Char_Jacket_${p.name}`, p.jacket, 0.3, 0.16, 0.26),
    Mat_Char_Scarf: buildMat(`Mat_Char_Scarf_${p.name}`, p.scarf, 0.26, 0.1, 0.32),
    Mat_Char_Pants: buildMat(`Mat_Char_Pants_${p.name}`, p.pants, 0.22, 0.08, 0.34),
    Mat_Char_Helmet: buildMat(`Mat_Veh_Helmet_${p.name}`, p.helmet, 0.4, 0.62, 0.09),
  }))

  return characterOutfitsCache
}

function isNonShadowMaterial(mat) {
  if (!mat) return false
  const name = mat.name || ''
  if (name.startsWith('Mat_ToonOutline') || name === 'Mat_Toon_Outline') return true
  const entry = toonPalette[name]
  return entry?.type === 'outline' || entry?.type === 'flat' || entry?.type === 'emissive'
}

/**
 * Traverse a loaded glTF scene and replace placeholder Principled materials
 * with our cached Three.js Toon Materials matching Blender's NG_ToonShader.
 *
 * Enables real-time deterministic anime cast shadows (`receiveShadow = true`)
 * across all solid cel-shaded characters & props while excluding outlines,
 * flat ink seams (`Sleigh_Wood_PlankLines`, mouth lines), emissives, thin face
 * decals, and sub-centimeter floating ropes/straps from casting shadow-map noise.
 */
export function applyToonMaterials(root, { receiveShadow = true } = {}) {
  root.traverse((obj) => {
    if (!obj.isMesh) return

    const mapSingle = (m) => {
      if (!m) return m
      const custom = getToonMaterial(m.name)
      return custom || m
    }

    if (Array.isArray(obj.material)) {
      obj.material = obj.material.map(mapSingle)
    } else {
      obj.material = mapSingle(obj.material)
    }

    const isNonShadowMat = Array.isArray(obj.material)
      ? obj.material.every(isNonShadowMaterial)
      : isNonShadowMaterial(obj.material)

    const isFaceDecalOrCavity =
      obj.name.startsWith('Grinch_Eyelids') ||
      obj.name.startsWith('Grinch_FaceLines') ||
      obj.name.startsWith('Grinch_OpenMouth') ||
      obj.name.startsWith('Grinch_Eye_')

    // Sub-centimeter ropes & flush leather straps still RECEIVE crisp anime shadows
    // from the reindeer's head/neck, but don't cast 1cm aliasing scratches onto the coat
    const isThinHarnessDetail =
      obj.name.startsWith('Harness_Traces_And_Reins') ||
      obj.name.startsWith('Harness_Reindeer_')

    const canReceive = !isNonShadowMat && !isFaceDecalOrCavity
    obj.castShadow = canReceive && !isThinHarnessDetail
    obj.receiveShadow = receiveShadow && canReceive
    // Prevent skinned characters from vanishing when bones move outside rest bbox
    if (obj.isSkinnedMesh) {
      obj.frustumCulled = false
    }
  })
}
