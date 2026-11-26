#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform vec2 uResolution;
uniform mat3 uSceneRot;
uniform float uSceneZoom;
uniform int uGridCols;
uniform int uGridRows;
uniform int uDiskCount;
uniform vec2 uDiskCenters[36];
uniform mat3 uDiskRots[36];
uniform float uDiskFades[36];
uniform vec3 uDiskLightColors[36];
uniform float uRadius;
uniform vec3 uBackColor;
uniform vec3 uBgColor;
uniform float uRoughness;
uniform float uMetalness;
uniform vec3 uLightPos;
uniform float uLightIntensity;
uniform float uAmbient;
uniform float uBeamIntensity;
uniform float uBeamSpread;
uniform float uBeamSoftness;
uniform float uBeamLength;
uniform int uShowDisks;
uniform int uEnableReflections;

const float PI = 3.14159265359;

float distributionGGX(vec3 N, vec3 H, float roughness) {
  float a = roughness * roughness;
  float a2 = a * a;
  float NdotH = max(dot(N, H), 0.0);
  float NdotH2 = NdotH * NdotH;
  float denom = (NdotH2 * (a2 - 1.0) + 1.0);
  return a2 / (PI * denom * denom + 1e-6);
}

float geometrySchlickGGX(float NdotV, float roughness) {
  float r = roughness + 1.0;
  float k = (r * r) / 8.0;
  return NdotV / (NdotV * (1.0 - k) + k + 1e-6);
}

float geometrySmith(vec3 N, vec3 V, vec3 L, float roughness) {
  float NdotV = max(dot(N, V), 0.0);
  float NdotL = max(dot(N, L), 0.0);
  return geometrySchlickGGX(NdotV, roughness) * geometrySchlickGGX(NdotL, roughness);
}

