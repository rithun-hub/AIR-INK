/* =========================================================================
   AIRINK OS - HUD, Sidebar Panels, Layers, and Event Router
   ========================================================================= */

import { Synth } from './audio.js';

export class UIController {
  constructor(canvasController, threeController) {
    this.canvasCtrl = canvasController;
    this.threeCtrl = threeController;

    // Elements
    this.sizeSlider = document.getElementById('brush-size');
    this.sizeLabel = document.getElementById('brush-size-val');
    this.glowSlider = document.getElementById('brush-glow');
    this.glowLabel = document.getElementById('brush-glow-val');
    
    this.physicsToggle = document.getElementById('physics-toggle');
    this.layerList = document.getElementById('layer-list');
    this.addLayerBtn = document.getElementById('add-layer-btn');
    
    this.colorDots = document.querySelectorAll('.color-dot');
    this.customColorPicker = document.getElementById('custom-color-picker');

    this.ocrResult = document.getElementById('ocr-text-result');

    this.init();
  }

  init() {
    // Initialize icons
    if (window.lucide) {
      window.lucide.createIcons();
    }

    // Brush Settings
    this.sizeSlider.addEventListener('input', (e) => {
      const val = e.target.value;
      this.sizeLabel.innerText = `${val}px`;
      this.canvasCtrl.brushSize = parseInt(val);
      Synth.playHover();
    });

    this.glowSlider.addEventListener('input', (e) => {
      const val = e.target.value;
      this.glowLabel.innerText = val;
      this.canvasCtrl.glowIntensity = parseFloat(val);
      Synth.playHover();
    });

    this.physicsToggle.addEventListener('change', (e) => {
      this.canvasCtrl.physicsEnabled = e.target.checked;
      Synth.playClick();
      this.showToast(`PHYSICS ENGINE: ${e.target.checked ? 'ENGAGED' : 'OFFLINE'}`);
    });

    // Brush Selector buttons
    const brushButtons = document.querySelectorAll('.brush-btn');
    brushButtons.forEach(btn => {
      btn.addEventListener('click', () => {
        brushButtons.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const brush = btn.dataset.brush;
        this.canvasCtrl.brushStyle = brush;
        Synth.playClick();
        this.showToast(`BRUSH ACTIVE: ${brush.toUpperCase()}`);
      });
    });

    // Color Selector swatches
    this.colorDots.forEach(dot => {
      dot.addEventListener('click', () => {
        this.colorDots.forEach(d => d.classList.remove('active'));
        dot.classList.add('active');
        const color = dot.dataset.color;
        this.canvasCtrl.currentColor = color;
        Synth.playClick();
      });
    });

    this.customColorPicker.addEventListener('input', (e) => {
      this.colorDots.forEach(d => d.classList.remove('active'));
      this.canvasCtrl.currentColor = e.target.value;
    });

    // Layer stack bindings
    this.addLayerBtn.addEventListener('click', () => {
      const newId = this.canvasCtrl.layers.length + 1;
      this.canvasCtrl.layers.push({
        id: newId,
        name: `Neural Layer ${newId}`,
        visible: true,
        locked: false,
        opacity: 1.0,
        strokes: []
      });
      this.canvasCtrl.activeLayerId = newId;
      Synth.playClick();
      this.renderLayers();
      this.showToast('NEW NEURAL LAYER DEPLOYED');
    });

    // Quick Toolbar Shortcuts
    document.getElementById('btn-undo').addEventListener('click', () => this.triggerAction('undo'));
    document.getElementById('btn-redo').addEventListener('click', () => this.triggerAction('redo'));
    
    // Toggle buttons
    this.setupToggleButton('btn-camera-brightness', true, 'CAMERA CLEAR MODE (HIGH BRIGHTNESS)', 'CAMERA DARK HOLOGRAM MODE');
    this.setupToggleButton('btn-multi-pen', true, 'DUAL HAND & MULTI-FINGER PEN ENGAGED', 'SINGLE FINGER PEN MODE');
    this.setupToggleButton('btn-grid', true, 'GRID ALIGNMENT ACTIVE', 'GRID OFFLINE');
    this.setupToggleButton('btn-3d', false, '3D HOLOGRAPH ENGAGED', '2D WORKSPACE');
    this.setupToggleButton('btn-mirror', false, 'MIRROR REVERSE ACTIVE', 'MIRROR STANDARD');

    document.getElementById('btn-screenshot').addEventListener('click', () => this.triggerAction('screenshot'));
    document.getElementById('btn-clear').addEventListener('click', () => this.triggerAction('clear'));
    document.getElementById('btn-save').addEventListener('click', () => this.triggerAction('save'));
    
    // Audio toggler
    const audioBtn = document.getElementById('btn-audio');
    audioBtn.addEventListener('click', () => {
      const isMuted = Synth.toggleMute();
      audioBtn.classList.toggle('active', isMuted);
      const icon = audioBtn.querySelector('i') || audioBtn.querySelector('svg');
      if (icon && window.lucide) {
        icon.setAttribute('data-lucide', isMuted ? 'volume-x' : 'volume-2');
        window.lucide.createIcons();
      }
      this.showToast(`AUDIO SYSTEM: ${isMuted ? 'SILENT' : 'ENABLED'}`);
    });

    // Initial render
    this.renderLayers();
  }

