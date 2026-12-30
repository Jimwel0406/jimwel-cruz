import type * as Three from "three";
import type { BufferGeometry, Shape, Vector2, WebGLRenderer } from "three";

// Outlines of "J" and "." from Fraunces Bold, the face the nav logo is set in
// (2000 units per em, dot already moved to its place after the letter).
const LETTER =
  "M961 262Q961 129 836 47Q712 -34 497 -34Q291 -34 177 43Q63 121 63 253Q63 341 111 395Q159 449 241 449Q312 449 358 399Q404 349 404 260V180Q404 128 429 99Q455 70 511 70Q568 70 602 100Q637 130 637 187Q637 237 614 281Q591 325 561 375Q531 425 508 491Q485 558 485 650V1207Q485 1232 473 1247.5Q461 1263 436 1268L370 1281Q342 1287 330 1301.5Q318 1316 318 1344Q318 1370 335 1385Q353 1400 390 1400H944Q981 1400 998 1385Q1016 1370 1016 1344Q1016 1299 969 1282L922 1268Q897 1260 884 1245.5Q871 1231 871 1207V675Q871 598 885 545Q898 491 916 448Q934 405 947 361Q961 317 961 262Z";
const DOT = { x: 1408, y: 185, r: 209 };
const CENTER = { x: 840, y: 683 };
const UNIT = 1 / 1000;

const outline = (THREE: typeof Three, path: string): Shape => {
  const shape = new THREE.Shape();
  let x = 0;
  let y = 0;
  for (const [, command, args] of path.matchAll(/([MLHVQZ])([^MLHVQZ]*)/g)) {
    const n = (args ?? "").trim().split(/\s+/).map(Number);
    const px = (value = 0) => (value - CENTER.x) * UNIT;
    const py = (value = 0) => (value - CENTER.y) * UNIT;
    if (command === "M") shape.moveTo((x = px(n[0])), (y = py(n[1])));
    if (command === "L") shape.lineTo((x = px(n[0])), (y = py(n[1])));
    if (command === "H") shape.lineTo((x = px(n[0])), y);
    if (command === "V") shape.lineTo(x, (y = py(n[0])));
    if (command === "Q")
      shape.quadraticCurveTo(
        px(n[0]),
        py(n[1]),
        (x = px(n[2])),
        (y = py(n[3]))
      );
  }
  return shape;
};

const HALF_DEPTH = 0.23;
const BEVEL = 0.05;
const BEVEL_STEPS = 10;

/**
 * Extrudes closed outlines with rounded edges. Normals come from the outline
 * itself, not from the triangles, so reflections run clean around the edges.
 */
const solid = (THREE: typeof Three, outlines: Vector2[][]): BufferGeometry => {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];

  // back edge to front edge: how far to pull in, how deep, which way it faces
  const profile: { inset: number; z: number; out: number; face: number }[] = [];
  for (const side of [-1, 1]) {
    for (let i = 0; i <= BEVEL_STEPS; i++) {
      const step = side === -1 ? BEVEL_STEPS - i : i;
      const angle = (step / BEVEL_STEPS) * (Math.PI / 2);
      profile.push({
        inset: BEVEL * (1 - Math.cos(angle)),
        z: side * (HALF_DEPTH - BEVEL + BEVEL * Math.sin(angle)),
        out: Math.cos(angle),
        face: side * Math.sin(angle),
      });
    }
  }

  for (const raw of outlines) {
    const points = raw.filter((point, i) => {
      const next = raw[(i + 1) % raw.length];
      return next && point.distanceTo(next) > 1e-4;
    });
    if (THREE.ShapeUtils.isClockWise(points)) points.reverse();
    const count = points.length;
    const at = (i: number) => points[(i + count) % count]!;
    const outward = points.map((point, i) => {
      const before = point.clone().sub(at(i - 1)).normalize();
      const after = at(i + 1).clone().sub(point).normalize();
      const along = before.add(after).normalize();
      return new THREE.Vector2(along.y, -along.x);
    });

    const start = positions.length / 3;
    for (const ring of profile) {
      points.forEach((point, i) => {
        const n = outward[i]!;
        positions.push(
          point.x - n.x * ring.inset,
          point.y - n.y * ring.inset,
          ring.z
        );
        normals.push(n.x * ring.out, n.y * ring.out, ring.face);
      });
    }
    for (let r = 0; r < profile.length - 1; r++) {
      for (let i = 0; i < count; i++) {
        const next = (i + 1) % count;
        const a = start + r * count + i;
        const b = start + r * count + next;
        indices.push(a, b, b + count, a, b + count, a + count);
      }
    }

    // Flat faces mirror one point of the room and flip from black to white at
    // once. Fanning their normals slightly lets the light sweep across instead.
    const inner = points.map((point, i) =>
      point.clone().addScaledVector(outward[i]!, -BEVEL)
    );
    const triangles = THREE.ShapeUtils.triangulateShape(inner, []);
    for (const side of [-1, 1]) {
      const cap = positions.length / 3;
      const normal = new THREE.Vector3();
      for (const point of inner) {
        positions.push(point.x, point.y, side * HALF_DEPTH);
        normal.set(point.x * 0.4, point.y * 0.3, side).normalize();
        normals.push(normal.x, normal.y, normal.z);
      }
      for (const [a = 0, b = 0, c = 0] of triangles) {
        if (side === 1) indices.push(cap + a, cap + b, cap + c);
        else indices.push(cap + a, cap + c, cap + b);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3)
  );
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setIndex(indices);
  return geometry;
};

