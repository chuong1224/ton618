/* bodies.js — chất liệu của note. Mục lục là ngôi sao tự phát sáng; note là hành tinh được CHÍNH MỤC LỤC CỦA NÓ
   chiếu, nên phía sáng của note luôn quay về mục lục: nhìn hướng sáng là biết note thuộc bông nào.
   Vẫn là MeshBasicMaterial nên .color và .opacity (lọc, heatmap, nháy khi agent ghé) chạy như cũ. */
import * as THREE from 'three';
import { S } from './state.js';

const ABOVE = { x: 0, y: 1200, z: 300 };     // Bung / Calm, tag, file: không có mục lục chủ thì sáng từ trên xuống
function sunOf(n) {
  const f = S.islands && S.islands.flowerOf.get(n);
  return f && f.hub && f.hub !== n && f.hub.x !== undefined ? f.hub : ABOVE;
}
const tints = new Map();
function tintOf(n) {                         // sao mang màu của đảo
  const I = S.islands && S.islands.islandOf.get(n), hex = I ? I.color : n.color;
  if (!tints.has(hex)) tints.set(hex, new THREE.Color(hex));
  return tints.get(hex);
}

const VERT_HEAD = `
uniform vec3 uSun; varying vec3 vN; varying vec3 vE; varying vec3 vL; varying vec3 vUp; varying vec3 vO;
void main() {`;
const VERT_TAIL = `#include <project_vertex>
  vN = normalMatrix * normal; vO = normal; vE = -mvPosition.xyz;
  vL = (viewMatrix * vec4(uSun, 1.0)).xyz - mvPosition.xyz;
  vUp = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;`;
const FRAG_HEAD = `
uniform vec3 uKind;                          // (là sao, là hình cầu, hạt giống vân)
uniform vec3 uTint;
varying vec3 vN; varying vec3 vE; varying vec3 vL; varying vec3 vUp; varying vec3 vO;
float h31(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float n31(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z); }
void main() {`;
const FRAG_TAIL = `
  vec3 N = normalize(vN);
  float face = max(dot(N, normalize(vE)), 0.0);
  if (uKind.x > 0.5) {                       // sao: lõi trắng vượt 1 để toả quầng, mép ngả màu đảo
    outgoingLight *= mix(uTint * 1.1, mix(uTint, vec3(1.0), 0.72) * 1.5, smoothstep(0.05, 0.85, face));
  } else {
    float day = smoothstep(-0.5, 0.85, dot(N, normalize(normalize(vL) + vUp * 0.6)));   // pha chút sáng trên: note ở phía trước không tối đen
    vec3 q = vO * vec3(1.7, 4.6, 1.7) + uKind.z * 3.1;                                  // vân kéo ngang như mây hành tinh khí
    float cloud = n31(q + n31(q * 1.9)) * 0.65 + n31(q * 2.7) * 0.35;
    vec3 skin = outgoingLight * mix(0.62, 1.22, smoothstep(0.22, 0.78, cloud));
    float rim = pow(1.0 - face, 2.6);
    outgoingLight = skin * mix(0.085, 0.98, day) + mix(outgoingLight, vec3(1.0), 0.22) * rim * mix(0.16, 0.9, day);
  }
  if (uKind.y > 0.5) diffuseColor.a *= smoothstep(0.0, 0.32, face);                     // khử răng cưa ở mép cầu
  #include <opaque_fragment>`;

export function bodyMaterial(node, star, ball) {
  let seed = 0; for (const ch of node.id) seed = (seed * 31 + ch.charCodeAt(0)) % 997;
  const m = new THREE.MeshBasicMaterial({ color: node.color, transparent: true });
  // Hai uniform là getter: node bị kéo, đổi bố cục hay đổi đảo thì khung kế tiếp tự lấy mặt trời mới
  const own = { uSun: { get value() { return sunOf(node); } }, uTint: { get value() { return tintOf(node); } },
    uKind: { value: new THREE.Vector3(star ? 1 : 0, ball ? 1 : 0, seed / 50) } };
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, own);
    sh.vertexShader = sh.vertexShader.replace('void main() {', VERT_HEAD).replace('#include <project_vertex>', VERT_TAIL);
    sh.fragmentShader = sh.fragmentShader.replace('void main() {', FRAG_HEAD).replace('#include <opaque_fragment>', FRAG_TAIL);
  };
  m.customProgramCacheKey = () => 'ton618-body';     // mọi note dùng chung một chương trình shader
  return m;
}