  setupToggleButton(id, startActive, activeText, inactiveText) {
    const btn = document.getElementById(id);
    if (!btn) return;
    if (startActive) btn.classList.add('active');
    
    btn.addEventListener('click', () => {
      btn.classList.toggle('active');
      const isActive = btn.classList.contains('active');
      Synth.playClick();
      this.showToast(isActive ? activeText : inactiveText);

      // Unique custom action triggers
      if (id === 'btn-camera-brightness') {
        const webcam = document.getElementById('webcam');
        if (webcam) {
          if (isActive) {
            webcam.classList.remove('dark-mode');
            webcam.style.opacity = '0.85';
          } else {
            webcam.classList.add('dark-mode');
            webcam.style.opacity = '0.25';
          }
        }
      } else if (id === 'btn-multi-pen') {
        if (window.app && window.app.gestureCtrl) {
          window.app.gestureCtrl.multiFingerMode = isActive;
        }
      } else if (id === 'btn-3d') {
        this.threeCtrl.syncStrokesTo3D(this.canvasCtrl.layers);
        this.threeCtrl.toggle(isActive);
        document.getElementById('drawing-canvas').style.display = isActive ? 'none' : 'block';
      } else if (id === 'btn-grid') {
        this.canvasCtrl.draw();
      } else if (id === 'btn-mirror') {
        // Toggle camera mirroring canvas element
        const stream = document.getElementById('webcam');
        if (stream) stream.style.transform = isActive ? 'scaleX(1)' : 'scaleX(-1)';
      }
    });
  }

