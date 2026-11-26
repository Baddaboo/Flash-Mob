(async () => {
  const canvas = document.getElementById("gl-canvas");
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: false });

  if (!gl) {
    document.body.innerHTML =
      '<div style="color:#fff;padding:24px;font-family:sans-serif">WebGL2 is required to run this shader.</div>';
    return;
  }

  // Enable wide-gamut / HDR drawing buffer when supported by the browser & display
  if ("drawingBufferColorSpace" in gl) {
    try {
      gl.drawingBufferColorSpace = "display-p3";
    } catch { }
  }
  if (typeof gl.drawingBufferStorage === "function") {
    try {
      gl.drawingBufferStorage(gl.RGBA16F, canvas.width || 1, canvas.height || 1);
    } catch { }
  }

  const DEFAULTS = {
    interval: 5.0,
    duration: 1.0,
    easePower: 3.0,
    maxAngle: 180,
    cascadeOffset: 0.0,
    cascadeGroupSize: 1,
    spinChance: 25,
    focusZ: 0.0,
    focusCascade: 0.0,
    focusGroupSize: 1,
    focusPause: 2.5,
    faceUserOnly: false,
    fadeInDelay: 0.0,
    fadeInDuration: 1.0,
    fadeInEase: 3.0,
    fadeInCascade: 0.0,
    fadeInGroupSize: 1,
    radius: 0.62,
    backColor: "#000000",
    roughness: 0.28,
    metalness: 0.35,
    showDisks: true,
    enableReflections: true,
    lightX: 1.15,
    lightY: 1.25,
    lightZ: 2.1,
    lightColors: ["#ffffff"],
    bgColor: "#000000",
    lightIntensity: 1.85,
    ambient: 0.06,
    beamIntensity: 0.85,
    beamSpread: 0.45,
    beamSoftness: 0.65,
    beamLength: 2.8,
    layout: 0,
    gridCols: 1,
    gridRows: 1,
    gridSpacing: 1.6,
  };

  const state = { ...DEFAULTS };

  // --- Shaders & Parameter Definitions ---
  const [vsSource, fsSource, paramSections] = await Promise.all([
    fetch("shaders/disk.vert", { cache: "no-store" }).then((r) => r.text()),
    fetch("shaders/disk.frag", { cache: "no-store" }).then((r) => r.text()),
    fetch("params.json", { cache: "no-store" }).then((r) => r.json()),
  ]);

  function buildParamsUI(sections) {
    const container = document.getElementById("dynamic-params");
    if (!container) return;
    container.innerHTML = "";

    for (const section of sections) {
      const sec = document.createElement("section");
      sec.className = "param-group";

      if (section.headerButton) {
        const hdr = document.createElement("div");
        hdr.className = "param-group-header";
        const h3 = document.createElement("h3");
        h3.textContent = section.title;
        const btn = document.createElement("button");
        btn.id = section.headerButton.id;
        btn.className = "btn-small";
        btn.title = section.headerButton.title || "";
        btn.textContent = section.headerButton.label;
        hdr.appendChild(h3);
        hdr.appendChild(btn);
        sec.appendChild(hdr);
      } else {
        const h3 = document.createElement("h3");
        h3.textContent = section.title;
        sec.appendChild(h3);
      }

      for (const item of section.items) {
        if (item.type === "colorList") {
          const wrap = document.createElement("div");
          wrap.className = "param-row-full";
          const hdr = document.createElement("div");
          hdr.className = "param-group-header";
          const lbl = document.createElement("span");
          lbl.className = "param-label";
          lbl.textContent = item.label;
          const actions = document.createElement("div");
          actions.className = "header-actions";
          const applyBtn = document.createElement("button");
          applyBtn.id = "btn-apply-light-colors";
          applyBtn.className = "btn-small";
          applyBtn.title = "Apply and randomize colors";
          applyBtn.textContent = "Apply";
          const addBtn = document.createElement("button");
          addBtn.id = "btn-add-light-color";
          addBtn.className = "btn-small";
          addBtn.title = "Add light color";
          addBtn.textContent = "+";
          actions.appendChild(applyBtn);
          actions.appendChild(addBtn);
          hdr.appendChild(lbl);
          hdr.appendChild(actions);
          const list = document.createElement("div");
          list.id = `${item.id}-list`;
          list.className = "color-list";
          wrap.appendChild(hdr);
          wrap.appendChild(list);
          sec.appendChild(wrap);
          continue;
        }

        const row = document.createElement("label");
        row.className = "param-row";
        const span = document.createElement("span");
        span.textContent = item.label;
        row.appendChild(span);

        if (item.type === "select") {
          const sel = document.createElement("select");
          sel.id = item.id;
          for (const opt of item.options) {
            const o = document.createElement("option");
            o.value = opt.value;
            o.textContent = opt.label;
            sel.appendChild(o);
          }
          row.appendChild(sel);
        } else {
          const inp = document.createElement("input");
          inp.id = item.id;
          inp.type = item.type;
          if (item.type === "range") {
            inp.min = item.min;
            inp.max = item.max;
            inp.step = item.step;
            inp.value = item.default;
          } else if (item.type === "color") {
            inp.value = item.default;
          } else if (item.type === "checkbox") {
            inp.checked = Boolean(item.default);
          }
          row.appendChild(inp);
        }

        const out = document.createElement("output");
        out.id = `${item.id}-val`;
        row.appendChild(out);
        sec.appendChild(row);
      }

      container.appendChild(sec);
    }
  }

  buildParamsUI(paramSections);

  function compileShader(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.error(gl.getShaderInfoLog(shader));
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  const program = gl.createProgram();
  gl.attachShader(program, compileShader(gl.VERTEX_SHADER, vsSource));
  gl.attachShader(program, compileShader(gl.FRAGMENT_SHADER, fsSource));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.error(gl.getProgramInfoLog(program));
    return;
  }

  const quadBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
    gl.STATIC_DRAW
  );

  const aPosLoc = gl.getAttribLocation(program, "aPos");
  gl.enableVertexAttribArray(aPosLoc);
  gl.vertexAttribPointer(aPosLoc, 2, gl.FLOAT, false, 0, 0);

  const uniforms = {
    uResolution: gl.getUniformLocation(program, "uResolution"),
    uSceneRot: gl.getUniformLocation(program, "uSceneRot"),
    uSceneZoom: gl.getUniformLocation(program, "uSceneZoom"),
    uGridCols: gl.getUniformLocation(program, "uGridCols"),
    uGridRows: gl.getUniformLocation(program, "uGridRows"),
    uDiskCount: gl.getUniformLocation(program, "uDiskCount"),
    uDiskCenters: gl.getUniformLocation(program, "uDiskCenters"),
    uDiskRots: gl.getUniformLocation(program, "uDiskRots"),
    uDiskFades: gl.getUniformLocation(program, "uDiskFades"),
    uDiskLightColors: gl.getUniformLocation(program, "uDiskLightColors"),
    uRadius: gl.getUniformLocation(program, "uRadius"),
    uBackColor: gl.getUniformLocation(program, "uBackColor"),
    uBgColor: gl.getUniformLocation(program, "uBgColor"),
    uRoughness: gl.getUniformLocation(program, "uRoughness"),
    uMetalness: gl.getUniformLocation(program, "uMetalness"),
    uLightPos: gl.getUniformLocation(program, "uLightPos"),
    uLightIntensity: gl.getUniformLocation(program, "uLightIntensity"),
    uAmbient: gl.getUniformLocation(program, "uAmbient"),
    uBeamIntensity: gl.getUniformLocation(program, "uBeamIntensity"),
    uBeamSpread: gl.getUniformLocation(program, "uBeamSpread"),
    uBeamSoftness: gl.getUniformLocation(program, "uBeamSoftness"),
    uBeamLength: gl.getUniformLocation(program, "uBeamLength"),
    uShowDisks: gl.getUniformLocation(program, "uShowDisks"),
    uEnableReflections: gl.getUniformLocation(program, "uEnableReflections"),
  };

  // --- Quaternion & Math Helpers ---
  function quatIdentity() {
    return [0, 0, 0, 1];
  }

  function quatFromAxisAngle(ax, ay, az, angleRad) {
    const half = angleRad * 0.5;
    const s = Math.sin(half);
    return [ax * s, ay * s, az * s, Math.cos(half)];
  }

  function randomUnitVec3() {
    const z = Math.random() * 2 - 1;
    const theta = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.max(0, 1 - z * z));
    return [r * Math.cos(theta), r * Math.sin(theta), z];
  }

  function randomTargetQuat(maxAngleDeg) {
    for (let attempt = 0; attempt < 16; attempt++) {
      const [ax, ay, az] = randomUnitVec3();
      const angleRad = (Math.random() * maxAngleDeg * Math.PI) / 180;
      const q = quatFromAxisAngle(ax, ay, az, angleRad);
      const nz = 1 - 2 * (q[0] * q[0] + q[1] * q[1]);
      if (state.faceUserOnly ? nz >= 0.38 : Math.abs(nz) >= 0.38) return q;
    }
    return quatIdentity();
  }

  function quatSlerp(a, b, t) {
    let ax = a[0], ay = a[1], az = a[2], aw = a[3];
    let bx = b[0], by = b[1], bz = b[2], bw = b[3];

    let cosHalfTheta = ax * bx + ay * by + az * bz + aw * bw;
    if (cosHalfTheta < 0) {
      bx = -bx;
      by = -by;
      bz = -bz;
      bw = -bw;
      cosHalfTheta = -cosHalfTheta;
    }

    if (cosHalfTheta >= 0.9999) {
      return [
        ax + (bx - ax) * t,
        ay + (by - ay) * t,
        az + (bz - az) * t,
        aw + (bw - aw) * t,
      ];
    }

    const halfTheta = Math.acos(Math.min(1, cosHalfTheta));
    const sinHalfTheta = Math.sqrt(1 - cosHalfTheta * cosHalfTheta);
    const ratioA = Math.sin((1 - t) * halfTheta) / sinHalfTheta;
    const ratioB = Math.sin(t * halfTheta) / sinHalfTheta;

    return [
      ax * ratioA + bx * ratioB,
      ay * ratioA + by * ratioB,
      az * ratioA + bz * ratioB,
      aw * ratioA + bw * ratioB,
    ];
  }

  function quatMultiply(a, b) {
    const [ax, ay, az, aw] = a;
    const [bx, by, bz, bw] = b;
    return [
      aw * bx + ax * bw + ay * bz - az * by,
      aw * by - ax * bz + ay * bw + az * bx,
      aw * bz + ax * by - ay * bx + az * bw,
      aw * bw - ax * bx - ay * by - az * bz,
    ];
  }

  function quatToMat3(q) {
    const [x, y, z, w] = q;
    const x2 = x + x, y2 = y + y, z2 = z + z;
    const xx = x * x2, xy = x * y2, xz = x * z2;
    const yy = y * y2, yz = y * z2, zz = z * z2;
    const wx = w * x2, wy = w * y2, wz = w * z2;

    return new Float32Array([
      1 - (yy + zz), xy + wz, xz - wy,
      xy - wz, 1 - (xx + zz), yz + wx,
      xz + wy, yz - wx, 1 - (xx + yy),
    ]);
  }

  function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  // --- Animation State (up to 36 disks) ---
  const MAX_DISKS = 36;
  const disks = Array.from({ length: MAX_DISKS }, () => ({
    currentQuat: quatIdentity(),
    startQuat: quatIdentity(),
    targetQuat: quatIdentity(),
    isTransitioning: false,
    startTime: 0,
    hasExtraSpin: false,
    spinAxis: [1, 0, 0],
    spinDir: 1,
    isDragging: false,
    pausedUntil: 0,
    introFade: 0.0,
    introActive: false,
    introStartTime: 0,
    lightColorIdx: 0,
  }));

  function assignDiskLightColors() {
    const palette = Array.isArray(state.lightColors) && state.lightColors.length > 0
      ? state.lightColors
      : ["#ffffff"];
    const activeCount = getDiskCenters().length;
    const indices = [];

    for (let i = 0; i < activeCount; i++) {
      indices.push(i < palette.length ? i : Math.floor(Math.random() * palette.length));
    }
    for (let i = indices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [indices[i], indices[j]] = [indices[j], indices[i]];
    }

    for (let i = 0; i < MAX_DISKS; i++) {
      disks[i].lightColorIdx = i < activeCount
        ? indices[i]
        : Math.floor(Math.random() * palette.length);
    }
  }
  assignDiskLightColors();
  let lastTriggerTime = performance.now();
  let isFirstRotation = true;

  function getShuffledIndices(count) {
    const indices = Array.from({ length: count }, (_, i) => i);
    for (let i = indices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [indices[i], indices[j]] = [indices[j], indices[i]];
    }
    return indices;
  }

  function getDiskCenters() {
    const centers = [];
    const cols = state.gridCols;
    const rows = state.gridRows;
    const spacing = state.gridSpacing;

    if (state.layout === 1) {
      // Honeycomb: alternate rows between cols and max(1, cols - 1)
      const rowSpacing = spacing * 0.8660254;
      for (let r = 0; r < rows; r++) {
        const rowCols = (r % 2 === 1 && cols > 1) ? cols - 1 : cols;
        const y = (0.5 * (rows - 1) - r) * rowSpacing;
        for (let c = 0; c < rowCols; c++) {
          if (centers.length >= MAX_DISKS) break;
          const x = (c - 0.5 * (rowCols - 1)) * spacing;
          centers.push([x, y]);
        }
      }
    } else {
      // Grid
      for (let r = 0; r < rows; r++) {
        const y = (0.5 * (rows - 1) - r) * spacing;
        for (let c = 0; c < cols; c++) {
          if (centers.length >= MAX_DISKS) break;
          const x = (c - 0.5 * (cols - 1)) * spacing;
          centers.push([x, y]);
        }
      }
    }
    return centers;
  }

  function scheduleDisks(now, toZero) {
    const activeCount = getDiskCenters().length;
    const shuffled = getShuffledIndices(activeCount);
    const groupSize = Math.max(1, state.cascadeGroupSize);

    const allowExtraSpin = !toZero && !isFirstRotation;
    for (let i = 0; i < MAX_DISKS; i++) {
      if (disks[i].isDragging || now < disks[i].pausedUntil) continue;
      disks[i].startQuat = [...disks[i].currentQuat];
      disks[i].targetQuat = toZero ? quatIdentity() : randomTargetQuat(state.maxAngle);
      disks[i].isTransitioning = true;
      disks[i].startTime = now;
      disks[i].hasExtraSpin = allowExtraSpin && Math.random() * 100 < state.spinChance;
      const axisIdx = Math.floor(Math.random() * 3);
      disks[i].spinAxis = [axisIdx === 0 ? 1 : 0, axisIdx === 1 ? 1 : 0, axisIdx === 2 ? 1 : 0];
      disks[i].spinDir = Math.random() < 0.5 ? 1 : -1;
    }

    for (let k = 0; k < activeCount; k++) {
      const diskIdx = shuffled[k];
      if (disks[diskIdx].isDragging || now < disks[diskIdx].pausedUntil) continue;
      const groupIdx = Math.floor(k / groupSize);
      disks[diskIdx].startTime = now + groupIdx * state.cascadeOffset * 1000;
    }

    if (allowExtraSpin && state.cascadeOffset > 0 && activeCount > 1) {
      const eligible = [];
      let spinCount = 0;
      for (let k = 0; k < activeCount; k++) {
        const diskIdx = shuffled[k];
        if (disks[diskIdx].isDragging || now < disks[diskIdx].pausedUntil) continue;
        if (disks[diskIdx].hasExtraSpin) spinCount++;
        disks[diskIdx].hasExtraSpin = false;
        const groupIdx = Math.floor(k / groupSize);
        if (!eligible[groupIdx]) eligible[groupIdx] = [];
        eligible[groupIdx].push(diskIdx);
      }
      const numGroups = eligible.length;
      let g = 0;
      while (spinCount > 0 && numGroups > 0) {
        const bucket = eligible[g % numGroups];
        if (bucket && bucket.length > 0) {
          const pick = Math.floor(Math.random() * bucket.length);
          const chosen = bucket.splice(pick, 1)[0];
          disks[chosen].hasExtraSpin = true;
          spinCount--;
        }
        g++;
        if (g > activeCount * 2) break;
      }
    }

    lastTriggerTime = now;
    if (!toZero) isFirstRotation = false;
  }

  function triggerRotation(now) {
    scheduleDisks(now, false);
  }

  function resetToZero(now) {
    scheduleDisks(now, true);
  }

  // --- Resize ---
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
  }
  window.addEventListener("resize", resize);
  resize();

  // --- Startup Fade-In State ---
  function startIntroFade() {
    const now = performance.now();
    const activeCount = getDiskCenters().length;
    const shuffled = getShuffledIndices(activeCount);
    const groupSize = Math.max(1, state.fadeInGroupSize);
    const baseDelayMs = state.fadeInDelay * 1000;
    const cascadeMs = state.fadeInCascade * 1000;

    for (let i = 0; i < MAX_DISKS; i++) {
      disks[i].introFade = state.fadeInDuration <= 0 && state.fadeInDelay <= 0 ? 1.0 : 0.0;
      disks[i].introActive = !(state.fadeInDuration <= 0 && state.fadeInDelay <= 0);
      disks[i].introStartTime = now + baseDelayMs;
    }

    for (let k = 0; k < activeCount; k++) {
      const diskIdx = shuffled[k];
      const groupIdx = Math.floor(k / groupSize);
      disks[diskIdx].introStartTime = now + baseDelayMs + groupIdx * cascadeMs;
    }
  }

  // --- Render Loop ---
  function render(now) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.floor((canvas.clientWidth || window.innerWidth) * dpr);
    const targetH = Math.floor((canvas.clientHeight || window.innerHeight) * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      gl.viewport(0, 0, targetW, targetH);
    }

    for (let i = 0; i < MAX_DISKS; i++) {
      const d = disks[i];
      if (!d.introActive || now < d.introStartTime) continue;
      if (state.fadeInDuration <= 0) {
        d.introFade = 1.0;
        d.introActive = false;
      } else {
        const elapsed = now - d.introStartTime;
        const rawT = Math.min(1, elapsed / Math.max(1, state.fadeInDuration * 1000));
        d.introFade = 1 - Math.pow(1 - rawT, state.fadeInEase);
        if (rawT >= 1) {
          d.introFade = 1.0;
          d.introActive = false;
        }
      }
    }

    const intervalMs = state.interval * 1000;
    const durationMs = state.duration * 1000;

    const anyTransitioning = disks.some((d) => d.isTransitioning);
    if (!anyTransitioning && now - lastTriggerTime >= intervalMs) {
      triggerRotation(now);
    }

    for (let i = 0; i < MAX_DISKS; i++) {
      const d = disks[i];
      if (d.isDragging || !d.isTransitioning) continue;
      if (now < d.startTime) continue;

      const elapsed = now - d.startTime;
      const diskDurationMs = d.hasExtraSpin ? durationMs * 2.0 : durationMs;
      const rawT = Math.min(1, elapsed / Math.max(1, diskDurationMs));
      const easedT = 1 - Math.pow(1 - rawT, state.easePower);
      let q = quatSlerp(d.startQuat, d.targetQuat, easedT);
      if (d.hasExtraSpin) {
        const spinQ = quatFromAxisAngle(
          d.spinAxis[0],
          d.spinAxis[1],
          d.spinAxis[2],
          d.spinDir * Math.PI * 2 * easedT
        );
        q = quatMultiply(q, spinQ);
      }
      d.currentQuat = q;

      if (rawT >= 1) {
        d.currentQuat = [...d.targetQuat];
        d.isTransitioning = false;
      }
    }

    const rotMatrices = new Float32Array(MAX_DISKS * 9);
    const diskFades = new Float32Array(MAX_DISKS);
    const palette = Array.isArray(state.lightColors) && state.lightColors.length > 0
      ? state.lightColors
      : ["#ffffff"];
    const diskLightColors = new Float32Array(MAX_DISKS * 3);
    for (let i = 0; i < MAX_DISKS; i++) {
      rotMatrices.set(quatToMat3(disks[i].currentQuat), i * 9);
      diskFades[i] = disks[i].introFade;
      const hex = palette[disks[i].lightColorIdx % palette.length];
      const [lr, lg, lb] = hexToRgb(hex);
      diskLightColors[i * 3] = lr;
      diskLightColors[i * 3 + 1] = lg;
      diskLightColors[i * 3 + 2] = lb;
    }

    const centers = getDiskCenters();
    const centerFloats = new Float32Array(MAX_DISKS * 2);
    for (let i = 0; i < centers.length; i++) {
      centerFloats[i * 2] = centers[i][0];
      centerFloats[i * 2 + 1] = centers[i][1];
    }

    gl.useProgram(program);
    gl.uniform2f(uniforms.uResolution, canvas.width, canvas.height);
    gl.uniformMatrix3fv(uniforms.uSceneRot, false, getSceneRotMat3());
    gl.uniform1f(uniforms.uSceneZoom, sceneZoom);
    gl.uniform1i(uniforms.uGridCols, state.gridCols);
    gl.uniform1i(uniforms.uGridRows, state.gridRows);
    gl.uniform1i(uniforms.uDiskCount, centers.length);
    gl.uniform2fv(uniforms.uDiskCenters, centerFloats);
    gl.uniformMatrix3fv(uniforms.uDiskRots, false, rotMatrices);
    gl.uniform1fv(uniforms.uDiskFades, diskFades);
    gl.uniform3fv(uniforms.uDiskLightColors, diskLightColors);
    gl.uniform1f(uniforms.uRadius, state.radius);
    const [bkr, bkg, bkb] = hexToRgb(state.backColor);
    gl.uniform3f(uniforms.uBackColor, bkr, bkg, bkb);
    const [bgr, bgg, bgb] = hexToRgb(state.bgColor);
    gl.uniform3f(uniforms.uBgColor, bgr, bgg, bgb);
    gl.uniform1f(uniforms.uRoughness, state.roughness);
    gl.uniform1f(uniforms.uMetalness, state.metalness);

    gl.uniform3f(uniforms.uLightPos, state.lightX, state.lightY, state.lightZ);
    gl.uniform1f(uniforms.uLightIntensity, state.lightIntensity);
    gl.uniform1f(uniforms.uAmbient, state.ambient);
    gl.uniform1f(uniforms.uBeamIntensity, state.beamIntensity);
    gl.uniform1f(uniforms.uBeamSpread, state.beamSpread);
    gl.uniform1f(uniforms.uBeamSoftness, state.beamSoftness);
    gl.uniform1f(uniforms.uBeamLength, state.beamLength);
    gl.uniform1i(uniforms.uShowDisks, state.showDisks ? 1 : 0);
    gl.uniform1i(uniforms.uEnableReflections, state.enableReflections ? 1 : 0);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    requestAnimationFrame(render);
  }

  requestAnimationFrame(render);

  // --- UI Controls ---
  const menuToggle = document.getElementById("menu-toggle");
  const settingsPanel = document.getElementById("settings-panel");

  menuToggle.addEventListener("click", () => {
    const isHidden = settingsPanel.classList.toggle("hidden");
    menuToggle.setAttribute("aria-expanded", String(!isHidden));
    settingsPanel.setAttribute("aria-hidden", String(isHidden));
  });

  const lightColorsList = document.getElementById("lightColors-list");
  function renderLightColorsUI() {
    if (!lightColorsList) return;
    lightColorsList.innerHTML = "";
    state.lightColors.forEach((hex, idx) => {
      const chip = document.createElement("div");
      chip.className = "color-chip";

      const picker = document.createElement("input");
      picker.type = "color";
      picker.value = hex;
      picker.addEventListener("input", () => {
        state.lightColors[idx] = picker.value;
        clearSelectedConfig();
      });
      chip.appendChild(picker);

      if (state.lightColors.length > 1) {
        const rm = document.createElement("button");
        rm.className = "btn-remove-color";
        rm.textContent = "×";
        rm.title = "Remove color";
        rm.addEventListener("click", () => {
          state.lightColors.splice(idx, 1);
          assignDiskLightColors();
          clearSelectedConfig();
          renderLightColorsUI();
        });
        chip.appendChild(rm);
      }

      lightColorsList.appendChild(chip);
    });
  }

  document.getElementById("btn-apply-light-colors").addEventListener("click", () => {
    assignDiskLightColors();
  });

  document.getElementById("btn-add-light-color").addEventListener("click", () => {
    state.lightColors.push("#ffffff");
    assignDiskLightColors();
    clearSelectedConfig();
    renderLightColorsUI();
  });

  const paramKeys = Object.keys(DEFAULTS);
  function syncUI() {
    renderLightColorsUI();
    for (const key of paramKeys) {
      if (key === "lightColors") continue;
      const input = document.getElementById(key);
      const output = document.getElementById(`${key}-val`);
      if (!input || !output) continue;
      if (input.type === "checkbox") {
        input.checked = Boolean(state[key]);
        output.textContent = state[key] ? "On" : "Off";
      } else {
        input.value = state[key];
        if (input.tagName === "SELECT") {
          output.textContent = "";
        } else {
          output.textContent =
            input.type === "color"
              ? state[key]
              : Number(state[key]).toFixed(input.step.includes(".") ? (input.step.split(".")[1].length) : 0);
        }
      }
    }
  }

  for (const key of paramKeys) {
    const input = document.getElementById(key);
    if (!input) continue;
    const eventName = input.tagName === "SELECT" || input.type === "checkbox" ? "change" : "input";
    input.addEventListener(eventName, () => {
      if (input.type === "checkbox") {
        state[key] = input.checked;
      } else {
        state[key] = input.type === "color" ? input.value : parseFloat(input.value);
      }
      clearSelectedConfig();
      function quatFromTo(from, to) {
        const dot = from[0] * to[0] + from[1] * to[1] + from[2] * to[2];
        if (dot < -0.999999) {
          return [0, 1, 0, 0];
        }
        if (dot > 0.999999) {
          return [0, 0, 0, 1];
        }
        const cx = from[1] * to[2] - from[2] * to[1];
        const cy = from[2] * to[0] - from[0] * to[2];
        const cz = from[0] * to[1] - from[1] * to[0];
        const w = 1 + dot;
        const len = Math.hypot(cx, cy, cz, w);
        return [cx / len, cy / len, cz / len, w / len];
      }

      // --- Scene Orbit (2-finger drag / scroll) & 1-Finger Follow ---
      let sceneYaw = 0;
      let scenePitch = 0;
      let sceneZoom = 1.0;

      function getSceneRotMat3() {
        const qY = quatFromAxisAngle(0, 1, 0, sceneYaw);
        const qX = quatFromAxisAngle(1, 0, 0, scenePitch);
        return quatToMat3(quatMultiply(qY, qX));
      }

      function focusDisksAt(clientX, clientY, immediate) {
        const aspect = window.innerWidth / window.innerHeight;
        const ndcX = ((clientX / window.innerWidth) * 2 - 1) * aspect;
        const ndcY = 1 - (clientY / window.innerHeight) * 2;
        const camZ = (2.2 + 0.75 * (Math.max(state.gridCols, state.gridRows) - 1)) / Math.max(0.25, sceneZoom);

        const m = getSceneRotMat3();
        const ro = [m[6] * camZ, m[7] * camZ, m[8] * camZ];
        const rdx = m[0] * ndcX + m[3] * ndcY + m[6] * -1.65;
        const rdy = m[1] * ndcX + m[4] * ndcY + m[7] * -1.65;
        const rdz = m[2] * ndcX + m[5] * ndcY + m[8] * -1.65;
        const len = Math.hypot(rdx, rdy, rdz);
        const rd = [rdx / len, rdy / len, rdz / len];

        const focusZ = state.focusZ;
        const tFocus = Math.abs(rd[2]) > 1e-4 ? (focusZ - ro[2]) / rd[2] : camZ;
        const fx = ro[0] + rd[0] * tFocus;
        const fy = ro[1] + rd[1] * tFocus;

        const now = performance.now();
        const centers = getDiskCenters();
        const groupSize = Math.max(1, state.focusGroupSize);
        const maxGroupIdx = Math.floor(Math.max(0, centers.length - 1) / groupSize);
        const cascadeMs = state.focusCascade * 1000;
        const holdUntil = now + (immediate ? 0 : state.duration * 1000 + maxGroupIdx * cascadeMs) + state.focusPause * 1000;
        const shuffled = !immediate && state.focusCascade > 0 ? getShuffledIndices(centers.length) : null;

        for (let idx = 0; idx < centers.length; idx++) {
          const [cx, cy] = centers[idx];

          const dx = fx - cx;
          const dy = fy - cy;
          const dz = focusZ;
          const dLen = Math.hypot(dx, dy, dz) || 1;
          const dir = [dx / dLen, dy / dLen, dz / dLen];
          const targetQ = quatFromTo([0, 0, 1], dir);

          if (!immediate) {
            disks[idx].startQuat = [...disks[idx].currentQuat];
            disks[idx].targetQuat = targetQ;
            disks[idx].isTransitioning = true;
            disks[idx].startTime = now;
            disks[idx].hasExtraSpin = false;
          } else if (disks[idx].isTransitioning) {
            disks[idx].targetQuat = targetQ;
          } else {
            disks[idx].currentQuat = targetQ;
          }
          disks[idx].pausedUntil = holdUntil;
        }

        if (shuffled) {
          for (let k = 0; k < centers.length; k++) {
            const diskIdx = shuffled[k];
            const groupIdx = Math.floor(k / groupSize);
            disks[diskIdx].startTime = now + groupIdx * cascadeMs;
          }
        }

        lastTriggerTime = holdUntil - state.interval * 1000;
        isFirstRotation = true;
      }

      const activePointers = new Map();
      let lastTwoFingerMid = null;
      let lastTwoFingerDist = null;
      let twoFingerMode = null;
      let multiFingerActive = false;

      canvas.addEventListener("pointerdown", (e) => {
        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        canvas.setPointerCapture(e.pointerId);

        if (activePointers.size === 1 && !multiFingerActive) {
          focusDisksAt(e.clientX, e.clientY, false);
          lastTwoFingerMid = null;
          lastTwoFingerDist = null;
        } else if (activePointers.size >= 2) {
          multiFingerActive = true;
          twoFingerMode = null;
          const pts = Array.from(activePointers.values());
          lastTwoFingerMid = { x: (pts[0].x + pts[1].x) * 0.5, y: (pts[0].y + pts[1].y) * 0.5 };
          lastTwoFingerDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        }
      });

      canvas.addEventListener("pointermove", (e) => {
        if (!activePointers.has(e.pointerId)) return;
        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

        if (activePointers.size === 1 && !multiFingerActive) {
          focusDisksAt(e.clientX, e.clientY, true);
        } else if (activePointers.size === 2 && lastTwoFingerMid) {
          const pts = Array.from(activePointers.values());
          const midX = (pts[0].x + pts[1].x) * 0.5;
          const midY = (pts[0].y + pts[1].y) * 0.5;
          const dx = midX - lastTwoFingerMid.x;
          const dy = midY - lastTwoFingerMid.y;
          lastTwoFingerMid = { x: midX, y: midY };

          const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
          const dDist = lastTwoFingerDist ? dist - lastTwoFingerDist : 0;

          if (!twoFingerMode) {
            const midMove = Math.hypot(dx, dy);
            const distMove = Math.abs(dDist);
            if (midMove > 4 || distMove > 4) {
              twoFingerMode = distMove > midMove * 1.2 ? "zoom" : "rotate";
            }
          }

          if (twoFingerMode === "rotate") {
            sceneYaw -= dx * 0.006;
            scenePitch = Math.max(-1.45, Math.min(1.45, scenePitch - dy * 0.006));
          } else if (twoFingerMode === "zoom" && lastTwoFingerDist && lastTwoFingerDist > 1) {
            sceneZoom = Math.max(0.4, Math.min(3.0, sceneZoom * (dist / lastTwoFingerDist)));
          }
          lastTwoFingerDist = dist;
        }
      });

      function removePointer(e) {
        activePointers.delete(e.pointerId);
        if (activePointers.size < 2) {
          lastTwoFingerMid = null;
          lastTwoFingerDist = null;
          twoFingerMode = null;
        }
        if (activePointers.size === 0) {
          multiFingerActive = false;
        }
      }

      canvas.addEventListener("pointerup", removePointer);
      canvas.addEventListener("pointercancel", removePointer);

      canvas.addEventListener(
        "wheel",
        (e) => {
          e.preventDefault();
          if (e.ctrlKey) {
            sceneZoom = Math.max(0.4, Math.min(3.0, sceneZoom * Math.exp(-e.deltaY * 0.01)));
          } else {
            sceneYaw -= e.deltaX * 0.004;
            scenePitch = Math.max(-1.45, Math.min(1.45, scenePitch - e.deltaY * 0.004));
          }
        },
        { passive: false }
      );

      syncUI();

    });
  }

  document.getElementById("btn-trigger-now").addEventListener("click", () => {
    triggerRotation(performance.now());
  });

  document.getElementById("btn-reset-pose").addEventListener("click", () => {
    resetToZero(performance.now());
  });

  document.getElementById("btn-play-intro").addEventListener("click", () => {
    const now = performance.now();
    for (let i = 0; i < MAX_DISKS; i++) {
      disks[i].currentQuat = quatIdentity();
      disks[i].startQuat = quatIdentity();
      disks[i].targetQuat = quatIdentity();
      disks[i].isTransitioning = false;
      disks[i].pausedUntil = 0;
    }
    lastTriggerTime = now;
    isFirstRotation = true;
    startIntroFade();
  });

  document.getElementById("btn-reset-defaults")?.addEventListener("click", () => {
    Object.assign(state, DEFAULTS);
    function quatFromTo(from, to) {
      const dot = from[0] * to[0] + from[1] * to[1] + from[2] * to[2];
      if (dot < -0.999999) {
        return [0, 1, 0, 0];
      }
      if (dot > 0.999999) {
        return [0, 0, 0, 1];
      }
      const cx = from[1] * to[2] - from[2] * to[1];
      const cy = from[2] * to[0] - from[0] * to[2];
      const cz = from[0] * to[1] - from[1] * to[0];
      const w = 1 + dot;
      const len = Math.hypot(cx, cy, cz, w);
      return [cx / len, cy / len, cz / len, w / len];
    }

    // --- Scene Orbit (2-finger drag / scroll) & 1-Finger Follow ---
    let sceneYaw = 0;
    let scenePitch = 0;
    let sceneZoom = 1.0;

    function getSceneRotMat3() {
      const qY = quatFromAxisAngle(0, 1, 0, sceneYaw);
      const qX = quatFromAxisAngle(1, 0, 0, scenePitch);
      return quatToMat3(quatMultiply(qY, qX));
    }

    function focusDisksAt(clientX, clientY, immediate) {
      const aspect = window.innerWidth / window.innerHeight;
      const ndcX = ((clientX / window.innerWidth) * 2 - 1) * aspect;
      const ndcY = 1 - (clientY / window.innerHeight) * 2;
      const camZ = (2.2 + 0.75 * (Math.max(state.gridCols, state.gridRows) - 1)) / Math.max(0.25, sceneZoom);

      const m = getSceneRotMat3();
      const ro = [m[6] * camZ, m[7] * camZ, m[8] * camZ];
      const rdx = m[0] * ndcX + m[3] * ndcY + m[6] * -1.65;
      const rdy = m[1] * ndcX + m[4] * ndcY + m[7] * -1.65;
      const rdz = m[2] * ndcX + m[5] * ndcY + m[8] * -1.65;
      const len = Math.hypot(rdx, rdy, rdz);
      const rd = [rdx / len, rdy / len, rdz / len];

      const focusZ = state.focusZ;
      const tFocus = Math.abs(rd[2]) > 1e-4 ? (focusZ - ro[2]) / rd[2] : camZ;
      const fx = ro[0] + rd[0] * tFocus;
      const fy = ro[1] + rd[1] * tFocus;

      const now = performance.now();
      const centers = getDiskCenters();
      const groupSize = Math.max(1, state.focusGroupSize);
      const maxGroupIdx = Math.floor(Math.max(0, centers.length - 1) / groupSize);
      const cascadeMs = state.focusCascade * 1000;
      const holdUntil = now + (immediate ? 0 : state.duration * 1000 + maxGroupIdx * cascadeMs) + state.focusPause * 1000;
      const shuffled = !immediate && state.focusCascade > 0 ? getShuffledIndices(centers.length) : null;

      for (let idx = 0; idx < centers.length; idx++) {
        const [cx, cy] = centers[idx];

        const dx = fx - cx;
        const dy = fy - cy;
        const dz = focusZ;
        const dLen = Math.hypot(dx, dy, dz) || 1;
        const dir = [dx / dLen, dy / dLen, dz / dLen];
        const targetQ = quatFromTo([0, 0, 1], dir);

        if (!immediate) {
          disks[idx].startQuat = [...disks[idx].currentQuat];
          disks[idx].targetQuat = targetQ;
          disks[idx].isTransitioning = true;
          disks[idx].startTime = now;
          disks[idx].hasExtraSpin = false;
        } else if (disks[idx].isTransitioning) {
          disks[idx].targetQuat = targetQ;
        } else {
          disks[idx].currentQuat = targetQ;
        }
        disks[idx].pausedUntil = holdUntil;
      }

      if (shuffled) {
        for (let k = 0; k < centers.length; k++) {
          const diskIdx = shuffled[k];
          const groupIdx = Math.floor(k / groupSize);
          disks[diskIdx].startTime = now + groupIdx * cascadeMs;
        }
      }

      lastTriggerTime = holdUntil - state.interval * 1000;
      isFirstRotation = true;
    }

    const activePointers = new Map();
    let lastTwoFingerMid = null;
    let lastTwoFingerDist = null;
    let twoFingerMode = null;
    let multiFingerActive = false;

    canvas.addEventListener("pointerdown", (e) => {
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      canvas.setPointerCapture(e.pointerId);

      if (activePointers.size === 1 && !multiFingerActive) {
        focusDisksAt(e.clientX, e.clientY, false);
        lastTwoFingerMid = null;
        lastTwoFingerDist = null;
      } else if (activePointers.size >= 2) {
        multiFingerActive = true;
        twoFingerMode = null;
        const pts = Array.from(activePointers.values());
        lastTwoFingerMid = { x: (pts[0].x + pts[1].x) * 0.5, y: (pts[0].y + pts[1].y) * 0.5 };
        lastTwoFingerDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      }
    });

    canvas.addEventListener("pointermove", (e) => {
      if (!activePointers.has(e.pointerId)) return;
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (activePointers.size === 1 && !multiFingerActive) {
        focusDisksAt(e.clientX, e.clientY, true);
      } else if (activePointers.size === 2 && lastTwoFingerMid) {
        const pts = Array.from(activePointers.values());
        const midX = (pts[0].x + pts[1].x) * 0.5;
        const midY = (pts[0].y + pts[1].y) * 0.5;
        const dx = midX - lastTwoFingerMid.x;
        const dy = midY - lastTwoFingerMid.y;
        lastTwoFingerMid = { x: midX, y: midY };

        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const dDist = lastTwoFingerDist ? dist - lastTwoFingerDist : 0;

        if (!twoFingerMode) {
          const midMove = Math.hypot(dx, dy);
          const distMove = Math.abs(dDist);
          if (midMove > 4 || distMove > 4) {
            twoFingerMode = distMove > midMove * 1.2 ? "zoom" : "rotate";
          }
        }

        if (twoFingerMode === "rotate") {
          sceneYaw -= dx * 0.006;
          scenePitch = Math.max(-1.45, Math.min(1.45, scenePitch - dy * 0.006));
        } else if (twoFingerMode === "zoom" && lastTwoFingerDist && lastTwoFingerDist > 1) {
          sceneZoom = Math.max(0.4, Math.min(3.0, sceneZoom * (dist / lastTwoFingerDist)));
        }
        lastTwoFingerDist = dist;
      }
    });

    function removePointer(e) {
      activePointers.delete(e.pointerId);
      if (activePointers.size < 2) {
        lastTwoFingerMid = null;
        lastTwoFingerDist = null;
        twoFingerMode = null;
      }
      if (activePointers.size === 0) {
        multiFingerActive = false;
      }
    }

    canvas.addEventListener("pointerup", removePointer);
    canvas.addEventListener("pointercancel", removePointer);

    canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        if (e.ctrlKey) {
          sceneZoom = Math.max(0.4, Math.min(3.0, sceneZoom * Math.exp(-e.deltaY * 0.01)));
        } else {
          sceneYaw -= e.deltaX * 0.004;
          scenePitch = Math.max(-1.45, Math.min(1.45, scenePitch - e.deltaY * 0.004));
        }
      },
      { passive: false }
    );

    syncUI();

  });

  const STORAGE_KEY = "disks_saved_configs_v1";
  const configsListEl = document.getElementById("configs-list");
  const btnExportConfig = document.getElementById("btn-export-config");
  const btnDeleteConfig = document.getElementById("btn-delete-config");
  let defaultJsonConfig = null;
  let selectedConfigName = "Default";

  function updateConfigButtons() {
    if (btnExportConfig) btnExportConfig.disabled = selectedConfigName === null;
    if (btnDeleteConfig) {
      btnDeleteConfig.disabled = selectedConfigName === null || selectedConfigName === "Default";
    }
  }

  function clearSelectedConfig() {
    if (selectedConfigName !== null) {
      selectedConfigName = null;
      renderConfigsList();
    }
    updateConfigButtons();
  }

  function getSavedConfigs() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  function setSavedConfigs(list) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    } catch (err) {
      console.error("Failed to save configs:", err);
    }
  }

  function renderConfigsList() {
    if (!configsListEl) return;
    configsListEl.innerHTML = "";

    const defaultItem = document.createElement("div");
    defaultItem.className = "config-item" + (selectedConfigName === "Default" ? " active" : "");
    const defaultBtn = document.createElement("button");
    defaultBtn.className = "config-item-btn";
    defaultBtn.textContent = "Default";
    defaultBtn.addEventListener("click", () => {
      selectedConfigName = "Default";
      if (defaultJsonConfig) {
        applyConfig(defaultJsonConfig, "default.json");
      } else {
        Object.assign(state, DEFAULTS);
        state.lightColors = [...DEFAULTS.lightColors];
        assignDiskLightColors();
        syncUI();
      }
      renderConfigsList();
      updateConfigButtons();
    });
    defaultItem.appendChild(defaultBtn);
    configsListEl.appendChild(defaultItem);

    const saved = getSavedConfigs();
    saved.forEach((entry) => {
      const item = document.createElement("div");
      item.className = "config-item" + (selectedConfigName === entry.name ? " active" : "");

      const btn = document.createElement("button");
      btn.className = "config-item-btn";
      btn.textContent = entry.name;
      btn.addEventListener("click", () => {
        selectedConfigName = entry.name;
        applyConfig(entry.config, entry.name);
        renderConfigsList();
        updateConfigButtons();
      });
      item.appendChild(btn);

      configsListEl.appendChild(item);
    });
    updateConfigButtons();
  }

  document.getElementById("btn-save-config").addEventListener("click", () => {
    const saved = getSavedConfigs();
    const name = prompt("Configuration name:", `Config ${saved.length + 1}`);
    if (!name || !name.trim()) return;
    const trimmed = name.trim();
    const snapshot = JSON.parse(JSON.stringify(state));
    const existingIdx = saved.findIndex((c) => c.name === trimmed);
    if (existingIdx >= 0) {
      saved[existingIdx].config = snapshot;
    } else {
      saved.push({ name: trimmed, config: snapshot });
    }
    selectedConfigName = trimmed;
    setSavedConfigs(saved);
    renderConfigsList();
  });

  document.getElementById("btn-delete-config").addEventListener("click", () => {
    if (!selectedConfigName) return;
    const saved = getSavedConfigs();
    const next = saved.filter((c) => c.name !== selectedConfigName);
    if (next.length !== saved.length) {
      setSavedConfigs(next);
      selectedConfigName = null;
      renderConfigsList();
    }
  });

  document.getElementById("btn-export-config").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "config.json";
    a.click();
    URL.revokeObjectURL(url);
  });

  renderConfigsList();

  const fileInput = document.getElementById("file-load-config");
  document.getElementById("btn-load-config").addEventListener("click", () => {
    fileInput.value = "";
    fileInput.click();
  });

  function applyConfig(parsed, sourceName) {
    if (!parsed || typeof parsed !== "object") return;
    const unrecognized = Object.keys(parsed).filter(
      (k) => !Object.prototype.hasOwnProperty.call(DEFAULTS, k)
    );
    const missing = [];

    for (const key of paramKeys) {
      if (Object.prototype.hasOwnProperty.call(parsed, key)) {
        state[key] = key === "lightColors" && Array.isArray(parsed[key]) && parsed[key].length > 0
          ? [...parsed[key]]
          : parsed[key];
      } else {
        state[key] = key === "lightColors" ? [...DEFAULTS.lightColors] : DEFAULTS[key];
        missing.push(key);
      }
    }
    assignDiskLightColors();
    syncUI();

    if (unrecognized.length > 0 || missing.length > 0) {
      const parts = [`Loaded ${sourceName} with notices:`];
      if (unrecognized.length > 0) {
        parts.push(`Unrecognized parameters: ${unrecognized.join(", ")}`);
      }
      if (missing.length > 0) {
        parts.push(`Missing parameters (using defaults): ${missing.join(", ")}`);
      }
      alert(parts.join("\n\n"));
    }
  }

  fileInput.addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        applyConfig(parsed, file.name);
      } catch (err) {
        console.error("Invalid configuration file:", err);
      }
    };
    reader.readAsText(file);
  });
  function quatFromTo(from, to) {
    const dot = from[0] * to[0] + from[1] * to[1] + from[2] * to[2];
    if (dot < -0.999999) {
      return [0, 1, 0, 0];
    }
    if (dot > 0.999999) {
      return [0, 0, 0, 1];
    }
    const cx = from[1] * to[2] - from[2] * to[1];
    const cy = from[2] * to[0] - from[0] * to[2];
    const cz = from[0] * to[1] - from[1] * to[0];
    const w = 1 + dot;
    const len = Math.hypot(cx, cy, cz, w);
    return [cx / len, cy / len, cz / len, w / len];
  }

  // --- Scene Orbit (2-finger drag / scroll) & 1-Finger Follow ---
  let sceneYaw = 0;
  let scenePitch = 0;
  let sceneZoom = 1.0;

  function getSceneRotMat3() {
    const qY = quatFromAxisAngle(0, 1, 0, sceneYaw);
    const qX = quatFromAxisAngle(1, 0, 0, scenePitch);
    return quatToMat3(quatMultiply(qY, qX));
  }

  function focusDisksAt(clientX, clientY, immediate) {
    const aspect = window.innerWidth / window.innerHeight;
    const ndcX = ((clientX / window.innerWidth) * 2 - 1) * aspect;
    const ndcY = 1 - (clientY / window.innerHeight) * 2;
    const camZ = (2.2 + 0.75 * (Math.max(state.gridCols, state.gridRows) - 1)) / Math.max(0.25, sceneZoom);

    const m = getSceneRotMat3();
    const ro = [m[6] * camZ, m[7] * camZ, m[8] * camZ];
    const rdx = m[0] * ndcX + m[3] * ndcY + m[6] * -1.65;
    const rdy = m[1] * ndcX + m[4] * ndcY + m[7] * -1.65;
    const rdz = m[2] * ndcX + m[5] * ndcY + m[8] * -1.65;
    const len = Math.hypot(rdx, rdy, rdz);
    const rd = [rdx / len, rdy / len, rdz / len];

    const focusZ = state.focusZ;
    const tFocus = Math.abs(rd[2]) > 1e-4 ? (focusZ - ro[2]) / rd[2] : camZ;
    const fx = ro[0] + rd[0] * tFocus;
    const fy = ro[1] + rd[1] * tFocus;

    const now = performance.now();
    const centers = getDiskCenters();
    const groupSize = Math.max(1, state.focusGroupSize);
    const maxGroupIdx = Math.floor(Math.max(0, centers.length - 1) / groupSize);
    const cascadeMs = state.focusCascade * 1000;
    const holdUntil = now + (immediate ? 0 : state.duration * 1000 + maxGroupIdx * cascadeMs) + state.focusPause * 1000;
    const shuffled = !immediate && state.focusCascade > 0 ? getShuffledIndices(centers.length) : null;

    for (let idx = 0; idx < centers.length; idx++) {
      const [cx, cy] = centers[idx];

      const dx = fx - cx;
      const dy = fy - cy;
      const dz = focusZ;
      const dLen = Math.hypot(dx, dy, dz) || 1;
      const dir = [dx / dLen, dy / dLen, dz / dLen];
      const targetQ = quatFromTo([0, 0, 1], dir);

      if (!immediate) {
        disks[idx].startQuat = [...disks[idx].currentQuat];
        disks[idx].targetQuat = targetQ;
        disks[idx].isTransitioning = true;
        disks[idx].startTime = now;
        disks[idx].hasExtraSpin = false;
      } else if (disks[idx].isTransitioning) {
        disks[idx].targetQuat = targetQ;
      } else {
        disks[idx].currentQuat = targetQ;
      }
      disks[idx].pausedUntil = holdUntil;
    }

    if (shuffled) {
      for (let k = 0; k < centers.length; k++) {
        const diskIdx = shuffled[k];
        const groupIdx = Math.floor(k / groupSize);
        disks[diskIdx].startTime = now + groupIdx * cascadeMs;
      }
    }

    lastTriggerTime = holdUntil - state.interval * 1000;
    isFirstRotation = true;
  }

  const activePointers = new Map();
  let lastTwoFingerMid = null;
  let lastTwoFingerDist = null;
  let twoFingerMode = null;
  let multiFingerActive = false;

  canvas.addEventListener("pointerdown", (e) => {
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    canvas.setPointerCapture(e.pointerId);

    if (activePointers.size === 1 && !multiFingerActive) {
      focusDisksAt(e.clientX, e.clientY, false);
      lastTwoFingerMid = null;
      lastTwoFingerDist = null;
    } else if (activePointers.size >= 2) {
      multiFingerActive = true;
      twoFingerMode = null;
      const pts = Array.from(activePointers.values());
      lastTwoFingerMid = { x: (pts[0].x + pts[1].x) * 0.5, y: (pts[0].y + pts[1].y) * 0.5 };
      lastTwoFingerDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    }
  });

  canvas.addEventListener("pointermove", (e) => {
    if (!activePointers.has(e.pointerId)) return;
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointers.size === 1 && !multiFingerActive) {
      focusDisksAt(e.clientX, e.clientY, true);
    } else if (activePointers.size === 2 && lastTwoFingerMid) {
      const pts = Array.from(activePointers.values());
      const midX = (pts[0].x + pts[1].x) * 0.5;
      const midY = (pts[0].y + pts[1].y) * 0.5;
      const dx = midX - lastTwoFingerMid.x;
      const dy = midY - lastTwoFingerMid.y;
      lastTwoFingerMid = { x: midX, y: midY };

      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const dDist = lastTwoFingerDist ? dist - lastTwoFingerDist : 0;

      if (!twoFingerMode) {
        const midMove = Math.hypot(dx, dy);
        const distMove = Math.abs(dDist);
        if (midMove > 4 || distMove > 4) {
          twoFingerMode = distMove > midMove * 1.2 ? "zoom" : "rotate";
        }
      }

      if (twoFingerMode === "rotate") {
        sceneYaw -= dx * 0.006;
        scenePitch = Math.max(-1.45, Math.min(1.45, scenePitch - dy * 0.006));
      } else if (twoFingerMode === "zoom" && lastTwoFingerDist && lastTwoFingerDist > 1) {
        sceneZoom = Math.max(0.4, Math.min(3.0, sceneZoom * (dist / lastTwoFingerDist)));
      }
      lastTwoFingerDist = dist;
    }
  });

  function removePointer(e) {
    activePointers.delete(e.pointerId);
    if (activePointers.size < 2) {
      lastTwoFingerMid = null;
      lastTwoFingerDist = null;
      twoFingerMode = null;
    }
    if (activePointers.size === 0) {
      multiFingerActive = false;
    }
  }

  canvas.addEventListener("pointerup", removePointer);
  canvas.addEventListener("pointercancel", removePointer);

  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      if (e.ctrlKey) {
        sceneZoom = Math.max(0.4, Math.min(3.0, sceneZoom * Math.exp(-e.deltaY * 0.01)));
      } else {
        sceneYaw -= e.deltaX * 0.004;
        scenePitch = Math.max(-1.45, Math.min(1.45, scenePitch - e.deltaY * 0.004));
      }
    },
    { passive: false }
  );

  syncUI();

  let manifestData = null;

  async function populateDefaultsFromManifest(force) {
    if (!manifestData || !Array.isArray(manifestData.presets)) return;
    const hasExisting = localStorage.getItem(STORAGE_KEY) !== null;
    if (!force && hasExisting) return;

    const defaultFile = manifestData.default || "default.json";
    const populated = [];
    for (const entry of manifestData.presets) {
      if (!entry || !entry.file || entry.file === defaultFile) continue;
      try {
        const res = await fetch(`defaults/${entry.file}`, { cache: "no-store" });
        if (res.ok) {
          const cfg = await res.json();
          populated.push({ name: entry.name || entry.file, config: cfg });
        }
      } catch (err) {
        console.error("Failed to load preset:", entry.file, err);
      }
    }
    setSavedConfigs(populated);
    renderConfigsList();
  }

  document.getElementById("btn-reset-configs").addEventListener("click", async () => {
    await populateDefaultsFromManifest(true);
    selectedConfigName = "Default";
    if (defaultJsonConfig) {
      applyConfig(defaultJsonConfig, "default.json");
    } else {
      Object.assign(state, DEFAULTS);
      state.lightColors = [...DEFAULTS.lightColors];
      assignDiskLightColors();
      syncUI();
    }
    renderConfigsList();
    updateConfigButtons();
  });

  fetch("defaults/manifest.json", { cache: "no-store" })
    .then((res) => (res.ok ? res.json() : null))
    .then(async (manifest) => {
      if (!manifest) return;
      manifestData = manifest;
      const defaultFile = manifest.default || "default.json";
      try {
        const res = await fetch(`defaults/${defaultFile}`, { cache: "no-store" });
        if (res.ok) {
          const parsed = await res.json();
          defaultJsonConfig = parsed;
          applyConfig(parsed, defaultFile);
        }
      } catch { }
      await populateDefaultsFromManifest(false);
    })
    .catch(() => { })
    .finally(() => {
      startIntroFade();
    });
})();
