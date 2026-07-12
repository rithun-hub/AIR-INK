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

    // Double exponential smoothing factor
    this.smoothingAlpha = 0.35; 

    // Callback listeners
    this.onGestureChange = null;
    this.onDrawStroke = null;
    this.onDrawingEnd = null;
    this.onAction = null; // general actions like screenshot, clear, save, undo, redo
    this.onPanZoom = null; // zoom, rotate, pan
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
      minDetectionConfidence: 0.75,
      minTrackingConfidence: 0.75
    });

    this.hands.onResults((results) => this.processHands(results));

    // Start camera stream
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
        if (this.onDrawingEnd) this.onDrawingEnd();
      }
      return;
    }

    this.updateHandsCount(results.multiHandLandmarks.length);

    // Parse each hand
    results.multiHandLandmarks.forEach((landmarks, index) => {
      const classification = results.multiHandedness[index];
      // Since video is mirrored, MediaPipe labels left/right opposite or we adjust
      const label = classification.label.toLowerCase(); // 'left' or 'right'
      
      const smoothedLandmarks = this.smoothLandmarks(label, landmarks);
      const gesture = this.detectGesture(smoothedLandmarks, label);

      this.handsData.push({
        label,
        landmarks: smoothedLandmarks,
        gesture
      });

      // Render futuristic holographic skeleton
      this.drawHolographicHand(smoothedLandmarks, gesture, label);
    });

    this.handleMultiHandGestures();
  }

  updateHandsCount(count) {
    const el = document.getElementById('hands-counter');
    if (el) el.innerText = count;
  }

  // Double Exponential Jitter Reduction Filter
  smoothLandmarks(label, landmarks) {
    if (!this.smoothedPositions[label]) {
      this.smoothedPositions[label] = landmarks.map(p => ({ x: p.x, y: p.y, z: p.z }));
      return landmarks;
    }

    const prev = this.smoothedPositions[label];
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
    // Determine which fingers are extended
    // y-coordinates are 0 at top and 1 at bottom, so lower y means higher on screen
    const isIndexUp = lm[8].y < lm[6].y - 0.02;
    const isMiddleUp = lm[12].y < lm[10].y - 0.02;
    const isRingUp = lm[16].y < lm[14].y - 0.02;
    const isPinkyUp = lm[20].y < lm[18].y - 0.02;

    // Thumb extended check
    const thumbIndexDistance = this.getDistance(lm[4], lm[5]);
    const isThumbUp = lm[4].y < lm[2].y - 0.02;

    // Distances between key tips
    const thumbIndexTipDist = this.getDistance(lm[4], lm[8]);
    const indexMiddleTipDist = this.getDistance(lm[8], lm[12]);

    // Gestures Recognition Rules
    
    // 1. Palms Up / Clear (All fingers extended, palm facing forward roughly)
    const allFingersUp = isIndexUp && isMiddleUp && isRingUp && isPinkyUp;
    if (allFingersUp && thumbIndexTipDist > 0.08) {
      return 'clear_palm';
    }

    // 2. Closed Fist / Undo (All fingers down/curled)
    const allFingersDown = !isIndexUp && !isMiddleUp && !isRingUp && !isPinkyUp;
    if (allFingersDown) {
      return 'fist';
    }

    // 3. Thumbs Up / Redo (Thumb up, all other fingers down)
    if (isThumbUp && allFingersDown) {
      return 'thumbs_up';
    }

    // 4. OK Gesture / Save (Thumb & Index tips touch, Middle/Ring/Pinky extended)
    if (thumbIndexTipDist < 0.03 && isMiddleUp && isRingUp && isPinkyUp) {
      return 'save_ok';
    }

    // 5. Peace Sign / Screenshot (Index & Middle extended & separated, others down)
    if (isIndexUp && isMiddleUp && !isRingUp && !isPinkyUp && indexMiddleTipDist > 0.04) {
      return 'screenshot_peace';
    }

    // 6. Air Eraser (Index and Middle extended and touching)
    if (isIndexUp && isMiddleUp && !isRingUp && !isPinkyUp && indexMiddleTipDist < 0.025) {
      return 'eraser';
    }

    // 7. Pinch (Thumb & Index tips touch, others closed)
    if (thumbIndexTipDist < 0.035 && !isMiddleUp && !isRingUp && !isPinkyUp) {
      return 'pinch';
    }

    // 8. Pan (Index and Middle fingers parallel and extended together, others closed)
    if (isIndexUp && isMiddleUp && !isRingUp && !isPinkyUp && indexMiddleTipDist < 0.03) {
      // Differs from eraser by indexMiddleTipDist slightly, but can map to pan or erase depending on modes
      return 'pan_drag';
    }

    // 9. Draw (Only Index finger is extended upward)
    if (isIndexUp && !isMiddleUp && !isRingUp && !isPinkyUp) {
      return 'draw';
    }

    return 'none';
  }

  handleMultiHandGestures() {
    if (this.handsData.length === 0) return;

    let rightHand = this.handsData.find(h => h.label === 'right');
    let leftHand = this.handsData.find(h => h.label === 'left');

    // Default fallback if left/right identification isn't fully accurate
    if (!rightHand && this.handsData.length === 1) rightHand = this.handsData[0];
    if (!leftHand && this.handsData.length === 2) {
      leftHand = this.handsData.find(h => h !== rightHand);
    }

    const currentLeftGesture = leftHand ? leftHand.gesture : 'none';
    const currentRightGesture = rightHand ? rightHand.gesture : 'none';

    // Broadcast gesture name changes to HUD
    const mainGesture = rightHand ? rightHand.gesture : (leftHand ? leftHand.gesture : 'none');
    this.updateHUDGestureName(mainGesture);

    // Call gesture listeners if changed
    if (currentLeftGesture !== this.activeGestures.left || currentRightGesture !== this.activeGestures.right) {
      this.activeGestures = { left: currentLeftGesture, right: currentRightGesture };
      if (this.onGestureChange) this.onGestureChange(this.activeGestures);
    }

    // Dual-hand zooms/rotations
    if (rightHand && leftHand && rightHand.gesture === 'pinch' && leftHand.gesture === 'pinch') {
      const rightPinch = rightHand.landmarks[8];
      const leftPinch = leftHand.landmarks[8];

      const currentDistance = this.getDistance(rightPinch, leftPinch);
      const currentAngle = Math.atan2(rightPinch.y - leftPinch.y, rightPinch.x - leftPinch.x);

      if (this.prevTwoHandDist !== undefined) {
        const distDiff = currentDistance - this.prevTwoHandDist;
        const angleDiff = currentAngle - this.prevTwoHandAngle;

        if (this.onPanZoom) {
          this.onPanZoom({
            type: 'zoom_rotate',
            zoomFactor: 1 + distDiff * 2.0,
            angleDelta: angleDiff
          });
        }
      }
      this.prevTwoHandDist = currentDistance;
      this.prevTwoHandAngle = currentAngle;
      return;
    } else {
      this.prevTwoHandDist = undefined;
      this.prevTwoHandAngle = undefined;
    }

    // Check Clear Canvas trigger countdown (Palms up)
    const isClearingLeft = currentLeftGesture === 'clear_palm';
    const isClearingRight = currentRightGesture === 'clear_palm';
    if (isClearingRight || isClearingLeft) {
      this.clearAccumulator += 33; // ~33ms per frame
      if (this.clearAccumulator >= this.clearTriggerTime) {
        this.clearAccumulator = 0;
        if (this.onAction) this.onAction('clear');
      } else {
        // Draw clearing progress circle on screen
        const handToDraw = rightHand || leftHand;
        if (handToDraw) {
          const wrist = this.denormalize(handToDraw.landmarks[0]);
          this.drawProgressCircle(wrist.x, wrist.y, this.clearAccumulator / this.clearTriggerTime);
        }
      }
    } else {
      this.clearAccumulator = 0;
    }

    // Action Triggering (One-time state transition triggers)
    if (rightHand) {
      const gesture = rightHand.gesture;
      const indexTip = this.denormalize(rightHand.landmarks[8]);
      const wrist = this.denormalize(rightHand.landmarks[0]);

      if (gesture === 'draw') {
        if (this.onDrawStroke) this.onDrawStroke(indexTip.x, indexTip.y, rightHand.landmarks[8].z);
      } else if (gesture === 'eraser') {
        if (this.onAction) this.onAction('erase_stroke', { x: indexTip.x, y: indexTip.y });
      } else if (gesture === 'pinch') {
        if (this.onAction) this.onAction('drag_canvas', { x: indexTip.x, y: indexTip.y });
      } else {
        if (this.onDrawingEnd) this.onDrawingEnd();
      }

      // Action Gestures (trigger once on detection)
      if (gesture !== this.prevGestureRight) {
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
      this.prevGestureRight = gesture;
    }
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
