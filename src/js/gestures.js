/* =========================================================================
   AIRINK OS - AI Hand Tracking and Gesture Recognition
   ========================================================================= */

import { Synth } from './audio.js';

export class GestureController {
  constructor(videoElement, hudCanvasElement) {
    this.video = videoElement;
    this.canvas = hudCanvasElement;
    this.ctx = this.canvas.getContext('2d');
    this.hands = null;
    this.handsData = []; // holds latest MediaPipe predictions
    this.activeGestures = { left: 'none', right: 'none' };
    this.smoothedPositions = { left: null, right: null };
    this.isCalibrating = false;
    
    // Clear canvas trigger tracker
    this.clearAccumulator = 0;
    this.clearTriggerTime = 2000; // 2 seconds

    // Low-latency exponential smoothing factor (0.65 for fast responsive handwriting)
    this.smoothingAlpha = 0.65;
    this.multiFingerMode = true; // Toggle for multi-finger / dual hand drawing

    // Callback listeners
    this.onGestureChange = null;
    this.onDrawStroke = null; // (x, y, z, penId)
    this.onDrawingEnd = null; // (penId)
    this.onAction = null; // general actions like screenshot, clear, save, undo, redo
    this.onPanZoom = null; // zoom, rotate, pan
    this.activePenIds = new Set();
  }

