"use strict";

// A teaching model, not Monty inference. All sampled observations live here.
// Coordinates are in the mug's fixed SVG frame; the screen pose never edits them.
const POINTS = [
  { id: "rim-left", x: 180, y: 88, nx: -.6, ny: -.8, type: "rim", place: "Top-left rim" },
  { id: "rim-top", x: 250, y: 68, nx: 0, ny: -1, type: "rim", place: "Top of the rim" },
  { id: "rim-right", x: 320, y: 88, nx: .6, ny: -.8, type: "rim", place: "Top-right rim" },
  { id: "handle-top", x: 356, y: 130, nx: .3, ny: -.95, type: "handle", place: "Upper handle" },
  { id: "handle-outer", x: 390, y: 174, nx: 1, ny: 0, type: "handle", place: "Outer handle" },
  { id: "handle-low", x: 356, y: 220, nx: .4, ny: .92, type: "handle", place: "Lower handle" },
  { id: "side-right", x: 321, y: 250, nx: 1, ny: .1, type: "surface", place: "Lower-right side" },
  { id: "base-right", x: 300, y: 305, nx: .6, ny: .8, type: "base", place: "Bottom-right edge" },
  { id: "base-middle", x: 250, y: 319, nx: 0, ny: 1, type: "base", place: "Bottom of the mug" },
  { id: "base-left", x: 200, y: 305, nx: -.6, ny: .8, type: "base", place: "Bottom-left edge" },
  { id: "side-left-low", x: 180, y: 250, nx: -1, ny: .1, type: "surface", place: "Lower-left side" },
  { id: "side-left-high", x: 175, y: 170, nx: -1, ny: 0, type: "surface", place: "Upper-left side" },
];
const FEATURES = {
  rim: { name: "Curved rim", color: "#efad76" },
  surface: { name: "Smooth surface", color: "#c2d99b" },
  handle: { name: "Handle curve", color: "#c8b6e2" },
  base: { name: "Rounded base", color: "#e7d08c" },
};
// These illustrative connections are shown only after BOTH endpoints are visited.
const EDGES = POINTS.map((_, i) => [i, (i + 1) % POINTS.length]).concat([[2, 6]]);
const LABELS = {
  rim: { x: 188, y: 39, anchor: "start" },
  surface: { x: 157, y: 216, anchor: "end" },
  handle: { x: 382, y: 272, anchor: "middle" },
  base: { x: 250, y: 354, anchor: "middle" },
};
const $ = (id) => document.getElementById(id);
const SVG_NS = "http://www.w3.org/2000/svg";
const state = { visited: new Set(), current: null, trail: [], rotation: 0, moved: false, dragging: false, listMode: false };
const sensorPosition = { x: 102, y: 255 };
let sensorAnimation = null;
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

function svgElement(tag, attributes = {}) {
  const element = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
}

function announce(message) {
  $("announcement").textContent = message;
}

// Build the accessible sample targets once. Click, touch, and keyboard use record().
for (const [index, point] of POINTS.entries()) {
  const target = svgElement("g", {
    id: `target-${point.id}`, class: "target", transform: `translate(${point.x} ${point.y})`,
    role: "button", tabindex: "0", "aria-label": `Explore ${point.place.toLowerCase()}`, "aria-pressed": "false",
  });
  target.append(svgElement("circle", { r: 19, class: "target-hit" }));
  target.append(svgElement("circle", { r: 6, class: "target-ring" }));
  target.append(svgElement("circle", { r: 1.7, class: "target-dot" }));
  target.addEventListener("click", () => visit(index));
  target.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      visit(index);
    }
  });
  $("visit-targets").append(target);
}

function moveSensor(x, y) {
  sensorPosition.x = x;
  sensorPosition.y = y;
  $("sensor").setAttribute("transform", `translate(${x} ${y})`);
  // This patch is a close-up of the same geometry, expressed in object coordinates.
  $("patch-mug").setAttribute("transform", `translate(${-x} ${-y})`);
}

// Only one short animation can run at a time. Reset and direct dragging cancel it.
function stopSensorAnimation() {
  if (sensorAnimation !== null) cancelAnimationFrame(sensorAnimation);
  sensorAnimation = null;
}