/** Builds the glossy "J." The hero and the still poster both render from this. */
export const createLetterScene = (
  THREE: typeof Three,
  renderer: WebGLRenderer
) => {
  renderer.setClearAlpha(0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;

  // The studio: a dark room with strip lights. It is never seen directly, only
  // as reflections, so turning it makes the light travel over the letter.
  const studio = new THREE.Scene();
  studio.background = new THREE.Color(0x484848);
  const panel = new THREE.PlaneGeometry(1, 1);
  const panelMaterials: Three.MeshBasicMaterial[] = [];
  const addLight = (
    angle: number,
    height: number,
    width: number,
    tall: number,
    power: number
  ) => {
    const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    material.color.setScalar(power);
    panelMaterials.push(material);
    const mesh = new THREE.Mesh(panel, material);
    mesh.position.set(Math.sin(angle) * 6, height, Math.cos(angle) * 6);
    mesh.scale.set(width, tall, 1);
    mesh.lookAt(0, 0, 0);
    studio.add(mesh);
  };
  addLight(-1.15, 1.5, 2.2, 9, 9);
  addLight(0.55, 2.5, 0.7, 9, 5);
  addLight(1.75, 0, 2.6, 9, 12);
  addLight(3.2, 1, 3, 7, 5);
  addLight(-2.3, -1, 1, 8, 7);
  addLight(0, 7, 5, 5, 6);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const environment = pmrem.fromScene(studio, 0.03);
  pmrem.dispose();
  panel.dispose();
  panelMaterials.forEach((material) => material.dispose());

  const scene = new THREE.Scene();
  scene.environment = environment.texture;

  const dot = new THREE.Shape();
  dot.absarc(
    (DOT.x - CENTER.x) * UNIT,
    (DOT.y - CENTER.y) * UNIT,
    DOT.r * UNIT,
    0,
    Math.PI * 2
  );
  const geometry = solid(THREE, [
    outline(THREE, LETTER).getPoints(28),
    dot.getPoints(120),
  ]);

  const material = new THREE.MeshPhysicalMaterial({
    color: 0x6e6e6e,
    metalness: 1,
    roughness: 0.2,
    clearcoat: 1,
    clearcoatRoughness: 0.04,
  });
  const letter = new THREE.Mesh(geometry, material);
  scene.add(letter);

  const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 20);
  camera.position.set(0, 0, 4.25);

  return {
    scene,
    camera,
    /** Second 0 is the pose of the still poster, so the two swap unseen. */
    pose: (seconds: number) => {
      letter.rotation.set(
        0.06 + Math.sin(seconds * 0.31) * 0.03,
        -0.42 + Math.sin(seconds * 0.26) * 0.2,
        0
      );
      scene.environmentRotation.set(0, seconds * 0.16, 0);
    },
    dispose: () => {
      geometry.dispose();
      material.dispose();
      environment.dispose();
    },
  };
};
