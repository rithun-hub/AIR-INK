/* =========================================================================
   AIRINK OS - High-Performance Canvas & Futuristic Brush Engine
   ========================================================================= */

import { Synth } from './audio.js';

export class CanvasController {
  constructor(canvasElement, minimapCanvasElement) {
    this.canvas = canvasElement;
    this.minimap = minimapCanvasElement;
    this.ctx = this.canvas.getContext('2d');
    this.mctx = this.minimap.getContext('2d');
    
    // Viewport transforms (Infinite Canvas)
    this.panOffset = { x: 0, y: 0 };
    this.zoom = 1.0;
    this.rotation = 0; // Workspace 2D rotation

    // Current brush parameters
    this.brushSize = 12;
    this.glowIntensity = 1.5;
    this.brushStyle = 'laser'; // 'laser', 'neon', 'fire', 'galaxy', 'lightning', 'rainbow', 'cyber', 'water'
    this.currentColor = '#00f3ff';
    this.physicsEnabled = false;

    // Layers stack
    this.layers = [
      { id: 1, name: 'Background Grid', visible: true, locked: false, opacity: 1.0, strokes: [] },
      { id: 2, name: 'Neural Canvas 1', visible: true, locked: false, opacity: 1.0, strokes: [] }
    ];
    this.activeLayerId = 2;

    // Drawing state (Multi-pen support for multi-finger and dual-hand air drawing)
    this.activeStrokes = new Map();
    this.particles = [];
    
    // Setup and listen
    this.resizeCanvas();
    window.addEventListener('resize', () => this.resizeCanvas());

    // Start physics animation tick
    this.animate();
  }

  get isDrawing() {
    return this.activeStrokes.size > 0;
  }

  resizeCanvas() {
    this.canvas.width = window.innerWidth;
    this.canvas.height = window.innerHeight;
    this.draw();
  }

  getActiveLayer() {
    return this.layers.find(l => l.id === this.activeLayerId);
  }

  startStroke(x, y, z = 0, penId = 'default') {
    const activeLayer = this.getActiveLayer();
    if (!activeLayer || activeLayer.locked || !activeLayer.visible) return;

    if (this.activeStrokes.has(penId)) return;

    // Map screen coordinates back through viewport transforms
    const worldPoint = this.screenToWorld(x, y);

    const stroke = {
      penId,
      points: [worldPoint],
      color: this.currentColor === 'rainbow' ? `hsl(${(Date.now() / 10) % 360}, 100%, 60%)` : this.currentColor,
      size: this.brushSize,
      glow: this.glowIntensity,
      style: this.brushStyle,
      depths: [z || 0]
    };
    
    this.activeStrokes.set(penId, stroke);
    activeLayer.strokes.push(stroke);
    Synth.startLaser();
  }

  drawStroke(x, y, z = 0, penId = 'default') {
    let stroke = this.activeStrokes.get(penId);
    if (!stroke) {
      this.startStroke(x, y, z, penId);
      stroke = this.activeStrokes.get(penId);
      if (!stroke) return;
    }
    
    const worldPoint = this.screenToWorld(x, y);
    const lastPoint = stroke.points[stroke.points.length - 1];
    
    // Low-threshold distance for high responsiveness in handwriting
    const dist = Math.hypot(worldPoint.x - lastPoint.x, worldPoint.y - lastPoint.y);
    if (dist < 1.0) return;

    stroke.points.push(worldPoint);
    stroke.depths.push(z || 0);

    // Audio velocity synthesis
    Synth.updateLaser(dist / 30);

    // Trigger brush-specific particle dynamics
    this.spawnBrushParticles(worldPoint.x, worldPoint.y, dist);

    this.draw();
  }

  endStroke(penId = null) {
    if (penId === null) {
      // End all active strokes
      this.activeStrokes.clear();
      Synth.stopLaser();
    } else {
      if (this.activeStrokes.has(penId)) {
        this.activeStrokes.delete(penId);
        if (this.activeStrokes.size === 0) {
          Synth.stopLaser();
        }
      }
    }
  }

  eraseAt(x, y, radius = 40) {
    const worldPoint = this.screenToWorld(x, y);
    let erasedAny = false;

    this.layers.forEach(layer => {
      if (layer.locked || !layer.visible) return;

      const remainingStrokes = [];
      layer.strokes.forEach(stroke => {
        const keptPoints = [];
        const keptDepths = [];
        
        stroke.points.forEach((pt, idx) => {
          const dist = Math.hypot(pt.x - worldPoint.x, pt.y - worldPoint.y);
          if (dist > radius) {
            keptPoints.push(pt);
            if (stroke.depths) keptDepths.push(stroke.depths[idx]);
          } else {
            erasedAny = true;
            // Spawn dissolve debris
            this.spawnDissolveParticles(pt.x, pt.y, stroke.color);
          }
        });

        // Reassemble strokes
        if (keptPoints.length > 1) {
          stroke.points = keptPoints;
          stroke.depths = keptDepths;
          remainingStrokes.push(stroke);
        }
      });
      layer.strokes = remainingStrokes;
    });

    if (erasedAny) {
      Synth.playErase();
      this.draw();
    }
  }

