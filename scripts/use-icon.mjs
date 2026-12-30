#!/usr/bin/env node
/**
 * Canonical 10-variant flagship icon archive & 1-command switcher for TabPipe.
 *
 * Usage:
 *   node scripts/use-icon.mjs --export-all   # Regenerates assets/icon-variants/{01..10}-*.{svg,png} + index.html
 *   node scripts/use-icon.mjs 01             # Activates variant #01..#10 across assets/logo.svg & extension/icons/*
 */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { spawn, spawnSync } from "node:child_process";
import WebSocket from "ws";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const variantsDir = path.join(root, "assets", "icon-variants");

function superellipsePath(inset = 14, exp = 4.7, steps = 128) {
  const cx = 256;
  const cy = 256;
  const r = 256 - inset;
  const pts = [];
  for (let i = 0; i < steps; i++) {
    const theta = (i / steps) * Math.PI * 2;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);
    const x = cx + r * Math.sign(cos) * Math.pow(Math.abs(cos), 2 / exp);
    const y = cy + r * Math.sign(sin) * Math.pow(Math.abs(sin), 2 / exp);
    pts.push(`${i === 0 ? "M" : "L"}${x.toFixed(2)},${y.toFixed(2)}`);
  }
  return pts.join(" ") + " Z";
}

const SQUIRCLE = superellipsePath(14, 4.7, 128);
const SQUIRCLE_INNER = superellipsePath(15.8, 4.7, 128);

function svgShadowFilter(id, dy, blur, opacity, box = "-30%", size = "160%") {
  return `<filter id="${id}" x="${box}" y="${box}" width="${size}" height="${size}">
      <feGaussianBlur in="SourceAlpha" stdDeviation="${blur}" result="b"/>
      <feOffset in="b" dx="0" dy="${dy}" result="o"/>
      <feColorMatrix in="o" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 ${opacity} 0" result="s"/>
      <feMerge><feMergeNode in="s"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>`;
}

function wrapSquircle({
  id,
  baseTop,
  baseBottom,
  topGlow,
  bottomGlow,
  topGlowOpacity = "0.45",
  bottomGlowOpacity = "0.38",
  rimTop = "#FFFFFF",
  rimTopOp = "0.38",
  rimMid = "#FFFFFF",
  rimMidOp = "0.08",
  rimBot = "#FFFFFF",
  rimBotOp = "0.18",
  defs = "",
  body = "",
}) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512" role="img" aria-label="TabPipe (${id})">
  <defs>
    <clipPath id="sq-${id}">
      <path d="${SQUIRCLE}"/>
    </clipPath>
    <linearGradient id="bg-${id}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${baseTop}"/>
      <stop offset="100%" stop-color="${baseBottom}"/>
    </linearGradient>
    <radialGradient id="tg-${id}" cx="50%" cy="4%" r="72%">
      <stop offset="0%" stop-color="${topGlow}" stop-opacity="${topGlowOpacity}"/>
      <stop offset="100%" stop-color="${topGlow}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="bglow-${id}" cx="50%" cy="96%" r="66%">
      <stop offset="0%" stop-color="${bottomGlow}" stop-opacity="${bottomGlowOpacity}"/>
      <stop offset="100%" stop-color="${bottomGlow}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="rim-${id}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${rimTop}" stop-opacity="${rimTopOp}"/>
      <stop offset="48%" stop-color="${rimMid}" stop-opacity="${rimMidOp}"/>
      <stop offset="100%" stop-color="${rimBot}" stop-opacity="${rimBotOp}"/>
    </linearGradient>
    ${svgShadowFilter(`sh-${id}`, 15, 15, 0.48)}
    ${svgShadowFilter(`sh-sm-${id}`, 8, 8, 0.34, "-25%", "150%")}
    ${defs}
  </defs>
  <g clip-path="url(#sq-${id})">
    <rect width="512" height="512" fill="url(#bg-${id})"/>
    <rect width="512" height="512" fill="url(#tg-${id})"/>
    <rect width="512" height="512" fill="url(#bglow-${id})"/>
    ${body}
  </g>
  <path d="${SQUIRCLE_INNER}" fill="none" stroke="url(#rim-${id})" stroke-width="3"/>
