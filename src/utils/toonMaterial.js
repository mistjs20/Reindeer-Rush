import * as THREE from 'three'
import toonPalette from '../config/toonPalette.json'

const RAMP_WIDTH = 512

const materialCache = new Map()
const rampTextureCache = new Map()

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

function patchToonLightPipeline(shader, { needsRestPos, extraUniformDecls, specRoughnessExpr, evalColorGlsl }) {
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

  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>
${needsRestPos ? 'varying vec3 vRestBlenderPos;' : ''}
${extraUniformDecls}`,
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
  float ndl = max( dot( geometryNormal, directLight.direction ), 0.0 );
  float lightStrength = max( directLight.color.r, max( directLight.color.g, directLight.color.b ) );
  // Accumulate cel diffuse irradiance (directLight.color already includes shadow map attenuation)
  reflectedLight.directDiffuse.r += ndl * lightStrength;

  vec3 halfDir = normalize( directLight.direction + geometryViewDir );
  float ndh = max( dot( geometryNormal, halfDir ), 0.0 );
  float shininess = mix( 110.0, 10.0, clamp( material.specRoughness, 0.05, 0.55 ) );
  float specVal = pow( ndh, shininess ) * min( lightStrength, 1.0 );
  reflectedLight.directDiffuse.g = max( reflectedLight.directDiffuse.g, specVal );
}
void RE_IndirectDiffuse_Toon( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in ToonMaterial material, inout ReflectedLight reflectedLight ) {
  float ambLum = dot( irradiance, vec3( 0.2126, 0.7152, 0.0722 ) );
  reflectedLight.indirectDiffuse.r += ambLum * 0.12;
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
material.specRoughness = ${specRoughnessExpr};`,
    )
    .replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
{
  ${SHARED_TOON_LIGHT_ACCUMULATOR}
  rrDiffuseLum = clamp( reflectedLight.directDiffuse.r + reflectedLight.indirectDiffuse.r, 0.0, 1.0 );
  rrSpecPeak = reflectedLight.directDiffuse.g;
  rrRimFacing = 1.0 - pow( clamp( dot( geometryNormal, geometryViewDir ), 0.0, 1.0 ), 0.5 );
  vec3 rrFinalColor = vec3( 1.0 );
  ${evalColorGlsl}
  reflectedLight.directDiffuse = rrFinalColor;
  reflectedLight.indirectDiffuse = vec3( 0.0 );
}`,
    )
}

function createNgToonMaterial(entry) {
  const mat = new THREE.MeshToonMaterial({
    color: linearColor(entry.baseColor),
    side: THREE.FrontSide,
  })

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uBaseColor = { value: linearColor(entry.baseColor) }
    shader.uniforms.uShadowColor = { value: linearColor(entry.shadowColor) }
    shader.uniforms.uHighlightColor = { value: linearColor(entry.highlightColor) }
    shader.uniforms.uRimColor = { value: linearColor(entry.rimColor) }
    shader.uniforms.uRimStrength = { value: entry.rimStrength }
    shader.uniforms.uSpecStrength = { value: entry.specularStrength }
    shader.uniforms.uSpecRoughness = { value: entry.specularRoughness }
    shader.uniforms.uShadowThreshold = { value: entry.shadowThreshold }

    patchToonLightPipeline(shader, {
      needsRestPos: false,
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
      evalColorGlsl: /* glsl */ `
float lit = smoothstep( uShadowThreshold - 0.012, uShadowThreshold + 0.012, rrDiffuseLum );
vec3 col = mix( uShadowColor, uBaseColor, lit );
float specMask = smoothstep( 0.56, 0.62, rrSpecPeak ) * uSpecStrength;
col = mix( col, uHighlightColor, specMask );
float rimMask = smoothstep( 0.66, 0.72, rrRimFacing ) * lit * uRimStrength;
col = mix( col, uRimColor, rimMask );
rrFinalColor = col;`,
    })
  }
  mat.customProgramCacheKey = () => 'rr_ng_toon_v1'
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
vec3 col = texture2D( uRampTex, vec2( rrDiffuseLum, 0.5 ) ).rgb;
if ( uSpecStrength > 0.001 ) {
  float specMask = smoothstep( uSpecMin, uSpecMax, rrSpecPeak ) * uSpecStrength;
  col = mix( col, uSpecColor, specMask );
}
rrFinalColor = col;`,
    })
  }
  mat.customProgramCacheKey = () => 'rr_color_ramp_v1'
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