  renderLayers() {
    this.layerList.innerHTML = '';
    
    // Render bottom layer at top of visual list or standard index reordering
    [...this.canvasCtrl.layers].reverse().forEach(layer => {
      const li = document.createElement('li');
      li.className = `layer-item ${layer.id === this.canvasCtrl.activeLayerId ? 'active' : ''}`;
      
      li.innerHTML = `
        <div class="layer-details">
          <i data-lucide="layers" style="width: 12px; height: 12px;"></i>
          <span>${layer.name}</span>
        </div>
        <div class="layer-actions">
          <button class="layer-action-btn eye-btn ${layer.visible ? 'active' : ''}" title="Visibility">
            <i data-lucide="${layer.visible ? 'eye' : 'eye-off'}"></i>
          </button>
          <button class="layer-action-btn lock-btn ${layer.locked ? 'active' : ''}" title="Lock Layer">
            <i data-lucide="${layer.locked ? 'lock' : 'unlock'}"></i>
          </button>
        </div>
      `;

      // Select active layer
      li.querySelector('.layer-details').addEventListener('click', () => {
        this.canvasCtrl.activeLayerId = layer.id;
        Synth.playClick();
        this.renderLayers();
      });

      // Visibility toggler
      li.querySelector('.eye-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        layer.visible = !layer.visible;
        Synth.playClick();
        this.canvasCtrl.draw();
        this.threeCtrl.syncStrokesTo3D(this.canvasCtrl.layers);
        this.renderLayers();
      });

      // Lock toggler
      li.querySelector('.lock-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        layer.locked = !layer.locked;
        Synth.playClick();
        this.renderLayers();
      });

      this.layerList.appendChild(li);
    });

    if (window.lucide) {
      window.lucide.createIcons();
    }
  }

  showToast(message) {
    const toast = document.getElementById('alert-toast');
    const toastMsg = document.getElementById('toast-message');
    if (!toast || !toastMsg) return;

    toastMsg.innerText = message;
    toast.classList.remove('hidden');
    
    // Auto hide after 2.5 seconds
    if (this.toastTimeout) clearTimeout(this.toastTimeout);
    this.toastTimeout = setTimeout(() => {
      toast.classList.add('hidden');
    }, 2500);
  }

  triggerAction(action, data) {
    if (action === 'undo') {
      const activeLayer = this.canvasCtrl.getActiveLayer();
      if (activeLayer && activeLayer.strokes.length > 0) {
        if (!activeLayer.locked) {
          // Keep popped item in history if implementing full undo/redo stack
          this.redoStack = this.redoStack || [];
          this.redoStack.push(activeLayer.strokes.pop());
          this.canvasCtrl.draw();
          this.threeCtrl.syncStrokesTo3D(this.canvasCtrl.layers);
          Synth.playClick();
          this.showToast('COMMAND UNDONE');
        }
      }
    } else if (action === 'redo') {
      const activeLayer = this.canvasCtrl.getActiveLayer();
      if (activeLayer && this.redoStack && this.redoStack.length > 0) {
        if (!activeLayer.locked) {
          activeLayer.strokes.push(this.redoStack.pop());
          this.canvasCtrl.draw();
          this.threeCtrl.syncStrokesTo3D(this.canvasCtrl.layers);
          Synth.playClick();
          this.showToast('COMMAND REDONE');
        }
      }
    } else if (action === 'clear') {
      Synth.playExplosion();
      this.canvasCtrl.clear();
      this.threeCtrl.syncStrokesTo3D(this.canvasCtrl.layers);
      this.showToast('NEURAL WORKSPACE CLEARED');
    } else if (action === 'screenshot') {
      this.takeScreenshot();
    } else if (action === 'save') {
      this.exportProjectJSON();
    } else if (action === 'erase_stroke') {
      this.canvasCtrl.eraseAt(data.x, data.y, data.radius || 40);
    } else if (action === 'drag_canvas') {
      // Pinch dragging and panning can be handled directly
      // we can do pan offset updates here if required
    }
  }

  updateOCRText(text) {
    if (!this.ocrResult) return;
    if (text) {
      this.ocrResult.innerText = text;
      this.ocrResult.classList.remove('ocr-placeholder');
    } else {
      this.ocrResult.innerText = 'Draw letters to begin recognition';
      this.ocrResult.classList.add('ocr-placeholder');
    }
  }

  takeScreenshot() {
    Synth.playClick();
    this.showToast('SCANNING WORKSPACE ARCHIVE...');
    
    // Flash overlay visual effect
    const flash = document.createElement('div');
    flash.style.position = 'fixed';
    flash.style.top = '0';
    flash.style.left = '0';
    flash.style.width = '100vw';
    flash.style.height = '100vh';
    flash.style.background = '#fff';
    flash.style.zIndex = '10000';
    flash.style.opacity = '0.9';
    document.body.appendChild(flash);

    setTimeout(() => {
      // Fade out flash
      let opacity = 0.9;
      const interval = setInterval(() => {
        opacity -= 0.1;
        flash.style.opacity = opacity;
        if (opacity <= 0) {
          clearInterval(interval);
          flash.remove();
        }
      }, 30);
    }, 100);

    // Save canvas capture
    setTimeout(() => {
      const link = document.createElement('a');
      link.download = `AIRINK_Capture_${Date.now()}.png`;
      link.href = this.canvasCtrl.canvas.toDataURL('image/png');
      link.click();
    }, 200);
  }

  exportProjectJSON() {
    Synth.playClick();
    const projectData = {
      version: '2.4.0',
      timestamp: Date.now(),
      layers: this.canvasCtrl.layers.map(l => ({
        name: l.name,
        visible: l.visible,
        locked: l.locked,
        opacity: l.opacity,
        strokes: l.strokes
      }))
    };

    const blob = new Blob([JSON.stringify(projectData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = `AIRINK_Workspace_${Date.now()}.json`;
    link.href = url;
    link.click();
    this.showToast('PROJECT CONFIG EXPORTED');
  }
}