</svg>
`;
}

export const VARIANTS = [
  {
    id: "01",
    slug: "muse-iridescent-ribbon",
    name: "Muse 极光丝带",
    en: "Muse Iridescent Ribbon",
    tag: "Muse 流体丝绸 · 3D 幻彩折带（当前启用）",
    svg: wrapSquircle({
      id: "01",
      baseTop: "#17132E",
      baseBottom: "#06050F",
      topGlow: "#38BDF8",
      bottomGlow: "#EC4899",
      defs: `
        <linearGradient id="m1-top" x1="0" y1="0" x2="1" y2="0.9">
          <stop offset="0%" stop-color="#67E8F9"/>
          <stop offset="46%" stop-color="#3B82F6"/>
          <stop offset="100%" stop-color="#8B5CF6"/>
        </linearGradient>
        <linearGradient id="m1-bot" x1="1" y1="0.1" x2="0" y2="1">
          <stop offset="0%" stop-color="#C084FC"/>
          <stop offset="48%" stop-color="#EC4899"/>
          <stop offset="100%" stop-color="#FB7185"/>
        </linearGradient>
        <filter id="m1-aura" x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="28"/>
        </filter>
      `,
      body: `
        <ellipse cx="256" cy="256" rx="145" ry="125" fill="#8B5CF6" opacity="0.24" filter="url(#m1-aura)"/>
        <path d="M 358,218 C 386,236 386,276 358,294 L 184,386 C 146,406 108,368 134,334 C 162,298 228,270 290,246 Z"
              fill="url(#m1-bot)" filter="url(#sh-01)"/>
        <path d="M 134,178 C 108,144 146,106 184,126 L 358,218 C 386,236 386,276 358,294 C 334,308 302,296 268,274 L 160,204 C 146,195 139,185 134,178 Z"
              fill="url(#m1-top)" filter="url(#sh-01)"/>
        <path d="M 164,122 C 172,121 180,124 188,128 L 356,218 C 378,232 381,258 370,278"
              fill="none" stroke="#FFFFFF" stroke-opacity="0.62" stroke-width="3" stroke-linecap="round"/>
        <rect x="316" y="352" width="76" height="28" rx="14" fill="#F8FAFC" opacity="0.95" filter="url(#sh-sm-01)"/>
      `,
    }),
  },
  {
    id: "02",
    slug: "spatial-frosted-glass",
    name: "琉璃空间叠卡",
    en: "Spatial Frosted Glass",
    tag: "Apple / Craft 多层毛玻璃折射",
    svg: wrapSquircle({
      id: "02",
      baseTop: "#0F1B30",
      baseBottom: "#040811",
      topGlow: "#38BDF8",
      bottomGlow: "#2DD4BF",
      defs: `
        <linearGradient id="c2-1" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#67E8F9"/>
          <stop offset="100%" stop-color="#0284C7"/>
        </linearGradient>
        <linearGradient id="c2-2" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#818CF8"/>
          <stop offset="100%" stop-color="#4F46E5"/>
        </linearGradient>
        <linearGradient id="c2-glass" x1="0" y1="0" x2="0.8" y2="1">
          <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.28"/>
          <stop offset="50%" stop-color="#BAE6FD" stop-opacity="0.13"/>
          <stop offset="100%" stop-color="#0F172A" stop-opacity="0.62"/>
        </linearGradient>
        <linearGradient id="c2-rim" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.75"/>
          <stop offset="50%" stop-color="#7DD3FC" stop-opacity="0.26"/>
          <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0.18"/>
        </linearGradient>
        <filter id="c2-blur" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="12"/>
        </filter>
      `,
      body: `
        <g transform="translate(-6, -4)">
          <g transform="rotate(-12 220 220)" filter="url(#sh-sm-02)">
            <rect x="108" y="108" width="214" height="214" rx="48" fill="url(#c2-1)"/>
            <circle cx="148" cy="146" r="8" fill="#FFFFFF" opacity="0.88"/>
            <rect x="168" y="139" width="84" height="14" rx="7" fill="#FFFFFF" opacity="0.58"/>
          </g>
          <g transform="rotate(-4 244 244)" filter="url(#sh-sm-02)">
            <rect x="136" y="136" width="222" height="222" rx="50" fill="url(#c2-2)" opacity="0.92"/>
          </g>
          <circle cx="248" cy="258" r="86" fill="#38BDF8" opacity="0.38" filter="url(#c2-blur)"/>
          <g filter="url(#sh-02)">
            <rect x="170" y="172" width="242" height="230" rx="54" fill="#091120" fill-opacity="0.55"/>
            <rect x="170" y="172" width="242" height="230" rx="54" fill="url(#c2-glass)" stroke="url(#c2-rim)" stroke-width="2.8"/>
            <path d="M 228,246 L 280,288 L 228,330" fill="none" stroke="#D7FB3D" stroke-width="26" stroke-linecap="round" stroke-linejoin="round"/>
            <line x1="306" y1="330" x2="358" y2="330" stroke="#FFFFFF" stroke-width="24" stroke-linecap="round"/>
          </g>
        </g>
      `,
    }),
  },
  {
    id: "03",
    slug: "linear-optical-sphere",
    name: "Linear 光栅球",
    en: "Linear Optical Sphere",
    tag: "Linear 标志性几何光栅球体",
    svg: wrapSquircle({
      id: "03",
      baseTop: "#171825",
      baseBottom: "#07080E",
      topGlow: "#818CF8",
      bottomGlow: "#38BDF8",
      defs: `
        <clipPath id="orb3"><circle cx="256" cy="256" r="158"/></clipPath>
        <linearGradient id="orb3-grad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#E0E7FF"/>
          <stop offset="36%" stop-color="#818CF8"/>
          <stop offset="72%" stop-color="#4F46E5"/>
          <stop offset="100%" stop-color="#06B6D4"/>
        </linearGradient>
      `,
      body: `
        <g filter="url(#sh-03)">
          <circle cx="256" cy="256" r="158" fill="#0D0F18"/>
          <g clip-path="url(#orb3)" transform="rotate(-45 256 256)">
            <rect x="60" y="98"  width="392" height="10" fill="url(#orb3-grad)" opacity="0.55"/>
            <rect x="60" y="124" width="392" height="16" fill="url(#orb3-grad)" opacity="0.72"/>
            <rect x="60" y="156" width="392" height="24" fill="url(#orb3-grad)" opacity="0.86"/>
            <rect x="60" y="196" width="392" height="36" fill="url(#orb3-grad)"/>
            <rect x="60" y="246" width="392" height="190" fill="url(#orb3-grad)"/>
          </g>
          <rect x="218" y="232" width="150" height="114" rx="36" fill="#0B0E17" fill-opacity="0.88" stroke="#FFFFFF" stroke-opacity="0.28" stroke-width="2.5"/>
          <path d="M 254,266 L 286,290 L 254,314" fill="none" stroke="#FFFFFF" stroke-width="18" stroke-linecap="round" stroke-linejoin="round"/>
          <line x1="304" y1="314" x2="334" y2="314" stroke="#D7FB3D" stroke-width="18" stroke-linecap="round"/>
          <circle cx="256" cy="256" r="157" fill="none" stroke="#FFFFFF" stroke-opacity="0.24" stroke-width="2.5"/>
        </g>
      `,
    }),
  },
  {
    id: "04",
    slug: "raycast-obsidian-prism",
    name: "Raycast 曜石棱镜",
    en: "Raycast Obsidian Prism",
    tag: "阳极氧化金属表盘 · 晶体光束",
    svg: wrapSquircle({
      id: "04",
      baseTop: "#232732",
      baseBottom: "#090A0E",
      topGlow: "#CBD5E1",
      bottomGlow: "#38BDF8",
      rimTopOp: "0.46",
      defs: `
        <radialGradient id="well4" cx="50%" cy="40%" r="58%">
          <stop offset="0%" stop-color="#171B25"/>
          <stop offset="100%" stop-color="#07080C"/>
        </radialGradient>
        <linearGradient id="bezel4" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.28"/>
          <stop offset="100%" stop-color="#38BDF8" stop-opacity="0.18"/>
        </linearGradient>
        <linearGradient id="cr4-top" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#F0F9FF"/>
          <stop offset="48%" stop-color="#38BDF8"/>
          <stop offset="100%" stop-color="#0284C7"/>
        </linearGradient>
        <linearGradient id="cr4-bot" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0%" stop-color="#0369A1"/>
          <stop offset="58%" stop-color="#06B6D4"/>
          <stop offset="100%" stop-color="#D7FB3D"/>
        </linearGradient>
      `,
      body: `
        <circle cx="256" cy="256" r="170" fill="url(#well4)" stroke="url(#bezel4)" stroke-width="4" filter="url(#sh-sm-04)"/>
        <rect x="122" y="206" width="66" height="18" rx="9" fill="#38BDF8" opacity="0.58"/>
        <rect x="104" y="247" width="98" height="18" rx="9" fill="#BAE6FD"/>
        <rect x="122" y="288" width="66" height="18" rx="9" fill="#38BDF8" opacity="0.58"/>
        <g filter="url(#sh-04)">
          <polygon points="208,156 382,256 276,256 184,188" fill="url(#cr4-top)"/>
          <polygon points="208,356 382,256 276,256 184,324" fill="url(#cr4-bot)"/>
          <line x1="276" y1="256" x2="380" y2="256" stroke="#FFFFFF" stroke-width="3" opacity="0.85"/>
        </g>
      `,
    }),
  },
  {
    id: "05",
    slug: "isot-horizon-dual-prism",
    name: "isot 星图双擎",
    en: "Isot Horizon Dual-Prism",
    tag: "isot.si 官方 VI 06 双引擎棱镜",
    svg: wrapSquircle({
      id: "05",
      baseTop: "#252068",
      baseBottom: "#0B0921",
      topGlow: "#A5B4FC",
      bottomGlow: "#38BDF8",
      defs: `
        <linearGradient id="iso5-back" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#A5B4FC"/>
          <stop offset="100%" stop-color="#4F46E5"/>
        </linearGradient>
        <linearGradient id="iso5-front" x1="0" y1="0" x2="1" y2="0.8">
          <stop offset="0%" stop-color="#FFFFFF"/>
          <stop offset="35%" stop-color="#A5B4FC"/>
          <stop offset="100%" stop-color="#38BDF8"/>
        </linearGradient>
        <linearGradient id="iso5-low" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0%" stop-color="#4338CA"/>
          <stop offset="55%" stop-color="#6366F1"/>
          <stop offset="100%" stop-color="#38BDF8"/>
        </linearGradient>
      `,
      body: `
        <polygon points="256,72 415,164 415,348 256,440 97,348 97,164" fill="none" stroke="#A5B4FC" stroke-opacity="0.14" stroke-width="2.5"/>
        <g filter="url(#sh-sm-05)">
          <polygon points="116,144 192,144 294,256 218,256" fill="url(#iso5-back)" opacity="0.85"/>
          <polygon points="116,368 192,368 294,256 218,256" fill="#4338CA" opacity="0.85"/>
        </g>
        <g filter="url(#sh-05)">
          <polygon points="216,136 298,136 406,256 324,256" fill="url(#iso5-front)"/>
          <polygon points="216,376 298,376 406,256 324,256" fill="url(#iso5-low)"/>
          <line x1="324" y1="256" x2="404" y2="256" stroke="#FFFFFF" stroke-width="3" opacity="0.85"/>
        </g>
      `,
    }),
  },
  {
    id: "06",
    slug: "arc-ceramic-studio",
    name: "白昼陶瓷视窗",
    en: "Arc Ceramic Studio",
    tag: "珠光白瓷 · 悬浮蓝宝石终端",
    svg: wrapSquircle({
      id: "06",
      baseTop: "#FFFFFF",
      baseBottom: "#E2E8F2",
      topGlow: "#FFFFFF",
      bottomGlow: "#38BDF8",
      bottomGlowOpacity: "0.24",
      rimTop: "#FFFFFF",
      rimTopOp: "0.98",
      rimMid: "#94A3B8",
      rimMidOp: "0.28",
      rimBot: "#64748B",
      rimBotOp: "0.42",
      defs: `
        <linearGradient id="w6-bg" x1="0" y1="0" x2="0.3" y2="1">
          <stop offset="0%" stop-color="#1E293B"/>
          <stop offset="100%" stop-color="#090E1A"/>
        </linearGradient>
        <linearGradient id="w6-bar" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#38BDF8"/>
          <stop offset="52%" stop-color="#6366F1"/>
          <stop offset="100%" stop-color="#EC4899"/>
        </linearGradient>
        <clipPath id="w6-clip"><rect x="100" y="100" width="312" height="312" rx="70"/></clipPath>
        ${svgShadowFilter("w6-sh", 20, 18, 0.30, "-30%", "165%")}
      `,
      body: `
        <g filter="url(#w6-sh)">
          <g clip-path="url(#w6-clip)">
            <rect x="100" y="100" width="312" height="312" fill="url(#w6-bg)"/>
            <rect x="100" y="100" width="312" height="66" fill="url(#w6-bar)"/>
            <rect x="132" y="122" width="106" height="24" rx="12" fill="#FFFFFF" opacity="0.94"/>
            <circle cx="264" cy="134" r="7" fill="#FFFFFF" opacity="0.48"/>
            <circle cx="288" cy="134" r="7" fill="#FFFFFF" opacity="0.32"/>
            <path d="M 174,242 L 232,286 L 174,330" fill="none" stroke="#38BDF8" stroke-width="28" stroke-linecap="round" stroke-linejoin="round"/>
            <line x1="262" y1="330" x2="336" y2="330" stroke="#D7FB3D" stroke-width="28" stroke-linecap="round"/>
          </g>
          <rect x="101" y="101" width="310" height="310" rx="69" fill="none" stroke="#FFFFFF" stroke-opacity="0.18" stroke-width="2"/>
        </g>
      `,
    }),
  },
  {
    id: "07",
    slug: "warp-neon-cascade",
    name: "Warp 极光层门",
    en: "Warp Neon Cascade",
    tag: "Warp 赛博极光 · 3D 阶梯视窗",
    svg: wrapSquircle({
      id: "07",
      baseTop: "#091B28",
      baseBottom: "#03070D",
      topGlow: "#10B981",
      bottomGlow: "#06B6D4",
      defs: `
        <linearGradient id="wp7-1" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#38BDF8"/>
          <stop offset="100%" stop-color="#10B981"/>
        </linearGradient>
        <linearGradient id="wp7-2" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#2DD4BF"/>
          <stop offset="100%" stop-color="#A3E635"/>
        </linearGradient>
        <linearGradient id="wp7-front" x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0%" stop-color="#11283B"/>
          <stop offset="100%" stop-color="#061019"/>
        </linearGradient>
      `,
      body: `
        <rect x="136" y="88" width="240" height="140" rx="38" fill="url(#wp7-1)" opacity="0.52" filter="url(#sh-sm-07)"/>
        <rect x="114" y="128" width="284" height="180" rx="46" fill="url(#wp7-2)" opacity="0.78" filter="url(#sh-sm-07)"/>
        <g filter="url(#sh-07)">
          <rect x="92" y="174" width="328" height="238" rx="56" fill="url(#wp7-front)" stroke="#2DD4BF" stroke-width="3.5"/>
          <rect x="144" y="173" width="224" height="4" rx="2" fill="#D7FB3D"/>
          <path d="M 168,252 L 224,294 L 168,336" fill="none" stroke="#D7FB3D" stroke-width="28" stroke-linecap="round" stroke-linejoin="round"/>
          <line x1="256" y1="336" x2="334" y2="336" stroke="#FFFFFF" stroke-width="26" stroke-linecap="round"/>
        </g>
      `,
    }),
  },
  {
    id: "08",
    slug: "orbstack-liquid-titanium",
    name: "液态钛银双环",
    en: "OrbStack Liquid Titanium",
    tag: "Apple Pro 钛金属无接缝咬合",
    svg: wrapSquircle({
      id: "08",
      baseTop: "#222630",
      baseBottom: "#08090C",
      topGlow: "#F8FAFC",
      bottomGlow: "#38BDF8",
      rimTopOp: "0.48",
      defs: `
        <linearGradient id="ti8-a" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#FFFFFF"/>
          <stop offset="48%" stop-color="#CBD5E1"/>
          <stop offset="100%" stop-color="#64748B"/>
        </linearGradient>
        <linearGradient id="ti8-b" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#E0F2FE"/>
          <stop offset="45%" stop-color="#38BDF8"/>
          <stop offset="100%" stop-color="#0284C7"/>
        </linearGradient>
        <clipPath id="ti8-over"><rect x="220" y="80" width="160" height="162"/></clipPath>
      `,
      body: `
        <rect x="104" y="128" width="212" height="156" rx="78" fill="none" stroke="url(#ti8-a)" stroke-width="44" filter="url(#sh-08)"/>
        <rect x="196" y="228" width="212" height="156" rx="78" fill="none" stroke="url(#ti8-b)" stroke-width="44" filter="url(#sh-08)"/>
        <g clip-path="url(#ti8-over)">
          <rect x="104" y="128" width="212" height="156" rx="78" fill="none" stroke="url(#ti8-a)" stroke-width="44" filter="url(#sh-sm-08)"/>
        </g>
      `,
    }),
  },
  {
    id: "09",
    slug: "firefox-quantum-wing",
    name: "火狐极光折翼",
    en: "Firefox Quantum Wing",
    tag: "Mozilla Quantum 暖焰极光流翼",
    svg: wrapSquircle({
      id: "09",
      baseTop: "#1D122E",
      baseBottom: "#07050E",
      topGlow: "#FB923C",
      bottomGlow: "#22D3EE",
      defs: `
        <linearGradient id="fq9-1" x1="0" y1="0" x2="1" y2="0.9">
          <stop offset="0%" stop-color="#FDE047"/>
          <stop offset="42%" stop-color="#F97316"/>
          <stop offset="100%" stop-color="#EC4899"/>
        </linearGradient>
        <linearGradient id="fq9-2" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0%" stop-color="#7C3AED"/>
          <stop offset="52%" stop-color="#06B6D4"/>
          <stop offset="100%" stop-color="#67E8F9"/>
        </linearGradient>
      `,
      body: `
        <path d="M 136,120 C 232,116 322,164 382,236 C 396,253 392,272 370,272 C 296,272 224,242 152,194 C 122,174 112,121 136,120 Z"
              fill="url(#fq9-1)" filter="url(#sh-09)"/>
        <path d="M 142,124 C 232,122 318,168 376,236" fill="none" stroke="#FFFFFF" stroke-opacity="0.52" stroke-width="2.5" stroke-linecap="round"/>
        <path d="M 136,392 C 112,391 122,338 152,318 C 224,270 296,240 370,240 C 392,240 396,259 382,276 C 322,348 232,396 136,392 Z"
              fill="url(#fq9-2)" opacity="0.93" filter="url(#sh-09)"/>
        <path d="M 272,216 L 328,256 L 272,296" fill="none" stroke="#FFFFFF" stroke-width="22" stroke-linecap="round" stroke-linejoin="round"/>
      `,
    }),
  },
  {
    id: "10",
    slug: "tactile-pro-keycap",
    name: "机械键帽终端",
    en: "Tactile Pro Keycap",
    tag: "Teenage Eng. 实体键帽背光风",
    svg: wrapSquircle({
      id: "10",
      baseTop: "#202532",
      baseBottom: "#080A0E",
      topGlow: "#94A3B8",
      bottomGlow: "#0EA5E9",
      defs: `
        <linearGradient id="kc10-wall" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#364057"/>
          <stop offset="100%" stop-color="#121620"/>
        </linearGradient>
        <radialGradient id="kc10-dish" cx="50%" cy="32%" r="68%">
          <stop offset="0%" stop-color="#1A202E"/>
          <stop offset="100%" stop-color="#0B0E15"/>
        </radialGradient>
        <filter id="led10" x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="7" result="b"/>
          <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
        </filter>
      `,
      body: `
        <rect x="62" y="62" width="388" height="388" rx="90" fill="url(#kc10-wall)" stroke="#FFFFFF" stroke-opacity="0.22" stroke-width="2.5" filter="url(#sh-10)"/>
        <line x1="92" y1="92" x2="122" y2="118" stroke="#FFFFFF" stroke-opacity="0.20" stroke-width="3" stroke-linecap="round"/>
        <line x1="420" y1="92" x2="390" y2="118" stroke="#FFFFFF" stroke-opacity="0.20" stroke-width="3" stroke-linecap="round"/>
        <rect x="102" y="96" width="308" height="296" rx="64" fill="url(#kc10-dish)" stroke="#FFFFFF" stroke-opacity="0.28" stroke-width="2.8"/>
        <rect x="148" y="138" width="102" height="18" rx="9" fill="#38BDF8" filter="url(#led10)"/>
        <circle cx="276" cy="147" r="7" fill="#475569"/>
        <circle cx="302" cy="147" r="7" fill="#334155"/>
        <g filter="url(#led10)">
          <path d="M 164,228 L 222,272 L 164,316" fill="none" stroke="#D7FB3D" stroke-width="26" stroke-linecap="round" stroke-linejoin="round"/>
          <line x1="252" y1="316" x2="332" y2="316" stroke="#F8FAFC" stroke-width="26" stroke-linecap="round"/>
        </g>
      `,
    }),
  },
];

async function withFirefoxBidi(fn) {
  const firefoxBin = process.platform === "win32"
    ? "C:/Program Files/Mozilla Firefox/firefox.exe"
    : "firefox";
  const port = 19500 + Math.floor(Math.random() * 350);
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), "tabpipe-icon-bidi-"));
  const ff = spawn(
    firefoxBin,
    ["--headless", "-profile", prof, "--remote-debugging-port", String(port), "about:blank"],
    { stdio: ["ignore", "pipe", "pipe"] }
  );

  try {
    const url = `ws://127.0.0.1:${port}/session`;
    let ws = null;
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      try {
        const candidate = new WebSocket(url);
        await new Promise((res, rej) => {
          candidate.once("open", res);
          candidate.once("error", rej);
        });
        ws = candidate;
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 200));
      }
    }
    if (!ws) throw new Error("Timed out connecting to Firefox BiDi");

    let nextId = 1;
    const rpc = (method, params = {}) => {
      const id = nextId++;
      return new Promise((resolve, reject) => {
        const onMsg = (raw) => {
          const msg = JSON.parse(String(raw));
          if (msg.id === id) {
            ws.off("message", onMsg);
            if (msg.type === "error" || msg.error) reject(new Error(JSON.stringify(msg)));
            else resolve(msg.result);
          }
        };
        ws.on("message", onMsg);
        ws.send(JSON.stringify({ id, method, params }));
      });
    };

    await rpc("session.new", { capabilities: {} });
    const tree = await rpc("browsingContext.getTree", {});
    const ctx = tree.contexts[0].context;
    const res = await fn(rpc, ctx);
    ws.close();
    return res;
  } finally {
    if (process.platform === "win32") {
      spawnSync("taskkill", ["/F", "/T", "/PID", String(ff.pid)], { stdio: "ignore" });
    } else {
      ff.kill("SIGKILL");
    }
    await new Promise((r) => setTimeout(r, 350));
    try {
      fs.rmSync(prof, { recursive: true, force: true });
    } catch {}
  }
}