function visit(index) {
  stopSensorAnimation();
  const point = POINTS[index];
  const start = { ...sensorPosition };
  const startTime = performance.now();
  const duration = reducedMotion.matches ? 0 : 330;
  function step(now) {
    const t = duration ? Math.min(1, (now - startTime) / duration) : 1;
    const eased = 1 - Math.pow(1 - t, 3);
    moveSensor(start.x + (point.x - start.x) * eased, start.y + (point.y - start.y) * eased);
    if (t < 1) sensorAnimation = requestAnimationFrame(step);
    else { sensorAnimation = null; record(index); }
  }
  sensorAnimation = requestAnimationFrame(step);
}

function record(index) {
  const point = POINTS[index];
  const isNew = !state.visited.has(index);
  state.current = index;
  state.visited.add(index);
  $("drag-hint").style.opacity = "0";
  if (state.trail.at(-1) !== index) {
    state.trail.push(index);
    $("sensor-trail").setAttribute("d", state.trail.map((i, n) => `${n ? "L" : "M"}${POINTS[i].x} ${POINTS[i].y}`).join(" "));
  }
  for (const [i, p] of POINTS.entries()) {
    const target = $(`target-${p.id}`);
    target.classList.toggle("visited", state.visited.has(i));
    target.classList.toggle("active", i === index);
    target.setAttribute("aria-pressed", String(state.visited.has(i)));
  }
  if (isNew) addMapPoint(index);
  for (const node of $("map-points").children) node.classList.toggle("current", node.id === `map-${point.id}`);
  updateObservation(point, isNew);
  updateProgress();
  updateFeatureList();
  const prefix = isNew ? "New observation." : "Revisited a known place. No duplicate added.";
  announce(`${prefix} ${FEATURES[point.type].name} at ${point.place.toLowerCase()}. ${state.visited.size} of ${POINTS.length} places explored.${state.visited.size === POINTS.length && isNew ? " You built a model by exploring. Try turning the mug." : ""}`);
}

function addMapPoint(index) {
  const point = POINTS[index];
  const color = FEATURES[point.type].color;
  const group = svgElement("g", { id: `map-${point.id}`, class: "map-point" });
  group.append(svgElement("circle", { cx: point.x, cy: point.y, r: 12, fill: color, class: "point-halo" }));
  group.append(svgElement("line", { x1: point.x, y1: point.y, x2: point.x + point.nx * 22, y2: point.y + point.ny * 22, stroke: color, class: "map-normal", "marker-end": "url(#normal-arrow)" }));
  group.append(svgElement("circle", { cx: point.x, cy: point.y, r: 5.5, fill: color }));
  $("map-points").append(group);
  for (const [a, b] of EDGES) {
    const id = `edge-${a}-${b}`;
    if (!state.visited.has(a) || !state.visited.has(b) || $(id)) continue;
    $("map-links").append(svgElement("line", {
      id, x1: POINTS[a].x, y1: POINTS[a].y, x2: POINTS[b].x, y2: POINTS[b].y,
      stroke: FEATURES[POINTS[b].type].color, class: "map-link",
    }));
  }
  if (!$(`label-${point.type}`)) {
    const label = LABELS[point.type];
    const line = svgElement("line", { x1: point.x, y1: point.y, x2: label.x, y2: label.y + 5, stroke: color, class: "map-label-line" });
    const text = svgElement("text", { id: `label-${point.type}`, x: label.x, y: label.y, fill: color, "text-anchor": label.anchor, class: "map-label" });
    text.textContent = FEATURES[point.type].name.toLowerCase();
    $("map-labels").append(line, text);
  }
}

function coordinates(point) {
  // SVG y increases downwards; the object frame's y increases upwards.
  return { x: ((point.x - 250) / 100).toFixed(2), y: ((200 - point.y) / 100).toFixed(2) };
}

function updateObservation(point, isNew) {
  const feature = FEATURES[point.type].name;
  const location = coordinates(point);
  $("patch-status").textContent = isNew ? "New observation" : "Known place";
  $("patch-svg").setAttribute("aria-label", `Local sensor view: ${feature.toLowerCase()} at ${point.place.toLowerCase()}.`);
  $("feature-value").textContent = feature;
  $("location-value").textContent = point.place;
  $("coordinate-value").textContent = `x ${location.x}   y ${location.y}`;
  $("knowledge-value").textContent = `${feature}, ${point.place.toLowerCase()}.`;
  const strip = document.querySelector(".observation-strip");
  strip.classList.remove("observed");
  void strip.offsetWidth; // Restart the single observation animation.
  strip.classList.add("observed");
}

