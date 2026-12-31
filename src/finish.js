/* finish.js — khâu cuối của khung hình. Cảnh vẽ với độ sáng thật (vật phát sáng vượt 1), ở đây mới nén về màn hình:
   nén mềm thay vì cắt cụt nên lõi sao trắng mà quầng vẫn còn màu. Kèm tối nhẹ bốn góc, và nhiễu cỡ 1/255 để nền
   gần đen không thành sọc. Quầng bloom cũng cộng vào ở đây thay vì để bloom tự cộng: bớt một lượt tô cả màn hình. */
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { dark } from './black-hole.js';

export class FinishPass extends Pass {
  constructor(bloom) {
    super();
    bloom.blendMaterial.visible = false;       // bloom chỉ tính quầng, không tự cộng vào hình
    this.needsSwap = false;
    this.quad = new FullScreenQuad(new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, uniforms: { t: { value: null }, uShift: { value: 0 }, uDark: { value: dark }, tGlow: { value: bloom.renderTargetsHorizontal[0].texture } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `uniform sampler2D t; uniform sampler2D tGlow; uniform float uShift; uniform vec4 uDark; varying vec2 vUv;
        void main() {
          vec3 c = max(texture2D(t, vUv).rgb, 0.0);
          float lit = uDark.z > 0.0 ? mix(0.12, 1.0, smoothstep(0.8, 1.04, length((vUv - uDark.xy) * vec2(uDark.w, 1.0)) / uDark.z)) : 1.0;
          c += texture2D(tGlow, vUv).rgb * lit;       // bóng của hố đen phải đen: quầng sáng của đĩa không tràn vào trong
          c *= 1.0 - 0.55 * smoothstep(0.32, 0.95, length((vUv - 0.5) * vec2(1.05, 1.0)) * 1.15);
          float p = max(c.r, max(c.g, c.b));
          if (p > 0.75) { float s = 1.0 - 0.25 * exp(-(p - 0.75) / 0.25);
            c = mix(c * (s / p), vec3(s), 1.0 - exp(-(p - 0.75) * 0.28)); }
          c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
          float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy + uShift, vec2(0.06711056, 0.00583715))));
          gl_FragColor = vec4(c + (n - 0.5) / 255.0, 1.0);
        }` }));
  }
  render(renderer, writeBuffer, readBuffer) {
    const u = this.quad.material.uniforms;
    u.t.value = readBuffer.texture; u.uShift.value = (u.uShift.value + 5.588) % 1000;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }
}
