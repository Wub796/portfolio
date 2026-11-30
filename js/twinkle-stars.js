import * as THREE from "three";

export function createTwinkleStars({ scene, color, map, coarse, dpr }) {
  const count = coarse ? 170 : 480;
  const pos = new Float32Array(count * 3);
  const phase = new Float32Array(count);
  const speed = new Float32Array(count);
  const size = new Float32Array(count);
  const v = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    v.randomDirection().multiplyScalar(55 + Math.random() * 120);
    pos[i * 3] = v.x;
    pos[i * 3 + 1] = v.y;
    pos[i * 3 + 2] = v.z;
    phase[i] = Math.random() * Math.PI * 2;
    speed[i] = 0.7 + Math.random() * 1.2;
    size[i] = 3 + Math.random() * 2;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("aPhase", new THREE.BufferAttribute(phase, 1));
  geo.setAttribute("aSpeed", new THREE.BufferAttribute(speed, 1));
  geo.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uDpr: { value: dpr },
      uColor: { value: new THREE.Color(color) },
      uMap: { value: map },
    },
    vertexShader: `
      attribute float aPhase;
      attribute float aSpeed;
      attribute float aSize;
      uniform float uTime;
      uniform float uDpr;
      varying float vAlpha;
      void main() {
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        float flash = pow(0.5 + 0.5 * sin(uTime * aSpeed + aPhase), 6.0);
        vAlpha = 0.02 + 0.98 * flash;
        gl_PointSize = aSize * uDpr; // screen-space: background stars must not shrink with distance
      }`,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform vec3 uColor;
      varying float vAlpha;
      void main() {
        float alpha = texture2D(uMap, gl_PointCoord).a * vAlpha;
        if (alpha < 0.02) discard;
        gl_FragColor = vec4(uColor, alpha);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
  });
  scene.add(new THREE.Points(geo, mat));
  return {
    update: (time, dpr) => {
      mat.uniforms.uTime.value = time;
      mat.uniforms.uDpr.value = dpr;
    },
    tint: mat.uniforms.uColor.value,
  };
}