async function rasterizeSvgSizes(rpc, ctx, svgXml, sizes) {
  const b64 = Buffer.from(svgXml, "utf8").toString("base64");
  const evalRes = await rpc("script.evaluate", {
    target: { context: ctx },
    awaitPromise: true,
    resultOwnership: "none",
    expression: `(async () => {
      const img = new Image();
      await new Promise((res, rej) => {
        img.onload = res;
        img.onerror = rej;
        img.src = "data:image/svg+xml;base64,${b64}";
      });
      function mk(s) {
        const c = document.createElement("canvas");
        c.width = s; c.height = s;
        const g = c.getContext("2d");
        g.clearRect(0, 0, s, s);
        g.imageSmoothingEnabled = true;
        g.imageSmoothingQuality = "high";
        return [c, g];
      }
      const [c512, g512] = mk(512);
      g512.drawImage(img, 0, 0, 512, 512);
      function down(src, target) {
        let cur = src;
        while (cur.width / 2 >= target) {
          const h = Math.floor(cur.width / 2);
          const [nc, ng] = mk(h);
          ng.drawImage(cur, 0, 0, h, h);
          cur = nc;
        }
        if (cur.width !== target) {
          const [fc, fg] = mk(target);
          fg.drawImage(cur, 0, 0, target, target);
          cur = fc;
        }
        return cur;
      }
      const out = {};
      for (const s of ${JSON.stringify(sizes)}) {
        const c = down(c512, s);
        const alpha0 = c.getContext("2d").getImageData(0, 0, 1, 1).data[3];
        if (alpha0 !== 0) throw new Error("Non-transparent corner alpha=" + alpha0);
        out[String(s)] = c.toDataURL("image/png");
      }
      return JSON.stringify(out);
    })()`,
  });
  const map = JSON.parse(evalRes.result.value);
  const buffers = {};
  for (const s of sizes) {
    buffers[s] = Buffer.from(map[String(s)].replace(/^data:image\/png;base64,/, ""), "base64");
  }
  return buffers;
}

