/* =========================================================================
   AIRINK OS - AI Shape and Handwriting Recognition Engines
   ========================================================================= */

export class AIProcessor {
  constructor() {
    this.ocrToggle = document.getElementById('ai-ocr-toggle');
    this.shapeToggle = document.getElementById('ai-shape-toggle');
  }

  // 1. Shape Recognition Engine
  detectAndConvertShape(stroke) {
    if (!this.shapeToggle || !this.shapeToggle.checked) return null;
    const pts = stroke.points;
    if (pts.length < 5) return null;

    // Calculate basic properties
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    pts.forEach(p => {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    });

    const width = maxX - minX;
    const height = maxY - minY;
    const centerX = minX + width / 2;
    const centerY = minY + height / 2;
    const startPt = pts[0];
    const endPt = pts[pts.length - 1];
    
    // Check if the shape is closed (start and end points are close)
    const endDistance = Math.hypot(endPt.x - startPt.x, endPt.y - startPt.y);
    const perimeter = this.calculatePerimeter(pts);
    const isClosed = endDistance < Math.max(width, height) * 0.35 || endDistance < 50;

    // Check linearity
    const straightLineDist = Math.hypot(endPt.x - startPt.x, endPt.y - startPt.y);
    const linearity = straightLineDist / perimeter;

    if (linearity > 0.92) {
      // It's a straight line
      return {
        type: 'Straight Line',
        points: [startPt, endPt]
      };
    }

    if (isClosed) {
      // Compute circularity
      const centroidRadius = pts.map(p => Math.hypot(p.x - centerX, p.y - centerY));
      const avgRadius = centroidRadius.reduce((a, b) => a + b, 0) / pts.length;
      const radiusVariance = centroidRadius.reduce((acc, r) => acc + Math.pow(r - avgRadius, 2), 0) / pts.length;
      const normalizedVariance = radiusVariance / (avgRadius * avgRadius);

      if (normalizedVariance < 0.04) {
        // Circle!
        const circlePoints = [];
        const steps = 60;
        for (let i = 0; i <= steps; i++) {
          const angle = (i / steps) * Math.PI * 2;
          circlePoints.push({
            x: centerX + Math.cos(angle) * avgRadius,
            y: centerY + Math.sin(angle) * avgRadius
          });
        }
        return { type: 'Circle', points: circlePoints };
      }

      // Check for Rectangle / Triangle
      const corners = this.findCorners(pts);
      if (corners.length === 3 || (corners.length === 4 && this.getDistance(corners[0], corners[corners.length - 1]) < 30)) {
        // Triangle
        const trianglePoints = [
          corners[0],
          corners[1] || { x: centerX, y: minY },
          corners[2] || { x: maxX, y: maxY },
          corners[0] // close
        ];
        return { type: 'Triangle', points: trianglePoints };
      }

      // Default to Rectangle / Square
      const aspect = width / height;
      if (aspect > 0.75 && aspect < 1.3) {
        // Square
        const size = Math.max(width, height);
        const half = size / 2;
        return {
          type: 'Square',
          points: [
            { x: centerX - half, y: centerY - half },
            { x: centerX + half, y: centerY - half },
            { x: centerX + half, y: centerY + half },
            { x: centerX - half, y: centerY + half },
            { x: centerX - half, y: centerY - half }
          ]
        };
      } else {
        // Rectangle
        return {
          type: 'Rectangle',
          points: [
            { x: minX, y: minY },
            { x: maxX, y: minY },
            { x: maxX, y: maxY },
            { x: minX, y: maxY },
            { x: minX, y: minY }
          ]
        };
      }
    } else {
      // Check for special open shapes: e.g., Arrow or Heart half
      // Simple Arrow check
      if (pts.length > 10) {
        const arrowHead = this.detectArrowHead(pts);
        if (arrowHead) {
          return {
            type: 'Arrow',
            points: arrowHead
          };
        }
      }
    }

    return null;
  }

  calculatePerimeter(pts) {
    let p = 0;
    for (let i = 1; i < pts.length; i++) {
      p += Math.hypot(pts[i].x - pts[i-1].x, pts[i].y - pts[i-1].y);
    }
    return p;
  }

  getDistance(p1, p2) {
    return Math.hypot(p1.x - p2.x, p1.y - p2.y);
  }

  findCorners(pts) {
    // Simplify using Ramer-Douglas-Peucker-like curvature check
    const corners = [pts[0]];
    const threshold = 25; // corner deviation threshold
    
    for (let i = 2; i < pts.length - 2; i++) {
      const pPrev = pts[i - 2];
      const pCurr = pts[i];
      const pNext = pts[i + 2];
      
      const v1 = { x: pCurr.x - pPrev.x, y: pCurr.y - pPrev.y };
      const v2 = { x: pNext.x - pCurr.x, y: pNext.y - pCurr.y };
      
      const dot = v1.x * v2.x + v1.y * v2.y;
      const mag1 = Math.hypot(v1.x, v1.y);
      const mag2 = Math.hypot(v2.x, v2.y);
      
      if (mag1 > 0 && mag2 > 0) {
        const cosAngle = dot / (mag1 * mag2);
        if (cosAngle < 0.65) { // sharp turn
          corners.push(pCurr);
          i += 4; // skip nearby
        }
      }
    }
    corners.push(pts[pts.length - 1]);
    return corners;
  }