float lit = smoothstep( uShadowThreshold - 0.012, uShadowThreshold + 0.012, rrDiffuseLum );
vec3 col = mix( shadowC, baseC, lit );
float specMask = smoothstep( 0.56, 0.62, rrSpecPeak ) * uSpecStrength;
col = mix( col, highC, specMask );
float rimMask = smoothstep( 0.66, 0.72, rrRimFacing ) * lit * uRimStrength;
col = mix( col, rimC, rimMask );
rrFinalColor = col;`,
    })
  }
  mat.customProgramCacheKey = () => 'rr_reindeer_coat_v1'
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
vec3 furCol = texture2D( uFurRampTex, vec2( rrDiffuseLum, 0.5 ) ).rgb;
vec3 faceCol = texture2D( uFaceRampTex, vec2( rrDiffuseLum, 0.5 ) ).rgb;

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
  mat.customProgramCacheKey = () => 'rr_grinch_head_v1'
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
vec3 shadeCol = texture2D( uShadeRampTex, vec2( rrDiffuseLum, 0.5 ) ).rgb;
vec3 col = irisCol * shadeCol;

float gx = dx + 0.055;
float gz = dz - 0.05;
float glintDist = sqrt( gx * gx + gz * gz );
float glint = ( glintDist < 0.044 && gen.y < 0.5 ) ? 1.0 : 0.0;
rrFinalColor = mix( col, vec3( 1.0 ), glint );`,
    })
  }
  mat.customProgramCacheKey = () => 'rr_grinch_eye_v1'
  return mat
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
    case 'emissive':
      mat = new THREE.MeshBasicMaterial({
        color: linearColor(entry.color),
        side: THREE.FrontSide,
        toneMapped: false,
      })
      break
    case 'ng_toon':
      mat = createNgToonMaterial(entry)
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

float lit = smoothstep( uShadowThreshold - 0.012, uShadowThreshold + 0.012, rrDiffuseLum );
vec3 col = mix( gShadow, gBase, lit );
float rimMask = smoothstep( 0.66, 0.72, rrRimFacing ) * lit * uRimStrength;
col = mix( col, gRim, rimMask );
rrFinalColor = col;`,
    })
  }

  mat.customProgramCacheKey = () => 'rr_instanced_gift_toon_v1'
  mat.name = 'Mat_Instanced_Gift_Toon'
  instancedGiftMatCache = mat
  return mat
}

/**
 * Traverse a loaded glTF scene and replace placeholder Principled materials
 * with our cached Three.js Toon Materials matching Blender's NG_ToonShader.
 */
export function applyToonMaterials(root) {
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

    const isOutlineMesh =
      !Array.isArray(obj.material) &&
      (obj.material?.name === 'Mat_ToonOutline' || obj.material?.name === 'Mat_Toon_Outline')

    const isFaceDecalOrCavity =
      obj.name.startsWith('Grinch_Eyelids') ||
      obj.name.startsWith('Grinch_FaceLines') ||
      obj.name.startsWith('Grinch_OpenMouth') ||
      obj.name.startsWith('Grinch_Eye_')

    // Outline meshes and thin facial overlays/eyes should not cast noisy self-shadow artifacts
    obj.castShadow = !isOutlineMesh && !isFaceDecalOrCavity
    obj.receiveShadow = !isOutlineMesh && !isFaceDecalOrCavity
    // Prevent skinned characters from vanishing when bones move outside rest bbox
    if (obj.isSkinnedMesh) {
      obj.frustumCulled = false
    }
  })
}