const arg = process.argv[2] || "--export-all";

if (arg === "--export-all") {
  fs.mkdirSync(variantsDir, { recursive: true });
  await withFirefoxBidi(async (rpc, ctx) => {
    for (const v of VARIANTS) {
      const baseName = `${v.id}-${v.slug}`;
      fs.writeFileSync(path.join(variantsDir, `${baseName}.svg`), v.svg, "utf8");
      const pngs = await rasterizeSvgSizes(rpc, ctx, v.svg, [128]);
      fs.writeFileSync(path.join(variantsDir, `${baseName}-128.png`), pngs[128]);
      console.log(`Archived ${baseName}.svg + ${baseName}-128.png (${pngs[128].length} B)`);
    }
  });

  const galleryReadme = `# TabPipe Icon Variants Archive (10 Flagship Designs)

All 10 vector SVGs (\`512×512\`, Apple HIG continuous-curvature superellipse) and \`128×128\` true-RGBA PNGs are preserved here for theme switching or sibling extension reuse.

Switch active TabPipe icon in one command:

\`\`\`bash
node scripts/use-icon.mjs 01   # 01 .. 10
\`\`\`

| ID | Preview | Name | Style | Files |
|---|---|---|---|---|
${VARIANTS.map((v) => `| \`#${v.id}\` | <img src="./${v.id}-${v.slug}.svg" width="64" alt="${v.en}"> | **${v.name}** (${v.en}) | ${v.tag} | [SVG](./${v.id}-${v.slug}.svg) · [128px PNG](./${v.id}-${v.slug}-128.png) |`).join("\n")}
`;
  fs.writeFileSync(path.join(variantsDir, "README.md"), galleryReadme, "utf8");
  console.log("Wrote assets/icon-variants/README.md");
} else {
  const norm = arg.replace(/^#/, "").padStart(2, "0");
  const picked = VARIANTS.find((v) => v.id === norm);
  if (!picked) {
    console.error(`Unknown icon variant "${arg}". Choose 01..10 or --export-all.`);
    process.exit(1);
  }
  fs.mkdirSync(path.join(root, "assets"), { recursive: true });
  fs.mkdirSync(path.join(root, "extension", "icons"), { recursive: true });
  fs.writeFileSync(path.join(root, "assets", "logo.svg"), picked.svg, "utf8");
  fs.writeFileSync(path.join(root, "extension", "icons", "icon.svg"), picked.svg, "utf8");
  await withFirefoxBidi(async (rpc, ctx) => {
    const pngs = await rasterizeSvgSizes(rpc, ctx, picked.svg, [128, 48, 32, 16]);
    for (const s of [128, 48, 32, 16]) {
      fs.writeFileSync(path.join(root, "extension", "icons", `icon-${s}.png`), pngs[s]);
    }
  });
  console.log(`Switched active TabPipe icon to #${picked.id} (${picked.name} / ${picked.en}).`);
}