  async start() {
    this.resizeCanvas();
    window.addEventListener('resize', () => this.resizeCanvas());

    // Initialize MediaPipe Hands
    this.hands = new Hands({
      locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`
    });

    this.hands.setOptions({
      maxNumHands: 2,
      modelComplexity: 1,
      minDetectionConfidence: 0.65,
      minTrackingConfidence: 0.65
    });

    this.hands.onResults((results) => this.processHands(results));

    // Start camera stream with HD resolution
    const camera = new Camera(this.video, {
      onFrame: async () => {
        await this.hands.send({ image: this.video });
      },
      width: 1280,
      height: 720
    });
    
    await camera.start();
  }

  resizeCanvas() {
    this.canvas.width = window.innerWidth;
    this.canvas.height = window.innerHeight;
  }

  processHands(results) {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.handsData = [];

    if (!results.multiHandLandmarks || results.multiHandLandmarks.length === 0) {
      this.updateHandsCount(0);
      if (this.activeGestures.right !== 'none' || this.activeGestures.left !== 'none') {
        this.activeGestures = { left: 'none', right: 'none' };
        if (this.onGestureChange) this.onGestureChange(this.activeGestures);
        if (this.onDrawingEnd) this.onDrawingEnd(null);
        this.activePenIds.clear();
      }
      return;
    }

    this.updateHandsCount(results.multiHandLandmarks.length);

    // Parse each hand
    results.multiHandLandmarks.forEach((landmarks, index) => {
      const classification = results.multiHandedness[index];
      const label = classification.label.toLowerCase(); // 'left' or 'right'
      
      const smoothedLandmarks = this.smoothLandmarks(label + '_' + index, landmarks);
      const gesture = this.detectGesture(smoothedLandmarks, label);

      this.handsData.push({
        label,
        handIndex: index,
        landmarks: smoothedLandmarks,
        gesture
      });

      // Render holographic skeleton
      this.drawHolographicHand(smoothedLandmarks, gesture, label);
    });

    this.handleMultiHandGestures();
  }

  updateHandsCount(count) {
    const el = document.getElementById('hands-counter');
    if (el) el.innerText = count;
  }

  // Double Exponential Jitter Reduction Filter
  smoothLandmarks(key, landmarks) {
    if (!this.smoothedPositions[key]) {
      this.smoothedPositions[key] = landmarks.map(p => ({ x: p.x, y: p.y, z: p.z }));
      return landmarks;
    }

    const prev = this.smoothedPositions[key];
    const smoothed = landmarks.map((curr, i) => {
      const px = prev[i].x;
      const py = prev[i].y;
      const pz = prev[i].z;
      
      const sx = px + this.smoothingAlpha * (curr.x - px);
      const sy = py + this.smoothingAlpha * (curr.y - py);
      const sz = pz + this.smoothingAlpha * (curr.z - pz);

      prev[i] = { x: sx, y: sy, z: sz };
      return prev[i];
    });

    return smoothed;
  }

  detectGesture(lm, label) {
    // Check extended fingers
    const isIndexUp = lm[8].y < lm[6].y - 0.015;
    const isMiddleUp = lm[12].y < lm[10].y - 0.015;
    const isRingUp = lm[16].y < lm[14].y - 0.015;
    const isPinkyUp = lm[20].y < lm[18].y - 0.015;
    const isThumbUp = lm[4].y < lm[2].y - 0.015;

    const thumbIndexTipDist = this.getDistance(lm[4], lm[8]);
    const indexMiddleTipDist = this.getDistance(lm[8], lm[12]);

    const allFingersUp = isIndexUp && isMiddleUp && isRingUp && isPinkyUp;
    const allFingersDown = !isIndexUp && !isMiddleUp && !isRingUp && !isPinkyUp;

    // 1. Clear Palm (All fingers up + spread thumb)
    if (allFingersUp && thumbIndexTipDist > 0.08) {
      return 'clear_palm';
    }

    // 2. Closed Fist / Undo
    if (allFingersDown) {
      return 'fist';
    }

    // 3. Thumbs Up / Redo
    if (isThumbUp && allFingersDown) {
      return 'thumbs_up';
    }

    // 4. OK Gesture / Save
    if (thumbIndexTipDist < 0.03 && isMiddleUp && isRingUp && isPinkyUp) {
      return 'save_ok';
    }

    // 5. Peace Sign / Screenshot
    if (isIndexUp && isMiddleUp && !isRingUp && !isPinkyUp && indexMiddleTipDist > 0.04) {
      return 'screenshot_peace';
    }

    // 6. Air Eraser / Rubbing Eraser (Index and Middle extended & close, or 3+ fingers extended)
    if ((isIndexUp && isMiddleUp && !isRingUp && indexMiddleTipDist < 0.025) || (isIndexUp && isMiddleUp && isRingUp && !isPinkyUp)) {
      return 'eraser';
    }

    // 7. Pinch
    if (thumbIndexTipDist < 0.035 && !isMiddleUp && !isRingUp && !isPinkyUp) {
      return 'pinch';
    }

    // 8. Draw Mode (Index extended, or any finger pointing up)
    if (isIndexUp || isMiddleUp || isRingUp || isPinkyUp) {
      return 'draw';
    }

    return 'none';
  }

  handleMultiHandGestures() {
    if (this.handsData.length === 0) return;

    const currentPenIds = new Set();

    // Process ALL hands (Dual hand support)
    this.handsData.forEach(hand => {
      const gesture = hand.gesture;
      const lm = hand.landmarks;
      const handTag = `${hand.label}_${hand.handIndex}`;

      // Check extended finger tips for multi-finger pen drawing
      const fingerTips = [
        { id: 'index', idx: 8, isUp: lm[8].y < lm[6].y - 0.015 },
        { id: 'middle', idx: 12, isUp: lm[12].y < lm[10].y - 0.015 },
        { id: 'ring', idx: 16, isUp: lm[16].y < lm[14].y - 0.015 },
        { id: 'pinky', idx: 20, isUp: lm[20].y < lm[18].y - 0.015 }
      ];

      if (gesture === 'draw') {
        fingerTips.forEach(ft => {
          // In single-finger pen mode, only index tip draws. In multi-finger mode, all extended fingers draw!
          if (ft.isUp && (this.multiFingerMode || ft.id === 'index')) {
            const penId = `${handTag}_${ft.id}`;
            currentPenIds.add(penId);
            const pt = this.denormalize(lm[ft.idx]);
            if (this.onDrawStroke) {
              this.onDrawStroke(pt.x, pt.y, lm[ft.idx].z, penId);
            }
          }
        });
      } else if (gesture === 'eraser') {
        // Continuous rubbing erase at all active finger tips & palm center
        fingerTips.forEach(ft => {
          if (ft.isUp) {
            const pt = this.denormalize(lm[ft.idx]);
            if (this.onAction) this.onAction('erase_stroke', { x: pt.x, y: pt.y, radius: 45 });
          }
        });
        const palmCenter = this.denormalize(lm[9]);
        if (this.onAction) this.onAction('erase_stroke', { x: palmCenter.x, y: palmCenter.y, radius: 60 });
      } else if (gesture === 'pinch') {
        const pt = this.denormalize(lm[8]);
        if (this.onAction) this.onAction('drag_canvas', { x: pt.x, y: pt.y });
      }

      // One-time gesture trigger events
      const prevG = this.activeGestures[handTag];
      if (gesture !== prevG) {
        if (gesture === 'fist') {
          if (this.onAction) this.onAction('undo');
        } else if (gesture === 'thumbs_up') {
          if (this.onAction) this.onAction('redo');
        } else if (gesture === 'screenshot_peace') {
          if (this.onAction) this.onAction('screenshot');
        } else if (gesture === 'save_ok') {
          if (this.onAction) this.onAction('save');
        }
      }
      this.activeGestures[handTag] = gesture;
    });

    // Check finished strokes (fingers lifted / curled)
    this.activePenIds.forEach(penId => {
      if (!currentPenIds.has(penId)) {
        if (this.onDrawingEnd) this.onDrawingEnd(penId);
      }
    });
    this.activePenIds = currentPenIds;

    // Check clear palm timer
    const clearingHand = this.handsData.find(h => h.gesture === 'clear_palm');
    if (clearingHand) {
      this.clearAccumulator += 33;
      if (this.clearAccumulator >= this.clearTriggerTime) {
        this.clearAccumulator = 0;
        if (this.onAction) this.onAction('clear');
      } else {
        const wrist = this.denormalize(clearingHand.landmarks[0]);
        this.drawProgressCircle(wrist.x, wrist.y, this.clearAccumulator / this.clearTriggerTime);
      }
    } else {
      this.clearAccumulator = 0;
    }

    // Update HUD gesture label
    const activeG = this.handsData[0] ? this.handsData[0].gesture : 'none';
    this.updateHUDGestureName(activeG);
  }

  updateHUDGestureName(gesture) {
    const el = document.getElementById('gesture-name');
    if (!el) return;

    const names = {
      'draw': 'DRAW (INDEX UP)',
      'eraser': 'AIR ERASER',
      'pinch': 'PINCH (SELECT/MOVE)',
      'fist': 'UNDO (CLOSED FIST)',
      'thumbs_up': 'REDO (THUMBS UP)',
      'screenshot_peace': 'SCREENSHOT (PEACE)',
      'save_ok': 'SAVE PROJECT (OK)',
      'clear_palm': 'CLEAR CANVAS (PALMS UP)',
      'pan_drag': 'PAN WORKSPACE',
      'none': 'NEUTRAL HOLOGRAPH'
    };

    el.innerText = names[gesture] || 'NEUTRAL HOLOGRAPH';
  }

  getDistance(p1, p2) {
    return Math.sqrt(Math.pow(p1.x - p2.x, 2) + Math.pow(p1.y - p2.y, 2));
  }

  denormalize(p) {
    // Screen mirroring is done via CSS, coordinates need to be mapped accordingly
    return {
      x: (1 - p.x) * this.canvas.width,
      y: p.y * this.canvas.height
    };
  }

  drawHolographicHand(landmarks, gesture, label) {
    const color = label === 'right' ? '#00f3ff' : '#d946ef';
    this.ctx.strokeStyle = color;
    this.ctx.lineWidth = 1.5;
    this.ctx.shadowBlur = 10;
    this.ctx.shadowColor = color;

    // Draw connecting skeleton lines
    const connections = [
      [0, 1], [1, 2], [2, 3], [3, 4], // Thumb
      [0, 5], [5, 6], [6, 7], [7, 8], // Index
      [5, 9], [9, 10], [10, 11], [11, 12], // Middle
      [9, 13], [13, 14], [14, 15], [15, 16], // Ring
      [13, 17], [17, 18], [18, 19], [19, 20], [0, 17] // Pinky & Palm
    ];

    connections.forEach(([p1, p2]) => {
      const pt1 = this.denormalize(landmarks[p1]);
      const pt2 = this.denormalize(landmarks[p2]);
      this.ctx.beginPath();
      this.ctx.moveTo(pt1.x, pt1.y);
      this.ctx.lineTo(pt2.x, pt2.y);
      this.ctx.stroke();
    });

    // Draw glow dots at landmarks
    landmarks.forEach((p, idx) => {
      const pt = this.denormalize(p);
      this.ctx.fillStyle = idx === 8 ? '#fff' : color;
      this.ctx.beginPath();
      // Fingertips have larger glowing rings
      const radius = [4, 8, 12, 16, 20].includes(idx) ? 5 : 3.5;
      this.ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
      this.ctx.fill();

      if (idx === 8 && gesture === 'draw') {
        // Sparkle ring around drawing pointer
        this.ctx.strokeStyle = '#fff';
        this.ctx.beginPath();
        this.ctx.arc(pt.x, pt.y, 10, 0, Math.PI * 2);
        this.ctx.stroke();
      }
    });

    // Reset shadow
    this.ctx.shadowBlur = 0;
  }

  drawProgressCircle(x, y, progress) {
    this.ctx.strokeStyle = '#00f3ff';
    this.ctx.lineWidth = 4;
    this.ctx.shadowBlur = 15;
    this.ctx.shadowColor = '#00f3ff';

    this.ctx.beginPath();
    this.ctx.arc(x, y - 40, 24, 0, Math.PI * 2);
    this.ctx.strokeStyle = 'rgba(0, 243, 255, 0.2)';
    this.ctx.stroke();

    this.ctx.beginPath();
    this.ctx.arc(x, y - 40, 24, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
    this.ctx.strokeStyle = '#00f3ff';
    this.ctx.stroke();

    this.ctx.fillStyle = '#fff';
    this.ctx.font = "bold 9px 'Orbitron'";
    this.ctx.textAlign = 'center';
    this.ctx.fillText("CLEARING", x, y - 37);

    this.ctx.shadowBlur = 0;
  }
}