function updateProgress() {
  const count = state.visited.size;
  const complete = count === POINTS.length;
  $("progress-text").textContent = `${count} / ${POINTS.length} places explored`;
  $("progress-fill").style.width = `${count / POINTS.length * 100}%`;
  document.querySelector(".progress-track").setAttribute("aria-valuenow", count);
  $("map-counter").textContent = String(count).padStart(2, "0");
  $("empty-map").hidden = count > 0 || state.listMode;
  $("completion").hidden = !complete;
  $("step-number").textContent = complete ? "02" : "01";
  $("step-title").textContent = complete ? "Now test the reference frame" : "Explore the object";
  $("map-heading").textContent = complete ? "Features. Places. A familiar shape." : "A little more of the story.";
  $("next-place").innerHTML = complete ? 'Revisit a place <span aria-hidden="true">↻</span>' : 'Explore next place <span aria-hidden="true">→</span>';
  $("map-svg").setAttribute("aria-label", count ? `Object-centered map with ${count} observations: ${Array.from(state.visited, i => `${FEATURES[POINTS[i].type].name} at ${POINTS[i].place.toLowerCase()}`).join("; ")}.` : "An empty object-centered map. Explore the mug to add observations.");
}

function updateFeatureList() {
  $("feature-items").replaceChildren();
  for (const [type, feature] of Object.entries(FEATURES)) {
    const count = Array.from(state.visited).filter(i => POINTS[i].type === type).length;
    if (!count) continue;
    const row = document.createElement("div");
    row.className = "feature-row";
    const name = document.createElement("span");
    name.textContent = feature.name;
    name.style.color = feature.color;
    const total = document.createElement("span");
    total.textContent = `× ${count}`;
    row.append(name, total);
    $("feature-items").append(row);
  }
  $("feature-list-note").innerHTML = state.visited.size ? "A list tells you <em>what</em> you found.<br>A map tells you how it fits together." : "No features yet.<br>Explore a place on the mug to begin.";
}

function setMapMode(listMode) {
  state.listMode = listMode;
  $("feature-list").hidden = !listMode;
  $("map-svg").style.visibility = listMode ? "hidden" : "visible";
  $("map-svg").setAttribute("aria-hidden", String(listMode));
  $("map-legend").hidden = listMode;
  $("empty-map").hidden = state.visited.size > 0 || listMode;
  $("spatial-tab").classList.toggle("active", !listMode);
  $("list-tab").classList.toggle("active", listMode);
  $("spatial-tab").setAttribute("aria-pressed", String(!listMode));
  $("list-tab").setAttribute("aria-pressed", String(listMode));
  $("map-note").innerHTML = listMode ? "Same features. Missing relationships.<br><span>Where is the handle relative to the rim?</span>" : "Locations belong to the object.<br><span>Short arrows show local surface direction.</span>";
}

// Convert pointer positions through the inverse of the mug's live screen transform.
// This continues to work after rotation, translation, and responsive resizing.
function objectPosition(event) {
  const matrix = $("world-transform").getScreenCTM();
  if (!matrix) return null;
  return new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
}

function dragTo(event) {
  const position = objectPosition(event);
  if (!position) return;
  const x = Math.max(45, Math.min(455, position.x));
  const y = Math.max(35, Math.min(355, position.y));
  moveSensor(x, y);
  const nearest = POINTS.findIndex(p => Math.hypot(p.x - x, p.y - y) < 21);
  if (nearest >= 0) {
    if (state.current !== nearest || $("patch-status").textContent === "Between sample places") record(nearest);
  } else {
    $("patch-status").textContent = "Between sample places";
    $("patch-svg").setAttribute("aria-label", "Sensor close-up between the predefined sample places.");
    $("feature-value").textContent = "Move to a ring";
    $("location-value").textContent = "No sampled location";
    $("coordinate-value").textContent = "x —   y —";
    $("knowledge-value").textContent = "Your learned map stays saved.";
  }
}