  spawnBrushParticles(x, y, velocity) {
    const count = Math.min(Math.floor(velocity * 0.5) + 1, 6);
    
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = Math.random() * 2 + 1;
      
      const p = {
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - (this.brushStyle === 'fire' ? 1.5 : 0),
        life: 1.0,
        decay: Math.random() * 0.04 + 0.02,
        color: this.currentColor === 'rainbow' ? `hsl(${Date.now() % 360}, 100%, 60%)` : this.currentColor,
        size: Math.random() * 3 + 2,
        style: this.brushStyle
      };

      this.particles.push(p);
    }
  }

  spawnDissolveParticles(x, y, color) {
    for (let i = 0; i < 3; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = Math.random() * 3 + 1;
      this.particles.push({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 1.0,
        decay: Math.random() * 0.08 + 0.05,
        color,
        size: Math.random() * 2.5 + 1.5,
        style: 'dissolve'
      });
    }
  }

  animate() {
    requestAnimationFrame(() => this.animate());
    
    // Physics particle updater
    if (this.particles.length > 0) {
      this.particles.forEach((p, idx) => {
        p.life -= p.decay;

        // Apply environment physics
        if (this.physicsEnabled) {
          p.vy += 0.06; // gravity
          p.vx += Math.sin(Date.now() / 200 + p.x) * 0.02; // wind
        }

        p.x += p.vx;
        p.y += p.vy;

        if (p.life <= 0) {
          this.particles.splice(idx, 1);
        }
      });
      this.draw();
    }
  }

  draw() {
    // Clear screen
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    // Apply main viewport transformations (Infinite Zoom/Pan/Rotation)
    this.ctx.save();
    this.ctx.translate(this.canvas.width / 2, this.canvas.height / 2);
    this.ctx.rotate(this.rotation);
    this.ctx.scale(this.zoom, this.zoom);
    this.ctx.translate(-this.canvas.width / 2 + this.panOffset.x, -this.canvas.height / 2 + this.panOffset.y);

    // 1. Draw Grid Overlay
    this.drawHolographicGrid();

    // 2. Draw Stroke Layers (lowest index rendered first)
    this.layers.forEach(layer => {
      if (!layer.visible) return;
      this.ctx.globalAlpha = layer.opacity;
      
      layer.strokes.forEach(stroke => {
        this.renderStrokeCurve(stroke);
      });
    });

    this.ctx.globalAlpha = 1.0;

    // 3. Draw Active Particles
    this.renderParticles();

    this.ctx.restore();

    // Update mini radar scanner map
    this.renderMinimap();
  }

  renderStrokeCurve(stroke) {
    if (stroke.points.length < 2) return;
    
    const pts = stroke.points;
    this.ctx.strokeStyle = stroke.color;
    this.ctx.lineWidth = stroke.size;
    this.ctx.lineCap = 'round';
    this.ctx.lineJoin = 'round';

    // Glow effect
    this.ctx.shadowBlur = stroke.glow * 8;
    this.ctx.shadowColor = stroke.color;

    // Brush Styles Renderer
    if (stroke.style === 'neon') {
      // Inner glowing core
      this.ctx.lineWidth = stroke.size;
      this.ctx.strokeStyle = stroke.color;
      this.drawSplinePath(pts);

      this.ctx.shadowBlur = 0;
      this.ctx.lineWidth = stroke.size * 0.35;
      this.ctx.strokeStyle = '#ffffff';
      this.drawSplinePath(pts);
    } else if (stroke.style === 'lightning') {
      this.ctx.lineWidth = stroke.size * 0.4;
      this.drawJaggedPath(pts, stroke.color);
    } else {
      // Normal Spline Laser Path
      this.drawSplinePath(pts);
    }

    // Reset Glow
    this.ctx.shadowBlur = 0;
  }

  drawSplinePath(pts) {
    this.ctx.beginPath();
    this.ctx.moveTo(pts[0].x, pts[0].y);

    if (pts.length === 2) {
      this.ctx.lineTo(pts[1].x, pts[1].y);
      this.ctx.stroke();
      return;
    }

    // Smooth Bezier Curve Fitting
    let i;
    for (i = 1; i < pts.length - 2; i++) {
      const xc = (pts[i].x + pts[i + 1].x) / 2;
      const yc = (pts[i].y + pts[i + 1].y) / 2;
      this.ctx.quadraticCurveTo(pts[i].x, pts[i].y, xc, yc);
    }
    // Curve through the last two points
    this.ctx.quadraticCurveTo(pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y);
    this.ctx.stroke();
  }

  drawJaggedPath(pts, color) {
    this.ctx.beginPath();
    this.ctx.moveTo(pts[0].x, pts[0].y);
    
    for (let i = 1; i < pts.length; i++) {
      const p1 = pts[i - 1];
      const p2 = pts[i];
      const midX = (p1.x + p2.x) / 2;
      const midY = (p1.y + p2.y) / 2;
      
      // Add electrical sparks offset
      const offsetRange = 8;
      const ox = (Math.random() - 0.5) * offsetRange;
      const oy = (Math.random() - 0.5) * offsetRange;

      this.ctx.lineTo(midX + ox, midY + oy);
      this.ctx.lineTo(p2.x, p2.y);
    }
    this.ctx.stroke();
  }

  renderParticles() {
    this.particles.forEach(p => {
      this.ctx.save();
      this.ctx.globalAlpha = p.life;
      this.ctx.shadowBlur = 8;
      this.ctx.shadowColor = p.color;
      this.ctx.fillStyle = p.color;

      this.ctx.beginPath();
      if (p.style === 'galaxy') {
        // Draw cross star particles
        const size = p.size * 1.5;
        this.ctx.rect(p.x - size/2, p.y - 1, size, 2);
        this.ctx.rect(p.x - 1, p.y - size/2, 2, size);
      } else {
        // Round sparks
        this.ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      }
      this.ctx.fill();
      this.ctx.restore();
    });
  }

  drawHolographicGrid() {
    const gridEl = document.getElementById('btn-grid');
    const isGridOn = gridEl ? gridEl.classList.contains('active') : false;
    if (!isGridOn) return;

    this.ctx.strokeStyle = 'rgba(0, 243, 255, 0.05)';
    this.ctx.lineWidth = 1;
    const gridSize = 60;
    const w = this.canvas.width * 2;
    const h = this.canvas.height * 2;
    
    this.ctx.beginPath();
    // Vertical grid lines
    for (let x = -w; x < w; x += gridSize) {
      this.ctx.moveTo(x, -h);
      this.ctx.lineTo(x, h);
    }
    // Horizontal lines
    for (let y = -h; y < h; y += gridSize) {
      this.ctx.moveTo(-w, y);
      this.ctx.lineTo(w, y);
    }
    this.ctx.stroke();

    // Center origin reticle
    this.ctx.strokeStyle = 'rgba(0, 243, 255, 0.2)';
    this.ctx.beginPath();
    this.ctx.arc(0, 0, 15, 0, Math.PI * 2);
    this.ctx.moveTo(-30, 0); this.ctx.lineTo(30, 0);
    this.ctx.moveTo(0, -30); this.ctx.lineTo(0, 30);
    this.ctx.stroke();
  }

  renderMinimap() {
    this.mctx.fillStyle = '#010103';
    this.mctx.fillRect(0, 0, this.minimap.width, this.minimap.height);

    // Render scaled down active layer strokes
    const activeLayer = this.getActiveLayer();
    if (!activeLayer) return;

    this.mctx.save();
    // Center minimap coordinate
    this.mctx.translate(this.minimap.width / 2, this.minimap.height / 2);
    this.mctx.scale(0.08, 0.08); // Scale down 

    activeLayer.strokes.forEach(stroke => {
      if (stroke.points.length < 2) return;
      this.mctx.strokeStyle = stroke.color;
      this.mctx.lineWidth = stroke.size * 2;
      this.mctx.lineCap = 'round';
      
      this.mctx.beginPath();
      this.mctx.moveTo(stroke.points[0].x, stroke.points[0].y);
      for (let i = 1; i < stroke.points.length; i++) {
        this.mctx.lineTo(stroke.points[i].x, stroke.points[i].y);
      }
      this.mctx.stroke();
    });

    this.mctx.restore();
  }

  // Projection coordinate system mappers
  screenToWorld(sx, sy) {
    // Inverse matrix computation
    const cx = this.canvas.width / 2;
    const cy = this.canvas.height / 2;
    
    // Translate out of rotation center
    let wx = sx - cx;
    let wy = sy - cy;

    // Rotate
    const cos = Math.cos(-this.rotation);
    const sin = Math.sin(-this.rotation);
    const rx = wx * cos - wy * sin;
    const ry = wx * sin + wy * cos;

    // Scale & shift back to pan origin
    return {
      x: rx / this.zoom + cx - this.panOffset.x,
      y: ry / this.zoom + cy - this.panOffset.y
    };
  }

  pan(dx, dy) {
    this.panOffset.x += dx;
    this.panOffset.y += dy;
    this.draw();
  }

  setZoom(factor) {
    this.zoom = Math.max(0.1, Math.min(this.zoom * factor, 8.0));
    this.draw();
  }

  clear() {
    this.layers.forEach(layer => {
      if (!layer.locked) {
        layer.strokes = [];
      }
    });
    this.particles = [];
    this.draw();
  }
}
