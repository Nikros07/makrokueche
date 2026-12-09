// Radar-Diagramm (Makro-Profil). Reine Funktionen, keine DOM- oder Node-APIs, keine Mutation der Eingaben.

import { round1 } from "./macros.js";

// Reihenfolge = im Uhrzeigersinn ab 12 Uhr.
export const RADAR_AXES = [
  { key: "kcal", label: "Energie", unit: "kcal" },
  { key: "protein", label: "Eiweiß", unit: "g" },
  { key: "fat", label: "Fett", unit: "g" },
  { key: "carbs", label: "Kohlenhydrate", unit: "g" },
  { key: "fiber", label: "Ballaststoffe", unit: "g" },
  { key: "satiety", label: "Sättigung", unit: "g/100 kcal" },
];

// g (Eiweiß + Ballaststoffe) je 100 kcal entsprechen 100 %.
export const SATIETY_REF = 12;
// Äußerer Ring = 150 % des Ziels.
export const RADAR_MAX = 1.5;

// Fehlende oder ungültige Werte zählen als 0.
function num(x) {
  const n = typeof x === "string" ? Number(x.replace(",", ".")) : Number(x);
  return Number.isFinite(n) ? n : 0;
}

function de(n, minDigits, maxDigits) {
  const v = n === 0 ? 0 : n; // -0 vermeiden
  return new Intl.NumberFormat("de-DE", {
    minimumFractionDigits: minDigits,
    maximumFractionDigits: maxDigits,
  }).format(v);
}

export function satietyScore(m) {
  const src = m || {};
  const kcal = num(src.kcal);
  if (kcal <= 0) return 0;
  return round1(((num(src.protein) + num(src.fiber)) / kcal) * 100);
}

export function fiberTarget(kcal) {
  return Math.max(1, Math.round((14 * num(kcal)) / 1000));
}

function displayValue(key, value) {
  if (key === "kcal") return `${de(Math.round(value), 0, 0)} kcal`;
  if (key === "satiety") return `${de(round1(value), 1, 1)} g/100 kcal`;
  if (key === "fiber") {
    const r = round1(value);
    return r < 10 ? `${de(r, 1, 1)} g` : `${de(Math.round(r), 0, 0)} g`;
  }
  return `${de(Math.round(value), 0, 0)} g`;
}

export function radarValues(macros, target) {
  const m = macros || {};
  const t = target || {};
  const fiberGoal = t.fiber == null ? fiberTarget(t.kcal) : num(t.fiber);

  const axes = RADAR_AXES.map((axis) => {
    let value;
    let goal;
    if (axis.key === "satiety") {
      value = satietyScore(m);
      goal = SATIETY_REF;
    } else {
      value = num(m[axis.key]);
      goal = axis.key === "fiber" ? fiberGoal : num(t[axis.key]);
    }
    const ratio = goal > 0 ? value / goal : 1;
    const ratioClamped = Math.min(Math.max(ratio, 0), RADAR_MAX);
    return {
      key: axis.key,
      label: axis.label,
      unit: axis.unit,
      value,
      target: goal,
      ratio,
      ratioClamped,
      display: displayValue(axis.key, value),
    };
  });

  return { maxRatio: RADAR_MAX, axes };
}