$("object-svg").addEventListener("pointerdown", (event) => {
  if (event.button !== 0 || state.dragging) return;
  const position = objectPosition(event);
  if (!position) return;
  const onSensor = Math.hypot(position.x - sensorPosition.x, position.y - sensorPosition.y) < 30;
  const onPoint = POINTS.some(p => Math.hypot(p.x - position.x, p.y - position.y) < 21);
  if (!onSensor && !onPoint) return;
  event.preventDefault();
  stopSensorAnimation();
  state.dragging = true;
  $("object-svg").classList.add("dragging");
  $("object-svg").setPointerCapture(event.pointerId);
  dragTo(event);
});
$("object-svg").addEventListener("pointermove", (event) => { if (state.dragging) dragTo(event); });
function endDrag() {
  state.dragging = false;
  $("object-svg").classList.remove("dragging");
}
$("object-svg").addEventListener("pointerup", endDrag);
$("object-svg").addEventListener("pointercancel", endDrag);
$("object-svg").addEventListener("lostpointercapture", endDrag);

function updatePose() {
  // Scale only the outside-world view so a rotated mug stays within its viewport.
  // The saved map points and their surface directions remain untouched.
  const rotated = state.rotation % 360 !== 0;
  $("world-transform").style.transform = `translate(${state.moved ? -48 : 0}px, ${state.moved ? 12 : 0}px) rotate(${state.rotation}deg) scale(${rotated ? .8 : 1})`;
  $("pose-status").textContent = `${state.rotation % 360}° · ${state.moved ? "shifted position" : "original position"}`;
  $("turn-explanation").textContent = state.rotation || state.moved ? "The mug’s screen pose changed. Its saved object coordinates did not. Keep exploring — new observations still land in the same map." : "Turn or move the mug. Its features still belong in the same places on its map.";
  if (state.current !== null) {
    const location = coordinates(POINTS[state.current]);
    announce(`Mug pose changed. The latest learned location is still x ${location.x}, y ${location.y} in the object's frame.`);
  }
}

function turnMug() {
  state.rotation += 45;
  $("show-frame").checked = true;
  $("object-frame").classList.add("visible");
  setMapMode(false);
  updatePose();
}

function reset() {
  stopSensorAnimation();
  endDrag();
  state.visited.clear();
  state.current = null;
  state.trail = [];
  state.rotation = 0;
  state.moved = false;
  for (const id of ["map-links", "map-points", "map-labels"]) $(id).replaceChildren();
  for (const target of $("visit-targets").children) {
    target.classList.remove("visited", "active");
    target.setAttribute("aria-pressed", "false");
  }
  $("sensor-trail").setAttribute("d", "");
  $("drag-hint").style.opacity = "1";
  $("show-frame").checked = false;
  $("object-frame").classList.remove("visible");
  moveSensor(102, 255);
  $("patch-status").textContent = "Ready to explore";
  $("patch-svg").setAttribute("aria-label", "Local sensor view. No contact yet.");
  $("feature-value").textContent = "What will you find?";
  $("location-value").textContent = "A place on the mug";
  $("coordinate-value").textContent = "x —   y —";
  $("knowledge-value").textContent = "A feature, anchored in space.";
  document.querySelector(".observation-strip").classList.remove("observed");
  setMapMode(false);
  updatePose();
  updateProgress();
  updateFeatureList();
  announce("Map cleared. Explore a place on the mug to begin again.");
}

$("next-place").addEventListener("click", () => {
  const unvisited = POINTS.findIndex((_, i) => !state.visited.has(i));
  visit(unvisited >= 0 ? unvisited : (state.current + 1) % POINTS.length);
});
$("reset").addEventListener("click", reset);
$("show-frame").addEventListener("change", (event) => $("object-frame").classList.toggle("visible", event.target.checked));
$("spatial-tab").addEventListener("click", () => setMapMode(false));
$("list-tab").addEventListener("click", () => setMapMode(true));
$("rotate").addEventListener("click", turnMug);
$("move").addEventListener("click", () => { state.moved = !state.moved; updatePose(); });
function focusNewPose() {
  turnMug();
  $("explorer").scrollIntoView({ behavior: reducedMotion.matches ? "instant" : "smooth", block: "start" });
}
$("completion-turn").addEventListener("click", focusNewPose);
$("test-pose").addEventListener("click", focusNewPose);
updateFeatureList();
