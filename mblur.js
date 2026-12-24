/* Motion blur for the 3D maps (phone and desktop).
   While the camera moves, each frame keeps a little of the one before (an afterimage), in proportion
   to how fast the camera travels, so fast scrolls smear gently instead of stepping. When the camera is
   still the scene renders straight to the screen, exactly as sharp as without it, at no extra cost. */
import * as THREE from "three";

export function makeMotionBlur(renderer) {
  const gl2 = renderer.capabilities.isWebGL2;
  const floatOK = gl2 && (renderer.extensions.has("EXT_color_buffer_float") || renderer.extensions.has("EXT_color_buffer_half_float"));
  const type = floatOK ? THREE.HalfFloatType : THREE.UnsignedByteType;
  const rtScene = new THREE.WebGLRenderTarget(1, 1, { type, samples: gl2 ? 4 : 0 });
  const acc = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { type, depthBuffer: false }));
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const vs = "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }";
  const blend = new THREE.ShaderMaterial({
    uniforms: { tCur: { value: null }, tPrev: { value: null }, uK: { value: 0 } },
    vertexShader: vs,
    fragmentShader: "uniform sampler2D tCur, tPrev; uniform float uK; varying vec2 vUv; void main(){ gl_FragColor = mix(texture2D(tCur, vUv), texture2D(tPrev, vUv), uK); }",
    depthTest: false, depthWrite: false, toneMapped: false,
  });
  const copy = new THREE.ShaderMaterial({
    uniforms: { t: { value: null } },
    vertexShader: vs,
    fragmentShader: "uniform sampler2D t; varying vec2 vUv; void main(){ gl_FragColor = texture2D(t, vUv);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}",
    depthTest: false, depthWrite: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), blend); quad.frustumCulled = false;
  const quadScene = new THREE.Scene(); quadScene.add(quad);
  const size = new THREE.Vector2();
  let w = 0, h = 0, cur = 0, valid = false, k = 0, broken = false;
  const lastP = new THREE.Vector3(), lastT = new THREE.Vector3(); let seen = false;

  function resize() {
    renderer.getDrawingBufferSize(size);
    if (size.x === w && size.y === h) return;
    w = size.x; h = size.y; rtScene.setSize(w, h); acc.forEach((r) => r.setSize(w, h)); valid = false;
  }
  return {
    /* how much blur this frame: from the camera's travel since the last frame, relative to its distance */
    amount(camera, target, dt) {
      if (!seen) { lastP.copy(camera.position); lastT.copy(target); seen = true; return 0; }
      const dist = Math.max(1, camera.position.distanceTo(target));
      const v = (camera.position.distanceTo(lastP) + target.distanceTo(lastT)) / dist / Math.max(dt, 1 / 240);
      lastP.copy(camera.position); lastT.copy(target);
      const want = Math.min(.62, Math.max(0, (v - .06) * .85));
      k += (want - k) * (want > k ? .5 : .25);          // rises quickly, fades out smoothly
      if (k < .015) k = 0;
      return k;
    },
    render(scene, camera, amount) {
      if (broken || !(amount > 0)) { valid = false; renderer.setRenderTarget(null); renderer.render(scene, camera); return; }
      try {
        resize();
        renderer.setRenderTarget(rtScene); renderer.render(scene, camera);
        const out = acc[cur], prev = acc[1 - cur];
        quad.material = blend;
        blend.uniforms.tCur.value = rtScene.texture;
        blend.uniforms.tPrev.value = valid ? prev.texture : rtScene.texture;
        blend.uniforms.uK.value = valid ? amount : 0;
        renderer.setRenderTarget(out); renderer.render(quadScene, quadCam);
        quad.material = copy; copy.uniforms.t.value = out.texture;
        renderer.setRenderTarget(null); renderer.render(quadScene, quadCam);
        cur = 1 - cur; valid = true;
      } catch (e) {
        broken = true; renderer.setRenderTarget(null); renderer.render(scene, camera);
      }
    },
  };
}
