import * as THREE from "three";
import type { ClusterNodeTelemetry } from "../types/analytics";

export interface RackAssembly {
  nodeId: string;
  group: THREE.Group;
  blades: THREE.Mesh[];
  statusBarMat: THREE.MeshStandardMaterial;
  proxyMesh: THREE.Mesh;
  anchorPoint: THREE.Vector3;
  baseRadius: number;
  angle: number;
}

export interface CoreHubAssembly {
  group: THREE.Group;
  rings: THREE.Mesh[];
  topCap: THREE.Mesh;
  proxyMesh: THREE.Mesh;
}

export function createArchitecturalGridTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#0e1629";
  ctx.fillRect(0, 0, size, size);

  // Subtle brushed tile noise
  ctx.fillStyle = "rgba(148, 163, 184, 0.03)";
  for (let i = 0; i < 800; i++) {
    const x = (i * 73) % size;
    const y = (i * 137) % size;
    ctx.fillRect(x, y, 2, 2);
  }

  // Minor grid lines
  ctx.strokeStyle = "rgba(100, 116, 139, 0.14)";
  ctx.lineWidth = 1;
  const step = size / 8;
  for (let i = 0; i <= 8; i++) {
    const p = Math.round(i * step) + 0.5;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // Major perimeter hairline
  ctx.strokeStyle = "rgba(59, 130, 246, 0.24)";
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, size - 2, size - 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 14);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;

  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    size * 0.08,
    size / 2,
    size / 2,
    size * 0.5
  );
  grad.addColorStop(0, "rgba(2, 6, 23, 0.72)");
  grad.addColorStop(0.55, "rgba(2, 6, 23, 0.34)");
  grad.addColorStop(1, "rgba(2, 6, 23, 0)");

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createCentralLakehouseHub(
  isSoftwareGl: boolean,
  shadowTex: THREE.CanvasTexture
): CoreHubAssembly {
  const group = new THREE.Group();
  group.name = "CentralLakehouseHub";

  // 1. Octagonal beveled foundation plinth
  const octShape = new THREE.Shape();
  const plinthRadius = 2.4;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const x = Math.cos(a) * plinthRadius;
    const y = Math.sin(a) * plinthRadius;
    if (i === 0) octShape.moveTo(x, y);
    else octShape.lineTo(x, y);
  }
  octShape.closePath();

  const plinthGeo = new THREE.ExtrudeGeometry(octShape, {
    depth: 0.42,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.08,
    bevelSegments: 3,
  });
  plinthGeo.rotateX(-Math.PI / 2);
  plinthGeo.translate(0, 0.08, 0);

  const darkAnodizedMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.62,
    metalness: 0.35,
  });
  const plinthMesh = new THREE.Mesh(plinthGeo, darkAnodizedMat);
  plinthMesh.castShadow = !isSoftwareGl;
  plinthMesh.receiveShadow = !isSoftwareGl;
  group.add(plinthMesh);

  // 2. LatheGeometry precision stepped thermal fin core
  const lathePoints = [
    new THREE.Vector2(0.01, 0.5),
    new THREE.Vector2(1.45, 0.5),
    new THREE.Vector2(1.45, 0.9),
    new THREE.Vector2(1.15, 1.05),
    new THREE.Vector2(1.15, 1.85),
    new THREE.Vector2(1.38, 2.0),
    new THREE.Vector2(1.38, 2.35),
    new THREE.Vector2(1.02, 2.55),
    new THREE.Vector2(1.02, 3.6),
    new THREE.Vector2(0.72, 3.85),
    new THREE.Vector2(0.01, 3.85),
  ];
  const coreGeo = new THREE.LatheGeometry(lathePoints, 32);
  const brushedTitaniumMat = new THREE.MeshPhysicalMaterial({
    color: 0x64748b,
    roughness: 0.24,
    metalness: 0.9,
    clearcoat: 0.25,
  });
  const coreMesh = new THREE.Mesh(coreGeo, brushedTitaniumMat);
  coreMesh.castShadow = !isSoftwareGl;
  coreMesh.receiveShadow = !isSoftwareGl;
  group.add(coreMesh);

  // 3. Inner illuminated cobalt core cylinder
  const innerColumn = new THREE.Mesh(
    new THREE.CylinderGeometry(0.48, 0.48, 3.2, 24),
    new THREE.MeshStandardMaterial({
      color: 0x1d4ed8,
      emissive: 0x2563eb,
      emissiveIntensity: 0.75,
      roughness: 0.2,
      metalness: 0.4,
    })
  );
  innerColumn.position.y = 2.15;
  group.add(innerColumn);

  // 4. Optical glass outer shroud
  const glassShroud = new THREE.Mesh(
    new THREE.CylinderGeometry(1.62, 1.72, 2.9, 32, 1, true),
    new THREE.MeshPhysicalMaterial({
      color: 0xdbeafe,
      roughness: 0.08,
      metalness: 0.05,
      transmission: isSoftwareGl ? 0 : 0.82,
      transparent: true,
      opacity: isSoftwareGl ? 0.28 : 1,
      ior: 1.5,
      thickness: 0.6,
      clearcoat: 1.0,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  glassShroud.position.y = 2.15;
  glassShroud.renderOrder = 2;
  group.add(glassShroud);

  // 5-7. Three stacked telemetry collector rings (animate upward on Exploded View)
  const rings: THREE.Mesh[] = [];
  const ringMat = new THREE.MeshStandardMaterial({
    color: 0x3b82f6,
    emissive: 0x1d4ed8,
    emissiveIntensity: 0.6,
    roughness: 0.22,
    metalness: 0.85,
  });
  const ringHeights = [1.25, 2.15, 3.05];
  ringHeights.forEach((h, idx) => {
    const r = new THREE.Mesh(
      new THREE.TorusGeometry(1.76 - idx * 0.05, 0.065, 16, 48),
      ringMat
    );
    r.rotation.x = Math.PI / 2;
    r.position.y = h;
    r.userData.baseY = h;
    r.castShadow = !isSoftwareGl;
    group.add(r);
    rings.push(r);
  });

  // 8. Top chamfered cap + telemetry mast
  const topCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.9, 1.48, 0.45, 8),
    new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.32,
      metalness: 0.82,
    })
  );
  topCap.position.y = 4.05;
  topCap.userData.baseY = 4.05;
  topCap.castShadow = !isSoftwareGl;
  group.add(topCap);

  const mast = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.12, 1.15, 12),
    brushedTitaniumMat
  );
  mast.position.y = 0.72;
  topCap.add(mast);

  // 9. Grounded radial contact shadow
  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(6.4, 6.4),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.62,
    })
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.02;
  group.add(shadowPlane);

  // 10. Proxy click collision mesh on Layer 1
  const proxyMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(2.1, 2.3, 4.8, 12),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  proxyMesh.position.y = 2.4;
  proxyMesh.layers.set(1);
  proxyMesh.userData.nodeId = "core-hub";
  group.add(proxyMesh);

  return { group, rings, topCap, proxyMesh };
}