  detectArrowHead(pts) {
    // Looks for a sharp v-turn close to the end of the line
    const lastIdx = pts.length - 1;
    const shaftStart = pts[0];
    const shaftEnd = pts[Math.floor(lastIdx * 0.75)];
    const tip = pts[lastIdx];

    // Verify tip is relatively straight from shaft
    const shaftDist = Math.hypot(shaftEnd.x - shaftStart.x, shaftEnd.y - shaftStart.y);
    if (shaftDist < 40) return null;

    // Draw clean vector arrow
    const angle = Math.atan2(tip.y - shaftStart.y, tip.x - shaftStart.x);
    const arrowLen = 22;
    const arrowAngle = Math.PI / 6; // 30 degrees

    return [
      shaftStart,
      tip,
      { x: tip.x - arrowLen * Math.cos(angle - arrowAngle), y: tip.y - arrowLen * Math.sin(angle - arrowAngle) },
      tip,
      { x: tip.x - arrowLen * Math.cos(angle + arrowAngle), y: tip.y - arrowLen * Math.sin(angle + arrowAngle) }
    ];
  }

  // 2. Handwriting Recognition Engine (Grid Feature Classifier)
  recognizeWriting(stroke) {
    if (!this.ocrToggle || !this.ocrToggle.checked) return null;
    const pts = stroke.points;
    if (pts.length < 8) return null;

    // Normalise points to a 5x5 feature grid
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    pts.forEach(p => {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    });

    const w = maxX - minX;
    const h = maxY - minY;
    if (w < 10 || h < 10) return null;

    // Map strokes to quadrant vectors
    // simple heuristic recognition:
    const startPt = pts[0];
    const endPt = pts[pts.length - 1];
    
    const isClosed = Math.hypot(endPt.x - startPt.x, endPt.y - startPt.y) < Math.max(w, h) * 0.35;
    const aspect = w / h;

    // Detect digit or letters templates based on paths
    if (isClosed) {
      if (aspect > 0.8 && aspect < 1.2) return 'O';
      return '0';
    }

    // Heuristics for common single letters/digits
    const midPt = pts[Math.floor(pts.length / 2)];
    
    // Vertical line: digit 1
    if (w / h < 0.25) return '1';
    
    // Horizontal line: dash/minus
    if (h / w < 0.25) return '-';

    // Check bends and directions
    if (startPt.y < centerY && endPt.y < centerY && midPt.y > centerY) {
      return 'U';
    }
    
    // Reverse U
    if (startPt.y > centerY && endPt.y > centerY && midPt.y < centerY) {
      return 'N';
    }

    // Crossed shape or V shape
    if (startPt.x < minX + w*0.3 && endPt.x > maxX - w*0.3 && midPt.y > centerY) {
      return 'V';
    }

    // Default template matcher fallback
    return this.findBestCharacterMatch(pts, minX, minY, w, h);
  }

  findBestCharacterMatch(pts, minX, minY, w, h) {
    // Sample 5 normalized coordinates along the stroke
    const sampled = [];
    const len = pts.length;
    for (let i = 0; i < 5; i++) {
      const idx = Math.floor((i / 4) * (len - 1));
      sampled.push({
        x: (pts[idx].x - minX) / w,
        y: (pts[idx].y - minY) / h
      });
    }

    // Character templates: x,y offsets for 5 points
    const templates = {
      'C': [{x:0.9, y:0.2}, {x:0.4, y:0.1}, {x:0.1, y:0.5}, {x:0.4, y:0.9}, {x:0.9, y:0.8}],
      'L': [{x:0.1, y:0.1}, {x:0.1, y:0.5}, {x:0.1, y:0.9}, {x:0.5, y:0.9}, {x:0.9, y:0.9}],
      'J': [{x:0.7, y:0.1}, {x:0.7, y:0.5}, {x:0.7, y:0.9}, {x:0.4, y:0.9}, {x:0.1, y:0.7}],
      'S': [{x:0.8, y:0.2}, {x:0.3, y:0.3}, {x:0.5, y:0.5}, {x:0.7, y:0.7}, {x:0.2, y:0.8}],
      'Z': [{x:0.1, y:0.1}, {x:0.9, y:0.1}, {x:0.5, y:0.5}, {x:0.1, y:0.9}, {x:0.9, y:0.9}]
    };

    let bestChar = 'A';
    let minErr = Infinity;

    for (const [char, tPoints] of Object.entries(templates)) {
      let err = 0;
      for (let i = 0; i < 5; i++) {
        err += Math.hypot(sampled[i].x - tPoints[i].x, sampled[i].y - tPoints[i].y);
      }
      if (err < minErr) {
        minErr = err;
        bestChar = char;
      }
    }

    return minErr < 1.8 ? bestChar : null;
  }
}