vec3 fresnelSchlick(float cosTheta, vec3 F0) {
  return F0 + (1.0 - F0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
}

vec3 acesToneMap(vec3 x) {
  // Soft HDR-preserving curve: allows specular & emissive values > 1.0
  float a = 2.51;
  float b = 0.03;
  float c = 2.43;
  float d = 0.59;
  float e = 0.14;
  vec3 mapped = max((x * (a * x + b)) / (x * (c * x + d) + e), 0.0);
  return mix(mapped, x, 0.35);
}

vec3 shadeBackground(vec3 bgPos, vec3 center, vec3 N, vec3 lightColor) {
  if (uBeamIntensity <= 0.001) return vec3(0.0);

  vec3 toBg = bgPos - center;
  float z = dot(toBg, N);
  if (z <= 0.0) return vec3(0.0);

  float r = length(toBg - N * z);
  float coneR = uRadius + z * uBeamSpread;
  float sigma = coneR * (0.35 + uBeamSoftness * 0.55) + 0.04;

  float radial = exp(-(r * r) / (2.0 * sigma * sigma));
  float axial = exp(-z / max(0.1, uBeamLength)) * smoothstep(0.0, 0.1, z);
  float ndotl = max(dot(vec3(0.0, 0.0, 1.0), -normalize(toBg)), 0.0);

  return lightColor * (radial * axial * ndotl * uBeamIntensity * 0.85);
}

vec3 computeMistBeam(vec3 ro, vec3 rd, vec3 center, vec3 N, float maxT, vec3 lightColor) {
  if (uBeamIntensity <= 0.001) return vec3(0.0);

  const int STEPS = 28;
  float tMin = 0.05;
  float tMax = min(maxT, length(ro - center) + max(1.0, uBeamLength * 1.5));
  if (tMax <= tMin) return vec3(0.0);

  float dt = (tMax - tMin) / float(STEPS);
  // Interleaved gradient noise eliminates banding without visible grain
  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float accum = 0.0;

  for (int i = 0; i < STEPS; i++) {
    float t = tMin + (float(i) + ign) * dt;
    vec3 p = (ro + rd * t) - center;

    float z = dot(p, N);
    if (z > 0.0) {
      float r = length(p - N * z);
      float coneR = uRadius * 0.92 + z * uBeamSpread;
      float sigma = coneR * (0.44 + uBeamSoftness * 0.25);

      float radial = exp(-(r * r) / (2.0 * sigma * sigma));
      float axial = exp(-z / max(0.1, uBeamLength)) * smoothstep(0.0, 0.08, z);

      accum += radial * axial * dt;
    }
  }

  return lightColor * (accum * uBeamIntensity * 0.32);
}

// Exact ray-disk intersection
bool intersectDisk(vec3 ro, vec3 rd, vec3 center, vec3 N, float radius, out float outT) {
  float denom = dot(rd, N);
  if (abs(denom) < 1e-5) return false;
  float t = dot(center - ro, N) / denom;
  if (t <= 0.0) return false;
  vec3 hitPos = ro + rd * t;
  if (length(hitPos - center) > radius) return false;
  outT = t;
  return true;
}

vec3 getDiskCenter(int idx) {
  return vec3(uDiskCenters[idx], 0.0);
}

bool traceScene(vec3 ro, vec3 rd, int ignoreIdx, float maxDist, out float outT, out vec3 outN, out int outIdx) {
  int totalDisks = uDiskCount;
  float bestT = maxDist;
  bool hitAny = false;
  vec3 bestN = vec3(0.0);
  int bestIdx = -1;

  for (int idx = 0; idx < 36; idx++) {
    if (idx >= totalDisks) break;
    if (idx == ignoreIdx) continue;

    vec3 center = getDiskCenter(idx);
    vec3 N = normalize(uDiskRots[idx] * vec3(0.0, 0.0, 1.0));

    float t;
    if (intersectDisk(ro, rd, center, N, uRadius, t)) {
      if (t < bestT) {
        bestT = t;
        bestN = N;
        bestIdx = idx;
        hitAny = true;
      }
    }
  }

  outT = bestT;
  outN = bestN;
  outIdx = bestIdx;
  return hitAny;
}

vec3 shadeDiskDirect(vec3 hitPos, vec3 rd, vec3 N, int hitIdx) {
  vec3 V = -rd;
  if (dot(N, V) <= 0.0) {
    return uBackColor * uDiskFades[hitIdx];
  }

  vec3 lightColor = uDiskLightColors[hitIdx];
  vec3 L_vec = uLightPos - hitPos;
  float lightDist = length(L_vec);
  vec3 L = L_vec / max(lightDist, 1e-4);
  vec3 H = normalize(V + L);

  // Shadow ray toward light
  float shadow = 1.0;
  if (uDiskCount > 1) {
    float sT;
    vec3 sN;
    int sIdx;
    if (traceScene(hitPos + N * 0.003, L, hitIdx, lightDist, sT, sN, sIdx)) {
      shadow = 0.08;
    }
  }

  float attenuation = 1.0 / (1.0 + 0.08 * lightDist * lightDist);
  vec3 radiance = lightColor * uLightIntensity * attenuation;

  vec3 F0 = mix(vec3(0.04), lightColor, uMetalness);
  float NDF = distributionGGX(N, H, uRoughness);
  float G = geometrySmith(N, V, L, uRoughness);
  vec3 F = fresnelSchlick(max(dot(H, V), 0.0), F0);

  vec3 numerator = NDF * G * F;
  float denominator = 4.0 * max(dot(N, V), 0.0) * max(dot(N, L), 0.0) + 0.0001;
  vec3 specular = numerator / denominator;

  vec3 kS = F;
  vec3 kD = (vec3(1.0) - kS) * (1.0 - uMetalness);

  float NdotL = max(dot(N, L), 0.0);
  vec3 Lo = (kD * lightColor / PI + specular) * radiance * NdotL * shadow;
  vec3 ambient = uAmbient * lightColor;
  vec3 emissive = lightColor * (uBeamIntensity * 0.22);
  return (ambient + Lo + emissive) * uDiskFades[hitIdx];
}

vec3 shadeDisk(vec3 hitPos, vec3 rd, vec3 N, int hitIdx) {
  vec3 color = shadeDiskDirect(hitPos, rd, N, hitIdx);

  // Inter-disk reflection
  if (uEnableReflections == 1 && uDiskCount > 1) {
    vec3 V = -rd;
    vec3 R = reflect(-V, N);
    float rT;
    vec3 rN;
    int rIdx;
    if (traceScene(hitPos + N * 0.003, R, hitIdx, 20.0, rT, rN, rIdx)) {
      vec3 rHit = hitPos + N * 0.003 + R * rT;
      vec3 reflColor = shadeDiskDirect(rHit, R, rN, rIdx);
      vec3 F0 = mix(vec3(0.04), uDiskLightColors[hitIdx], uMetalness);
      vec3 F = fresnelSchlick(max(dot(N, V), 0.0), F0);
      float reflWeight = (1.0 - uRoughness * 0.85);
      color += reflColor * F * reflWeight;
    }
  }

  return color;
}

void main() {
  vec2 aspect = vec2(uResolution.x / uResolution.y, 1.0);
  vec2 ndc = (vUv * 2.0 - 1.0) * aspect;

  int totalDisks = uDiskCount;
  float camZ = (2.2 + 0.75 * float(max(uGridCols, uGridRows) - 1)) / max(0.25, uSceneZoom);
  vec3 ro = uSceneRot * vec3(0.0, 0.0, camZ);
  float focal = 1.65;
  vec3 rd = normalize(uSceneRot * vec3(ndc, -focal));

  float bestT = 1e9;
  float bestAlpha = 0.0;
  vec3 bestN = vec3(0.0);
  int bestIdx = -1;

  if (uShowDisks == 1) {
    for (int idx = 0; idx < 36; idx++) {
      if (idx >= totalDisks) break;
      vec3 center = getDiskCenter(idx);
      vec3 N = normalize(uDiskRots[idx] * vec3(0.0, 0.0, 1.0));
      float denom = dot(rd, N);
      if (abs(denom) < 1e-5) continue;
      float t = dot(center - ro, N) / denom;
      if (t <= 0.0 || t >= bestT) continue;

      vec3 hitPos = ro + rd * t;
      float dist = length(hitPos - center);
      float aa = 0.0025 * (camZ / 2.2);
      float alpha = 1.0 - smoothstep(uRadius - aa, uRadius + aa, dist);
      if (alpha > 0.001) {
        bestT = t;
        bestAlpha = alpha;
        bestN = N;
        bestIdx = idx;
      }
    }
  }

  bool hitAny = bestAlpha > 0.001;
  vec3 bestColor = hitAny ? shadeDisk(ro + rd * bestT, rd, bestN, bestIdx) : vec3(0.0);

  vec3 bgLight = uBgColor;
  float bgZ = -1.6;
  float tBg = (bgZ - ro.z) / rd.z;
  float mistMaxT = (bestAlpha > 0.5) ? bestT : ((tBg > 0.0) ? tBg : 5.0 + camZ);

  if (bestAlpha < 0.999 && tBg > 0.0) {
    vec3 bgPos = ro + rd * tBg;
    for (int idx = 0; idx < 36; idx++) {
      if (idx >= totalDisks) break;
      vec3 center = getDiskCenter(idx);
      vec3 N = normalize(uDiskRots[idx] * vec3(0.0, 0.0, 1.0));
      bgLight += shadeBackground(bgPos, center, N, uDiskLightColors[idx]) * uDiskFades[idx];
    }
  }

  vec3 mist = vec3(0.0);
  for (int idx = 0; idx < 36; idx++) {
    if (idx >= totalDisks) break;
    vec3 center = getDiskCenter(idx);
    vec3 N = normalize(uDiskRots[idx] * vec3(0.0, 0.0, 1.0));
    mist += computeMistBeam(ro, rd, center, N, mistMaxT, uDiskLightColors[idx]) * uDiskFades[idx];
  }

  vec3 color = mix(bgLight, bestColor, bestAlpha) + mist;
  color = acesToneMap(color);
  color = pow(color, vec3(1.0 / 2.2));
  fragColor = vec4(color, 1.0);
}
  