export function createComputeRack(
  node: ClusterNodeTelemetry,
  index: number,
  total: number,
  isSoftwareGl: boolean,
  shadowTex: THREE.CanvasTexture
): RackAssembly {
  const group = new THREE.Group();
  const ringRadius = 8.6;
  const angle = (index / total) * Math.PI * 2;
  const x = Math.cos(angle) * ringRadius;
  const z = Math.sin(angle) * ringRadius;

  group.position.set(x, 0, z);
  group.lookAt(0, 0, 0);

  // 1. Beveled Base Plinth (bottom-center pivot flush on ground y = 0)
  const basePlinth = new THREE.Mesh(
    new THREE.BoxGeometry(1.72, 0.24, 1.56),
    new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.72,
      metalness: 0.25,
    })
  );
  basePlinth.position.y = 0.12;
  basePlinth.castShadow = !isSoftwareGl;
  basePlinth.receiveShadow = !isSoftwareGl;
  group.add(basePlinth);

  // 2. Primary Steel Chassis Shell
  const chassisMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.48,
    metalness: 0.68,
  });
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.52, 2.55, 1.32), chassisMat);
  chassis.position.y = 1.51;
  chassis.castShadow = !isSoftwareGl;
  chassis.receiveShadow = !isSoftwareGl;
  group.add(chassis);

  // 3. Recessed Brushed Aluminum Side Trim Pillars (varied roughness >= 0.25 delta)
  const pillarMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.2,
    metalness: 0.9,
  });
  const leftPillar = new THREE.Mesh(new THREE.BoxGeometry(0.11, 2.6, 0.14), pillarMat);
  leftPillar.position.set(-0.74, 1.52, 0.64);
  group.add(leftPillar);

  const rightPillar = leftPillar.clone();
  rightPillar.position.x = 0.74;
  group.add(rightPillar);

  // 4-7. Four modular compute blade trays (extend forward in Exploded View)
  const blades: THREE.Mesh[] = [];
  const bladeMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.28,
    metalness: 0.82,
  });
  for (let b = 0; b < 4; b++) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.42, 0.22), bladeMat);
    const by = 0.68 + b * 0.56;
    blade.position.set(0, by, 0.62);
    blade.userData.baseZ = 0.62;
    blade.userData.slot = b;
    blade.castShadow = !isSoftwareGl;
    group.add(blade);
    blades.push(blade);
  }

  // 8. Top Heat Exchanger Fin Cap
  const heatSink = new THREE.Mesh(
    new THREE.BoxGeometry(1.44, 0.26, 1.24),
    new THREE.MeshStandardMaterial({
      color: 0x64748b,
      roughness: 0.22,
      metalness: 0.92,
    })
  );
  heatSink.position.y = 2.92;
  heatSink.castShadow = !isSoftwareGl;
  group.add(heatSink);

  // 9. Front Status Indicator Bezel Bar
  const statusColor =
    node.status === "Degraded"
      ? 0xdc2626
      : node.status === "Elevated"
        ? 0xd97706
        : 0x3b82f6;
  const statusBarMat = new THREE.MeshStandardMaterial({
    color: statusColor,
    emissive: statusColor,
    emissiveIntensity: 0.95,
    roughness: 0.2,
    metalness: 0.2,
  });
  const statusBar = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.08, 0.08), statusBarMat);
  statusBar.position.set(0, 2.74, 0.68);
  group.add(statusBar);

  // Rear Fiber Conduit Column
  const conduit = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.14, 2.3, 12),
    pillarMat
  );
  conduit.position.set(0, 1.25, -0.72);
  group.add(conduit);

  // Grounded Contact Shadow
  const shadowDisc = new THREE.Mesh(
    new THREE.PlaneGeometry(3.1, 3.1),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.56,
    })
  );
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.02;
  group.add(shadowDisc);

  // Proxy raycast box on Layer 1
  const proxyMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1.9, 3.2, 1.9),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  proxyMesh.position.y = 1.6;
  proxyMesh.layers.set(1);
  proxyMesh.userData.nodeId = node.id;
  group.add(proxyMesh);

  // Anchor point facing the hub for fiber cable termination
  const anchorPoint = new THREE.Vector3(
    Math.cos(angle) * (ringRadius - 0.85),
    1.55,
    Math.sin(angle) * (ringRadius - 0.85)
  );

  return {
    nodeId: node.id,
    group,
    blades,
    statusBarMat,
    proxyMesh,
    anchorPoint,
    baseRadius: ringRadius,
    angle,
  };
}
