/* =========================================================================
   AIRINK - Main Entry and Neural Startup Sequence
   ========================================================================= */

import { gsap } from 'gsap';
import { Synth } from './js/audio.js';
import { GestureController } from './js/gestures.js';
import { CanvasController } from './js/canvas.js';
import { ThreeSceneController } from './js/three-scene.js';
import { AIProcessor } from './js/ai.js';
import { UIController } from './js/ui.js';
import './style.css'; // Bundle stylesheet

class AirInkApp {
  constructor() {
    this.gestureCtrl = null;
    this.canvasCtrl = null;
    this.threeCtrl = null;
    this.aiProc = null;
    this.uiCtrl = null;
    this.fpsLastTime = performance.now();
    this.fpsFrames = 0;
  }

  init() {
    // Start cinematic sequence
    this.playCinematicSequence();
  }

  playCinematicSequence() {
    const brand = document.querySelector('#intro-brand h1');
    const subtitle = document.querySelector('#intro-brand .subtitle');
    const prompt = document.getElementById('intro-prompt');
    const ring = document.getElementById('intro-ring');

    // 1. Play startup digital sound synth
    window.addEventListener('click', () => Synth.playStartup(), { once: true });
    window.addEventListener('touchstart', () => Synth.playStartup(), { once: true });

    // GSAP cinematic reveal
    const tl = gsap.timeline({
      onComplete: () => this.bootUpWorkspace()
    });

    tl.fromTo(ring, { scale: 0.1, opacity: 0 }, { scale: 1.0, opacity: 1, duration: 1.5, ease: "power4.out" });
    tl.fromTo(brand, { y: 30, opacity: 0 }, { y: 0, opacity: 1, duration: 1.2, ease: "back.out(1.7)" }, "-=0.6");
    tl.fromTo(subtitle, { opacity: 0 }, { opacity: 1, duration: 0.8 }, "-=0.3");
    tl.fromTo(prompt, { opacity: 0 }, { opacity: 0.8, duration: 0.5 }, "-=0.2");
    
    // Simulate loader processing
    tl.to(prompt, { textContent: "LOADING GEOMETRIC AI...", duration: 0.6 }, "+=0.3");
    tl.to(prompt, { textContent: "CALIBRATING HOLOGRAPHS...", duration: 0.6 }, "+=0.2");
    tl.to(prompt, { textContent: "READY FOR UPLINK", duration: 0.4 }, "+=0.1");

    // Exit transition
    tl.to('#intro-screen', {
      clipPath: 'polygon(0% 0%, 100% 0%, 100% 0%, 0% 0%)',
      duration: 1.0,
      ease: "power4.inOut"
    }, "+=0.3");
  }

  async bootUpWorkspace() {
    // 1. Core Canvas and Three.js setups
    const webglCanvas = document.getElementById('webgl-canvas');
    const drawingCanvas = document.getElementById('drawing-canvas');
    const minimapCanvas = document.getElementById('minimap-canvas');
    const hudCanvas = document.getElementById('hud-canvas');
    const video = document.getElementById('webcam');

    this.threeCtrl = new ThreeSceneController(webglCanvas);
    this.canvasCtrl = new CanvasController(drawingCanvas, minimapCanvas);
    this.aiProc = new AIProcessor();
    this.uiCtrl = new UIController(this.canvasCtrl, this.threeCtrl);

    // 2. Gesture engine
    this.gestureCtrl = new GestureController(video, hudCanvas);

    // Wire up events
    this.gestureCtrl.onDrawStroke = (x, y, z, penId = 'default') => {
      this.canvasCtrl.drawStroke(x, y, z, penId);
    };

    this.gestureCtrl.onDrawingEnd = (penId = null) => {
      // Run AI enhancements on end of stroke
      const activeLayer = this.canvasCtrl.getActiveLayer();
      if (activeLayer && this.canvasCtrl.isDrawing) {
        const lastStroke = activeLayer.strokes[activeLayer.strokes.length - 1];
        if (lastStroke && lastStroke.points.length > 5) {
          // Check Shape fitting
          const shape = this.aiProc.detectAndConvertShape(lastStroke);
          if (shape) {
            lastStroke.points = shape.points;
            this.uiCtrl.showToast(`AI ALIGNED: ${shape.type.toUpperCase()}`);
          }

          // Check OCR Character Fitting
          const char = this.aiProc.recognizeWriting(lastStroke);
          if (char) {
            this.uiCtrl.updateOCRText(char);
            this.uiCtrl.showToast(`AI READ: "${char}"`);
          }
        }
      }

      this.canvasCtrl.endStroke(penId);
      // Sync layers data to 3D grid line objects
      this.threeCtrl.syncStrokesTo3D(this.canvasCtrl.layers);
    };

    this.gestureCtrl.onAction = (action, data) => {
      this.uiCtrl.triggerAction(action, data);
    };

    this.gestureCtrl.onPanZoom = (data) => {
      if (data.type === 'zoom_rotate') {
        this.canvasCtrl.setZoom(data.zoomFactor);
        this.threeCtrl.rotateScene(data.angleDelta);
      }
    };

    // Begin Camera and AI Hand loops
    try {
      this.uiCtrl.showToast("CONNECTING TO CAMERA INTERFACE...");
      await this.gestureCtrl.start();
      this.uiCtrl.showToast("NEURAL HAND TRACKING ENGAGED");
      
      // Start FPS counter
      this.runFPSTick();
    } catch (err) {
      console.error("Uplink failed", err);
      this.uiCtrl.showToast("CAMERA ACCESS REFUSED. HUD OFFLINE.");
    }
  }

  runFPSTick() {
    const loop = () => {
      requestAnimationFrame(loop);
      
      const now = performance.now();
      this.fpsFrames++;
      
      if (now >= this.fpsLastTime + 1000) {
        const fps = Math.round((this.fpsFrames * 1000) / (now - this.fpsLastTime));
        document.getElementById('fps-counter').innerText = fps;
        
        this.fpsFrames = 0;
        this.fpsLastTime = now;
      }
    };
    requestAnimationFrame(loop);
  }
}

// Instantiate and start
const app = new AirInkApp();
window.app = app;
window.addEventListener('DOMContentLoaded', () => app.init());
