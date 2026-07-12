/* =========================================================================
   AIRINK OS - Three.js WebGL Holographic 3D Workspace
   ========================================================================= */

import * as THREE from 'three';

export class ThreeSceneController {
  constructor(canvasElement) {
    this.canvas = canvasElement;
    this.isActive = false;
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.grid = null;
    this.particleSystem = null;
    
    // Group holding 3D stroke lines
    this.drawingGroup = null;
    
    this.init();
  }

  init() {
    // 1. Scene setup
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x020205, 0.015);

    // 2. Camera setup
    this.camera = new THREE.PerspectiveCamera(
      60,
      window.innerWidth / window.innerHeight,
      0.1,
      1000
    );
    this.camera.position.set(0, 5, 12);
    this.camera.lookAt(0, 0, 0);

    // 3. Renderer setup
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

    // 4. Glowing Holographic Grid
    this.grid = new THREE.GridHelper(30, 30, 0x00f3ff, 0x071e3d);
    this.grid.position.y = -2;
    this.scene.add(this.grid);

    // 5. Drawing Group container
    this.drawingGroup = new THREE.Group();
    this.scene.add(this.drawingGroup);

    // 6. Cybernetic Ambient Lights
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.2);
    this.scene.add(ambientLight);

    const dirLight = new THREE.DirectionalLight(0x00f3ff, 1.5);
    dirLight.position.set(5, 10, 7);
    this.scene.add(dirLight);

    // 7. Volumetric Floating Particles
    this.createFloatingParticles();

    // 8. Event listeners
    window.addEventListener('resize', () => this.resize());
    
    // Hide WebGL canvas initially
    this.canvas.style.display = 'none';
    this.animate();
  }

  createFloatingParticles() {
    const count = 300;
    const geometry = new THREE.BufferGeometry();
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);

    for (let i = 0; i < count * 3; i += 3) {
      // Space dimensions
      positions[i] = (Math.random() - 0.5) * 40;
      positions[i + 1] = (Math.random() - 0.5) * 20;
      positions[i + 2] = (Math.random() - 0.5) * 40;

      // Color gradients (cyan to purple)
      const mix = Math.random();
      colors[i] = mix * 0.0;     // Red
      colors[i + 1] = 0.95;       // Green
      colors[i + 2] = 1.0;       // Blue
    }

    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    // Glow point material
    const material = new THREE.PointsMaterial({
      size: 0.12,
      vertexColors: true,
      transparent: true,
      opacity: 0.7,
      blending: THREE.AdditiveBlending
    });

    this.particleSystem = new THREE.Points(geometry, material);
    this.scene.add(this.particleSystem);
  }

  toggle(active) {
    this.isActive = active;
    if (active) {
      this.canvas.style.display = 'block';
      this.camera.position.set(0, 4, 12);
      this.camera.lookAt(0, 0, 0);
    } else {
      this.canvas.style.display = 'none';
    }
  }

  // Draw 2D Strokes in 3D Space
  syncStrokesTo3D(layers) {
    // Clear old lines
    while (this.drawingGroup.children.length > 0) {
      this.drawingGroup.remove(this.drawingGroup.children[0]);
    }

    layers.forEach(layer => {
      if (!layer.visible) return;
      
      layer.strokes.forEach(stroke => {
        if (stroke.points.length < 2) return;

        const material = new THREE.LineBasicMaterial({
          color: new THREE.Color(stroke.color),
          linewidth: 2, // basic line width (limited in some browsers, but works nicely)
        });

        const points = stroke.points.map((pt, idx) => {
          // Map 2D coordinates into 3D scene grid space
          const x = (pt.x - window.innerWidth / 2) / 60;
          const y = -(pt.y - window.innerHeight / 2) / 60;
          // Z depth computed by palm/landmark scaling (scale Z using media track coords)
          const z = (stroke.depths ? stroke.depths[idx] : 0) * -15; 
          return new THREE.Vector3(x, y, z);
        });

        const geometry = new THREE.BufferGeometry().setFromPoints(points);
        const line = new THREE.Line(geometry, material);
        this.drawingGroup.add(line);
      });
    });
  }

  // Rotates 3D workspace based on hand angles
  rotateScene(angleDelta) {
    if (!this.isActive) return;
    this.drawingGroup.rotation.y += angleDelta * 0.5;
    this.grid.rotation.y += angleDelta * 0.5;
  }

  resize() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }

  animate() {
    requestAnimationFrame(() => this.animate());

    if (!this.isActive) return;

    // Slow atmospheric orbit rotations
    if (this.particleSystem) {
      this.particleSystem.rotation.y += 0.0006;
    }

    // Auto rotate drawing group slightly if idle
    this.drawingGroup.rotation.y += 0.002;
    this.grid.rotation.y += 0.002;

    this.renderer.render(this.scene, this.camera);
  }
}
