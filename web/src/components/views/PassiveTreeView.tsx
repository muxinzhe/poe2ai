import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Crosshair,
  ExternalLink,
  Loader2,
  Lock,
  Maximize2,
  Pencil,
  Search,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  PassiveTreeNode,
  PassiveTreeViewProps,
  Poe2DbEnrichment,
} from '../../../../shared/types';

import { localizedText, localizedLines } from '../../../../shared/localization';

interface ViewTransform {
  x: number;
  y: number;
  scale: number;
}

interface TreeEdge {
  a: PassiveTreeNode;
  b: PassiveTreeNode;
  key: string;
}

interface SpatialGrid {
  cellSize: number;
  cells: Map<string, PassiveTreeNode[]>;
}

interface NodeStyleMeta {
  label: string;
  badgeClass: string;
  titleClass: string;
}

interface TreeSpriteBundle {
  version: string;
  tileSize: number;
  icons: Record<string, [number, number]>;
  iconsLower: Map<string, [number, number]>;
  activeImg: HTMLImageElement | null;
  inactiveImg: HTMLImageElement | null;
  activeReady: boolean;
  inactiveReady: boolean;
}

const NODE_TYPE_META: Record<PassiveTreeNode['type'], NodeStyleMeta> = {
  classStart: {
    label: '起始点',
    badgeClass: 'border-amber-400/50 bg-amber-500/15 text-amber-200',
    titleClass: 'text-amber-200',
  },
  keystone: {
    label: '基石天赋',
    badgeClass: 'border-amber-400/70 bg-amber-500/20 text-amber-300',
    titleClass: 'text-amber-300',
  },
  notable: {
    label: '核心天赋',
    badgeClass: 'border-poe-gold/60 bg-poe-gold/15 text-poe-gold',
    titleClass: 'text-poe-gold',
  },
  jewel: {
    label: '珠宝插槽',
    badgeClass: 'border-cyan-400/60 bg-cyan-500/15 text-cyan-300',
    titleClass: 'text-cyan-300',
  },
  ascendancy: {
    label: '升华天赋',
    badgeClass: 'border-violet-400/60 bg-violet-500/15 text-violet-300',
    titleClass: 'text-violet-300',
  },
  mastery: {
    label: '专精天赋',
    badgeClass: 'border-sky-400/60 bg-sky-500/15 text-sky-300',
    titleClass: 'text-sky-300',
  },
  normal: {
    label: '天赋节点',
    badgeClass: 'border-poe-border bg-poe-surface text-zinc-300',
    titleClass: 'text-zinc-100',
  },
};

const EDGE_NORMAL = '#3b4761';
const EDGE_ADJACENT = '#8a723d';
const EDGE_ALLOCATED = '#f0c365';
const EDGE_WEAPON_SET_1 = '#f87171';
const EDGE_WEAPON_SET_2 = '#4ade80';

function getAllocatedEdgeMode(modeA: number, modeB: number): 0 | 1 | 2 | -1 {
  if (modeA === 0 && modeB === 0) return 0;
  if ((modeA === 1 || modeA === 0) && (modeB === 1 || modeB === 0)) return 1;
  if ((modeA === 2 || modeA === 0) && (modeB === 2 || modeB === 0)) return 2;
  return -1;
}

function computeBaseUnit(
  nodes: PassiveTreeNode[],
  nodeMap: Map<number, PassiveTreeNode>,
  span: number,
): number {
  if (nodes.length < 2) return 24;
  // Measure actual edge lengths from connected neighbors so node radii match any PoB coordinate scale
  const dists: number[] = [];
  const step = Math.max(1, Math.floor(nodes.length / 600));
  for (let i = 0; i < nodes.length; i += step) {
    const n = nodes[i];
    if (!n.connections || n.connections.length === 0) continue;
    let shortest = Infinity;
    for (const cid of n.connections) {
      const m = nodeMap.get(cid);
      if (!m || m.id === n.id) continue;
      const d = Math.hypot(m.x - n.x, m.y - n.y);
      if (d > 0.1 && d < shortest) shortest = d;
    }
    if (shortest < Infinity) dists.push(shortest);
  }
  if (dists.length === 0) {
    return Math.max(12, Math.min(80, span / 260));
  }
  dists.sort((a, b) => a - b);
  const p25 = dists[Math.floor(dists.length * 0.25)];
  return Math.max(10, Math.min(120, p25 * 0.28));
}

function getNodeRadius(node: PassiveTreeNode, baseRadius: number): number {
  switch (node.type) {
    case 'classStart':
      return baseRadius * 2.15;
    case 'keystone':
      return baseRadius * 1.95;
    case 'notable':
      return baseRadius * 1.48;
    case 'jewel':
      return baseRadius * 1.5;
    case 'ascendancy':
      return node.isAscendancyStart ? baseRadius * 1.75 : baseRadius * 1.18;
    case 'mastery':
      return baseRadius * 1.4;
    case 'normal':
    default:
      return baseRadius;
  }
}

function drawPolygon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  sides: number,
  rotation = 0,
): void {
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    const angle = rotation + (i * Math.PI * 2) / sides;
    const px = x + Math.cos(angle) * r;
    const py = y + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawNodeShape(
  ctx: CanvasRenderingContext2D,
  node: PassiveTreeNode,
  r: number,
): void {
  const { x, y, type } = node;
  if (type === 'keystone') {
    drawPolygon(ctx, x, y, r * 1.08, 8, Math.PI / 8);
  } else if (type === 'jewel') {
    drawPolygon(ctx, x, y, r * 1.08, 4, 0);
  } else if (type === 'classStart') {
    drawPolygon(ctx, x, y, r * 1.05, 6, Math.PI / 6);
  } else if (type === 'mastery') {
    drawPolygon(ctx, x, y, r * 1.02, 6, 0);
  } else {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
  }
}

function cellKey(cx: number, cy: number): string {
  return `${cx},${cy}`;
}

export const PassiveTreeView: React.FC<PassiveTreeViewProps> = ({
  buildId,
  treeData,
  treeLoading,
  allocatedNodeIds,
  allocatedNodeModes,
  classId,
  ascendClassId,
  className,
  ascendClassName,
  busy = false,
  onToggleNode,
  onLookupPoe2Db,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const transformRef = useRef<ViewTransform>({ x: 0, y: 0, scale: 0.08 });
  const viewportRef = useRef<{ width: number; height: number; dpr: number }>({
    width: 800,
    height: 600,
    dpr: 1,
  });
  const rafRef = useRef<number | null>(null);
  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  }>({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    originX: 0,
    originY: 0,
  });

  const [zoomPercent, setZoomPercent] = useState(100);
  const [editMode, setEditMode] = useState(false);
  const [editAllocMode, setEditAllocMode] = useState<0 | 1 | 2>(0);
  const [hoveredNode, setHoveredNode] = useState<PassiveTreeNode | null>(null);
  const [pinnedNode, setPinnedNode] = useState<PassiveTreeNode | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [tooltipPos, setTooltipPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const [searchQuery, setSearchQuery] = useState('');
  const [activeMatchIndex, setActiveMatchIndex] = useState(0);

  const [enrichmentCache, setEnrichmentCache] = useState<Record<string, Poe2DbEnrichment | null>>({});
  const [lookupLoadingKey, setLookupLoadingKey] = useState<string | null>(null);
  const [copiedNodeId, setCopiedNodeId] = useState<number | null>(null);
  const spriteRef = useRef<TreeSpriteBundle | null>(null);
  const [spritesLoadedVersion, setSpritesLoadedVersion] = useState<string | null>(null);

  const allocatedSet = useMemo(() => new Set(allocatedNodeIds), [allocatedNodeIds]);
  const allocatedModeMap = useMemo(() => {
    const map = new Map<number, number>();
    if (allocatedNodeModes) {
      for (const [rawId, mode] of Object.entries(allocatedNodeModes)) {
        const id = Number(rawId);
        if (Number.isFinite(id) && (mode === 1 || mode === 2)) {
          map.set(id, mode);
        }
      }
    }
    return map;
  }, [allocatedNodeModes]);

  // Load locally extracted PoB-PoE2 passive tree WebP sprite sheets (graceful fallback if absent)
  useEffect(() => {
    const version = treeData?.version;
    if (!version) return;
    if (spriteRef.current?.version === version) return;

    let cancelled = false;
    const baseUrl = `/api/tree-assets/${encodeURIComponent(version)}`;

    void fetch(`${baseUrl}/manifest.json`)
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          manifest: {
            tileSize: number;
            activeSheet: string;
            inactiveSheet: string;
            icons: Record<string, [number, number]>;
          } | null,
        ) => {
          if (cancelled || !manifest || !manifest.icons) return;
          const iconsLower = new Map<string, [number, number]>();
          for (const [k, v] of Object.entries(manifest.icons)) {
            iconsLower.set(k.toLowerCase(), v);
          }

          const bundle: TreeSpriteBundle = {
            version,
            tileSize: manifest.tileSize || 64,
            icons: manifest.icons,
            iconsLower,
            activeImg: null,
            inactiveImg: null,
            activeReady: false,
            inactiveReady: false,
          };
          spriteRef.current = bundle;

          const activeImg = new Image();
          activeImg.onload = () => {
            if (cancelled) return;
            bundle.activeImg = activeImg;
            bundle.activeReady = true;
            setSpritesLoadedVersion(`${version}:a`);
          };
          activeImg.src = `${baseUrl}/${manifest.activeSheet}`;

          const inactiveImg = new Image();
          inactiveImg.onload = () => {
            if (cancelled) return;
            bundle.inactiveImg = inactiveImg;
            bundle.inactiveReady = true;
            setSpritesLoadedVersion(`${version}:b`);
          };
          inactiveImg.src = `${baseUrl}/${manifest.inactiveSheet}`;
        },
      )
      .catch(() => {
        // Fallback smoothly to vector shapes when sprite sheets are not extracted yet
      });

    return () => {
      cancelled = true;
    };
  }, [treeData?.version]);

  // Precompute graph topology, bounds, radius scale, and spatial hash grid
  const graph = useMemo(() => {
    if (!treeData || !treeData.nodes || treeData.nodes.length === 0) {
      return null;
    }

    const nodes = treeData.nodes;
    const nodeMap = new Map<number, PassiveTreeNode>();
    // Compute tight bounds from actual node positions (tree.min_x/max_x includes huge empty ascendancy margins)
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let mainMinX = Infinity;
    let mainMaxX = -Infinity;
    let mainMinY = Infinity;
    let mainMaxY = -Infinity;

    for (const n of nodes) {
      nodeMap.set(n.id, n);
      if (n.x < minX) minX = n.x;
      if (n.x > maxX) maxX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.y > maxY) maxY = n.y;
      if (!n.ascendancyName) {
        if (n.x < mainMinX) mainMinX = n.x;
        if (n.x > mainMaxX) mainMaxX = n.x;
        if (n.y < mainMinY) mainMinY = n.y;
        if (n.y > mainMaxY) mainMaxY = n.y;
      }
    }

    if (mainMinX === Infinity) {
      mainMinX = minX;
      mainMaxX = maxX;
      mainMinY = minY;
      mainMaxY = maxY;
    }

    const spanX = Math.max(100, mainMaxX - mainMinX);
    const spanY = Math.max(100, mainMaxY - mainMinY);
    const span = Math.max(spanX, spanY);
    const baseRadius = computeBaseUnit(nodes, nodeMap, span);

    // Deduplicated undirected edges
    const seenEdges = new Set<string>();
    const edges: TreeEdge[] = [];
    for (const a of nodes) {
      if (!a.connections) continue;
      for (const targetId of a.connections) {
        const b = nodeMap.get(targetId);
        if (!b || a.id === b.id) continue;
        const lo = a.id < b.id ? a.id : b.id;
        const hi = a.id < b.id ? b.id : a.id;
        const key = `${lo}-${hi}`;
        if (seenEdges.has(key)) continue;
        seenEdges.add(key);
        edges.push({ a, b, key });
      }
    }

    // Uniform spatial grid for O(1) hit-testing
    const cellSize = Math.max(80, baseRadius * 8);
    const cells = new Map<string, PassiveTreeNode[]>();
    for (const n of nodes) {
      const cx = Math.floor(n.x / cellSize);
      const cy = Math.floor(n.y / cellSize);
      const k = cellKey(cx, cy);
      let bucket = cells.get(k);
      if (!bucket) {
        bucket = [];
        cells.set(k, bucket);
      }
      bucket.push(n);
    }
    const grid: SpatialGrid = { cellSize, cells };

    // Stable render ordering: normal -> ascendancy -> mastery -> notable -> jewel -> keystone -> classStart
    const orderRank: Record<PassiveTreeNode['type'], number> = {
      normal: 0,
      ascendancy: 1,
      mastery: 2,
      notable: 3,
      jewel: 4,
      keystone: 5,
      classStart: 6,
    };
    const sortedNodes = [...nodes].sort((a, b) => orderRank[a.type] - orderRank[b.type]);

    return {
      nodes,
      sortedNodes,
      nodeMap,
      edges,
      bounds: {
        minX: mainMinX,
        maxX: mainMaxX,
        minY: mainMinY,
        maxY: mainMaxY,
        spanX,
        spanY,
        centerX: (mainMinX + mainMaxX) / 2,
        centerY: (mainMinY + mainMaxY) / 2,
      },
      baseRadius,
      grid,
    };
  }, [treeData]);

  // Resolve display class & ascendancy names
  const resolvedClassMeta = useMemo(() => {
    const cls = treeData?.classes?.find((c) => c.id === classId);
    const asc = cls?.ascendancies?.find((a) => a.id === ascendClassId);
    return {
      className: cls?.nameCn || className || cls?.name || '未知职业',
      ascendClassName: asc?.nameCn || ascendClassName || (ascendClassId > 0 ? asc?.name || '' : ''),
      startNodeId: cls?.startNodeId,
    };
  }, [treeData, classId, ascendClassId, className, ascendClassName]);

  // Search matches (supports BOTH Chinese & English node names and stat descriptions)
  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || !graph) return [];
    const matches: PassiveTreeNode[] = [];
    for (const node of graph.nodes) {
      const hayName = node.name.toLowerCase();
      const hayNameCn = (node.nameCn || '').toLowerCase();
      const hayAsc = (node.ascendancyName || '').toLowerCase();
      const hayAscCn = (node.ascendancyNameCn || '').toLowerCase();
      const hayType = NODE_TYPE_META[node.type].label.toLowerCase();
      if (
        hayName.includes(q) ||
        hayNameCn.includes(q) ||
        hayAsc.includes(q) ||
        hayAscCn.includes(q) ||
        hayType.includes(q) ||
        node.stats.some((s) => s.toLowerCase().includes(q)) ||
        (node.statsCn ? node.statsCn.some((s) => s.toLowerCase().includes(q)) : false)
      ) {
        matches.push(node);
      }
    }
    return matches;
  }, [searchQuery, graph]);

  const matchSet = useMemo(() => new Set(searchMatches.map((n) => n.id)), [searchMatches]);

  useEffect(() => {
    setActiveMatchIndex(0);
  }, [searchQuery]);

  // Compute fit scale for the entire tree
  const getFitScale = useCallback(() => {
    if (!graph) return 0.08;
    const { width, height } = viewportRef.current;
    const pad = 48;
    const sx = Math.max(100, width - pad * 2) / graph.bounds.spanX;
    const sy = Math.max(100, height - pad * 2) / graph.bounds.spanY;
    return Math.max(0.005, Math.min(sx, sy));
  }, [graph]);

  // Keep dynamic state accessible inside the canvas draw loop without recreating callbacks constantly
  const renderStateRef = useRef({
    allocatedSet,
    allocatedModeMap,
    matchSet,
    activeMatchId: null as number | null,
    hoveredId: null as number | null,
    pinnedId: null as number | null,
    startNodeId: undefined as number | undefined,
  });

  renderStateRef.current = {
    allocatedSet,
    allocatedModeMap,
    matchSet,
    activeMatchId: searchMatches[activeMatchIndex]?.id ?? null,
    hoveredId: hoveredNode?.id ?? null,
    pinnedId: pinnedNode?.id ?? null,
    startNodeId: resolvedClassMeta.startNodeId,
  };

  const drawCanvas = useCallback(
    (timeMs = performance.now()) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const { width, height, dpr } = viewportRef.current;
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Background radial dark gradient matching PoE2 theme
      const bgGrad = ctx.createRadialGradient(
        width * 0.5,
        height * 0.45,
        Math.min(width, height) * 0.08,
        width * 0.5,
        height * 0.5,
        Math.max(width, height) * 0.78,
      );
      bgGrad.addColorStop(0, '#121622');
      bgGrad.addColorStop(0.6, '#0d1018');
      bgGrad.addColorStop(1, '#080a0e');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      if (!graph) {
        ctx.restore();
        return;
      }

      const { x: tx, y: ty, scale } = transformRef.current;
      const baseRadius = graph.baseRadius;
      const {
        allocatedSet: alloc,
        allocatedModeMap: modeMap,
        matchSet: matches,
        activeMatchId,
        hoveredId,
        pinnedId,
        startNodeId,
      } = renderStateRef.current;

      // World-space visible rectangle for culling
      const invScale = 1 / scale;
      const padWorld = baseRadius * 6 + 60 * invScale;
      const minVisX = -tx * invScale - padWorld;
      const maxVisX = (width - tx) * invScale + padWorld;
      const minVisY = -ty * invScale - padWorld;
      const maxVisY = (height - ty) * invScale + padWorld;

      ctx.translate(tx, ty);
      ctx.scale(scale, scale);

      const lineBase = Math.max(1.0 * invScale, baseRadius * 0.14);

      // 1) Normal unallocated edges (batched single path)
      ctx.beginPath();
      ctx.strokeStyle = EDGE_NORMAL;
      ctx.lineWidth = Math.max(0.85 * invScale, baseRadius * 0.12);
      ctx.lineCap = 'round';
      for (const edge of graph.edges) {
        const { a, b } = edge;
        if (
          Math.max(a.x, b.x) < minVisX ||
          Math.min(a.x, b.x) > maxVisX ||
          Math.max(a.y, b.y) < minVisY ||
          Math.min(a.y, b.y) > maxVisY
        ) {
          continue;
        }
        const aAlloc = alloc.has(a.id);
        const bAlloc = alloc.has(b.id);
        if (aAlloc || bAlloc) continue;
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      }
      ctx.stroke();

      // 2) Adjacent edges (one allocated, one unallocated)
      ctx.beginPath();
      ctx.strokeStyle = EDGE_ADJACENT;
      ctx.lineWidth = Math.max(1.2 * invScale, baseRadius * 0.18);
      for (const edge of graph.edges) {
        const { a, b } = edge;
        if (
          Math.max(a.x, b.x) < minVisX ||
          Math.min(a.x, b.x) > maxVisX ||
          Math.max(a.y, b.y) < minVisY ||
          Math.min(a.y, b.y) > maxVisY
        ) {
          continue;
        }
        const aAlloc = alloc.has(a.id);
        const bAlloc = alloc.has(b.id);
        if (aAlloc === bAlloc) continue;
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      }
      ctx.stroke();

      // 3) Hovered/pinned neighbor highlight edges
      const focusNodeId = hoveredId ?? pinnedId;
      if (focusNodeId !== null) {
        const focusNode = graph.nodeMap.get(focusNodeId);
        if (focusNode && focusNode.connections.length > 0) {
          ctx.beginPath();
          ctx.strokeStyle = 'rgba(82, 184, 201, 0.72)';
          ctx.lineWidth = Math.max(1.8 * invScale, baseRadius * 0.25);
          for (const cid of focusNode.connections) {
            const target = graph.nodeMap.get(cid);
            if (!target) continue;
            ctx.moveTo(focusNode.x, focusNode.y);
            ctx.lineTo(target.x, target.y);
          }
          ctx.stroke();
        }
      }

      // 4) Allocated-to-allocated glowing edges: normal (gold), weapon set 1 (red), weapon set 2 (green)
      const edgeBuckets: Array<{ mode: 0 | 1 | 2; glow: string; stroke: string; edges: TreeEdge[] }> = [
        { mode: 0, glow: 'rgba(229, 184, 92, 0.28)', stroke: EDGE_ALLOCATED, edges: [] },
        { mode: 1, glow: 'rgba(239, 68, 68, 0.36)', stroke: EDGE_WEAPON_SET_1, edges: [] },
        { mode: 2, glow: 'rgba(34, 197, 94, 0.36)', stroke: EDGE_WEAPON_SET_2, edges: [] },
      ];
      for (const edge of graph.edges) {
        const { a, b } = edge;
        if (
          Math.max(a.x, b.x) < minVisX ||
          Math.min(a.x, b.x) > maxVisX ||
          Math.max(a.y, b.y) < minVisY ||
          Math.min(a.y, b.y) > maxVisY
        ) {
          continue;
        }
        if (alloc.has(a.id) && alloc.has(b.id)) {
          const edgeMode = getAllocatedEdgeMode(modeMap.get(a.id) ?? 0, modeMap.get(b.id) ?? 0);
          if (edgeMode >= 0) {
            edgeBuckets[edgeMode].edges.push(edge);
          }
        }
      }
      ctx.save();
      for (const bucket of edgeBuckets) {
        if (bucket.edges.length === 0) continue;
        ctx.beginPath();
        ctx.strokeStyle = bucket.glow;
        ctx.lineWidth = Math.max(5.5 * invScale, baseRadius * 0.56);
        for (const edge of bucket.edges) {
          ctx.moveTo(edge.a.x, edge.a.y);
          ctx.lineTo(edge.b.x, edge.b.y);
        }
        ctx.stroke();

        ctx.beginPath();
        ctx.strokeStyle = bucket.stroke;
        ctx.lineWidth = Math.max(2.3 * invScale, baseRadius * 0.28);
        for (const edge of bucket.edges) {
          ctx.moveTo(edge.a.x, edge.a.y);
          ctx.lineTo(edge.b.x, edge.b.y);
        }
        ctx.stroke();
      }
      ctx.restore();

      const pulse = 0.5 + 0.5 * Math.sin(timeMs * 0.006);
      const showDetail = scale * baseRadius >= 4.2;

      // Enforce legible minimum screen radii when zoomed out to full-tree view
      const minNormalR = 2.0 * invScale;
      const minNotableR = 3.4 * invScale;
      const minKeystoneR = 5.0 * invScale;

      // 5) Render nodes
      for (const node of graph.sortedNodes) {
        if (node.x < minVisX || node.x > maxVisX || node.y < minVisY || node.y > maxVisY) {
          continue;
        }
        const rawR = getNodeRadius(node, baseRadius);
        const minR =
          node.type === 'keystone' || node.type === 'classStart'
            ? minKeystoneR
            : node.type === 'notable' || node.type === 'jewel' || node.type === 'mastery'
              ? minNotableR
              : minNormalR;
        const r = Math.max(rawR, minR);
        const isAlloc = alloc.has(node.id);
        const nodeAllocMode = isAlloc ? (modeMap.get(node.id) ?? 0) : 0;
        const isMatch = matches.has(node.id);
        const isActiveMatch = node.id === activeMatchId;
        const isHovered = node.id === hoveredId;
        const isPinned = node.id === pinnedId;
        const isClassOrigin = startNodeId !== undefined && node.id === startNodeId;

        // Halo for allocated nodes (gold for normal, red for weapon set 1, green for weapon set 2)
        if (isAlloc) {
          ctx.beginPath();
          ctx.arc(node.x, node.y, r * 1.95, 0, Math.PI * 2);
          const strong = node.type === 'keystone' || node.type === 'notable';
          if (nodeAllocMode === 1) {
            ctx.fillStyle = strong ? 'rgba(239, 68, 68, 0.34)' : 'rgba(239, 68, 68, 0.24)';
          } else if (nodeAllocMode === 2) {
            ctx.fillStyle = strong ? 'rgba(34, 197, 94, 0.34)' : 'rgba(34, 197, 94, 0.24)';
          } else {
            ctx.fillStyle = strong ? 'rgba(229, 184, 92, 0.24)' : 'rgba(229, 184, 92, 0.16)';
          }
          ctx.fill();
        }

        // Current class start beacon
        if (isClassOrigin) {
          ctx.beginPath();
          ctx.arc(node.x, node.y, r * (1.75 + pulse * 0.15), 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(217, 164, 65, 0.55)';
          ctx.lineWidth = Math.max(2 * invScale, baseRadius * 0.18);
          ctx.stroke();
        }

        // Search match pulsing highlight (bright cyan / amber for active match)
        if (isMatch) {
          const ringR = r * (isActiveMatch ? 2.25 + pulse * 0.55 : 1.85 + pulse * 0.35);
          ctx.beginPath();
          ctx.arc(node.x, node.y, ringR, 0, Math.PI * 2);
          ctx.fillStyle = isActiveMatch
            ? `rgba(245, 189, 65, ${0.22 + pulse * 0.18})`
            : `rgba(34, 211, 238, ${0.14 + pulse * 0.14})`;
          ctx.fill();
          ctx.strokeStyle = isActiveMatch ? '#fbbf24' : '#22d3ee';
          ctx.lineWidth = Math.max(isActiveMatch ? 2.6 * invScale : 1.8 * invScale, baseRadius * 0.2);
          ctx.stroke();
        }

        // Node fill & stroke by type
        let fill = '#181e2c';
        let stroke = '#485470';
        let strokeWidth = lineBase;

        switch (node.type) {
          case 'classStart':
            fill = isAlloc || isClassOrigin ? '#3f2f16' : '#1e2436';
            stroke = isAlloc || isClassOrigin ? '#f3c669' : '#8b7344';
            strokeWidth = lineBase * 1.9;
            break;
          case 'keystone':
            fill = isAlloc ? '#523815' : '#221d1a';
            stroke = isAlloc ? '#ffd26b' : '#b88f4c';
            strokeWidth = lineBase * 2.1;
            break;
          case 'notable':
            fill = isAlloc ? '#4d3616' : '#1d2232';
            stroke = isAlloc ? '#f0c365' : '#967c4c';
            strokeWidth = lineBase * 1.7;
            break;
          case 'jewel':
            fill = isAlloc ? '#143f48' : '#14222c';
            stroke = isAlloc ? '#5eead4' : '#4a8ea3';
            strokeWidth = lineBase * 1.65;
            break;
          case 'ascendancy':
            fill = isAlloc ? '#452b58' : '#1e192d';
            stroke = isAlloc ? '#f0c365' : '#8a6bb8';
            strokeWidth = lineBase * 1.45;
            break;
          case 'mastery':
            fill = isAlloc ? '#16354f' : '#132030';
            stroke = isAlloc ? '#7dd3fc' : '#4c7596';
            strokeWidth = lineBase * 1.5;
            break;
          case 'normal':
          default:
            fill = isAlloc ? '#c8993e' : '#151a27';
            stroke = isAlloc ? '#fde093' : '#4b5670';
            strokeWidth = lineBase * 1.1;
            break;
        }

        if (nodeAllocMode === 1) {
          fill = node.type === 'notable' ? '#5c1919' : '#b91c1c';
          stroke = '#ff6b6b';
          strokeWidth = Math.max(strokeWidth * 1.35, lineBase * 1.55);
        } else if (nodeAllocMode === 2) {
          fill = node.type === 'notable' ? '#144a2a' : '#15803d';
          stroke = '#4ade80';
          strokeWidth = Math.max(strokeWidth * 1.35, lineBase * 1.55);
        }

        drawNodeShape(ctx, node, r);
        ctx.fillStyle = fill;
        ctx.fill();

        // Draw real PoE2 passive tree sprite icon inside node frame when zoomed in enough
        const sprites = spriteRef.current;
        let drewSprite = false;
        if (sprites && node.icon && r * scale >= 4.2) {
          const coord = sprites.icons[node.icon] ?? sprites.iconsLower.get(node.icon.toLowerCase());
          const sheet = isAlloc
            ? sprites.activeReady
              ? sprites.activeImg
              : sprites.inactiveReady
                ? sprites.inactiveImg
                : null
            : sprites.inactiveReady
              ? sprites.inactiveImg
              : sprites.activeReady
                ? sprites.activeImg
                : null;
          if (coord && sheet) {
            const [sx, sy] = coord;
            const ts = sprites.tileSize;
            const iconR = r * 0.92;
            ctx.save();
            drawNodeShape(ctx, node, iconR);
            ctx.clip();
            ctx.drawImage(sheet, sx, sy, ts, ts, node.x - iconR, node.y - iconR, iconR * 2, iconR * 2);
            if (nodeAllocMode === 1) {
              ctx.fillStyle = 'rgba(239, 68, 68, 0.22)';
              ctx.fillRect(node.x - iconR, node.y - iconR, iconR * 2, iconR * 2);
            } else if (nodeAllocMode === 2) {
              ctx.fillStyle = 'rgba(34, 197, 94, 0.22)';
              ctx.fillRect(node.x - iconR, node.y - iconR, iconR * 2, iconR * 2);
            }
            ctx.restore();
            drewSprite = true;
          }
        }

        drawNodeShape(ctx, node, r);
        ctx.strokeStyle = isHovered || isPinned ? '#5eead4' : stroke;
        ctx.lineWidth = isHovered || isPinned ? Math.max(strokeWidth * 1.55, 2.2 * invScale) : strokeWidth;
        ctx.stroke();

        // Inner bevel / core gem detail when zoomed in enough (fallback when sprite unavailable)
        if (showDetail && !drewSprite) {
          if (node.type === 'notable' || node.type === 'keystone') {
            drawNodeShape(ctx, node, r * 0.62);
            ctx.fillStyle =
              nodeAllocMode === 1
                ? '#f87171'
                : nodeAllocMode === 2
                  ? '#4ade80'
                  : isAlloc
                    ? '#f3c669'
                    : '#2f374f';
            ctx.fill();
          } else if (node.type === 'jewel') {
            drawPolygon(ctx, node.x, node.y, r * 0.52, 4, 0);
            ctx.fillStyle = isAlloc ? '#52e0d4' : '#2d5868';
            ctx.fill();
          } else if (node.type === 'classStart') {
            ctx.beginPath();
            ctx.arc(node.x, node.y, r * 0.52, 0, Math.PI * 2);
            ctx.fillStyle = isAlloc || isClassOrigin ? '#e5b85c' : '#39425a';
            ctx.fill();
          } else if (node.type === 'ascendancy') {
            ctx.beginPath();
            ctx.arc(node.x, node.y, r * 0.48, 0, Math.PI * 2);
            ctx.fillStyle = isAlloc ? '#f0c365' : '#57417a';
            ctx.fill();
          } else if (node.type === 'mastery') {
            ctx.beginPath();
            ctx.arc(node.x, node.y, r * 0.42, 0, Math.PI * 2);
            ctx.fillStyle = isAlloc ? '#bae6fd' : '#345875';
            ctx.fill();
          } else if (isAlloc) {
            ctx.beginPath();
            ctx.arc(node.x, node.y, r * 0.42, 0, Math.PI * 2);
            ctx.fillStyle =
              nodeAllocMode === 1 ? '#fecaca' : nodeAllocMode === 2 ? '#bbf7d0' : '#fff1c1';
            ctx.fill();
          }
        }
      }

      // 6) Labels for keystones / class starts / active search match when reasonably zoomed in
      if (scale * baseRadius >= 11) {
        ctx.font = `600 ${Math.max(10 * invScale, baseRadius * 0.85)}px system-ui, -apple-system, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        for (const node of graph.sortedNodes) {
          if (
            node.type !== 'keystone' &&
            node.type !== 'classStart' &&
            node.id !== activeMatchId
          ) {
            continue;
          }
          if (node.x < minVisX || node.x > maxVisX || node.y < minVisY || node.y > maxVisY) {
            continue;
          }
          const r = getNodeRadius(node, baseRadius);
          const ly = node.y + r + baseRadius * 0.35;
          const label = localizedText(node.name, node.nameCn);
          ctx.fillStyle = 'rgba(8, 10, 14, 0.82)';
          ctx.fillText(label, node.x + invScale, ly + invScale);
          ctx.fillStyle = node.id === activeMatchId ? '#fbbf24' : '#e5d3aa';
          ctx.fillText(label, node.x, ly);
        }
      }

      ctx.restore();
    },
    [graph],
  );

  const scheduleDraw = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame((t) => {
      rafRef.current = null;
      drawCanvas(t);
    });
  }, [drawCanvas]);

  const updateZoomBadge = useCallback(() => {
    const fit = getFitScale();
    if (fit > 0) {
      setZoomPercent(Math.round((transformRef.current.scale / fit) * 100));
    }
  }, [getFitScale]);

  const fitView = useCallback(() => {
    if (!graph) return;
    const { width, height } = viewportRef.current;
    const scale = getFitScale();
    transformRef.current = {
      x: width / 2 - graph.bounds.centerX * scale,
      y: height / 2 - graph.bounds.centerY * scale,
      scale,
    };
    updateZoomBadge();
    scheduleDraw();
  }, [graph, getFitScale, updateZoomBadge, scheduleDraw]);

  const focusNodes = useCallback(
    (nodes: PassiveTreeNode[], maxScaleBoost = 3.2) => {
      if (!graph || nodes.length === 0) {
        fitView();
        return;
      }
      const { width, height } = viewportRef.current;
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const n of nodes) {
        if (n.x < minX) minX = n.x;
        if (n.x > maxX) maxX = n.x;
        if (n.y < minY) minY = n.y;
        if (n.y > maxY) maxY = n.y;
      }
      const pad = 96;
      const spanX = Math.max(graph.baseRadius * 24, maxX - minX);
      const spanY = Math.max(graph.baseRadius * 24, maxY - minY);
      const fit = getFitScale();
      const targetScale = Math.min(
        fit * maxScaleBoost,
        Math.max(fit * 0.9, Math.min((width - pad * 2) / spanX, (height - pad * 2) / spanY)),
      );
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      transformRef.current = {
        x: width / 2 - cx * targetScale,
        y: height / 2 - cy * targetScale,
        scale: targetScale,
      };
      updateZoomBadge();
      scheduleDraw();
    },
    [graph, fitView, getFitScale, updateZoomBadge, scheduleDraw],
  );

  const focusAllocated = useCallback(() => {
    if (!graph) return;
    const allocatedNodes: PassiveTreeNode[] = [];
    for (const id of allocatedNodeIds) {
      const n = graph.nodeMap.get(id);
      if (n) allocatedNodes.push(n);
    }
    if (allocatedNodes.length > 0) {
      focusNodes(allocatedNodes, 5.5);
      return;
    }
    if (resolvedClassMeta.startNodeId !== undefined) {
      const startNode = graph.nodeMap.get(resolvedClassMeta.startNodeId);
      if (startNode) {
        focusNodes([startNode], 5.5);
        return;
      }
    }
    fitView();
  }, [graph, allocatedNodeIds, resolvedClassMeta.startNodeId, focusNodes, fitView]);

  const jumpToNode = useCallback(
    (node: PassiveTreeNode) => {
      if (!graph) return;
      const { width, height } = viewportRef.current;
      const fit = getFitScale();
      const scale = Math.max(transformRef.current.scale, fit * 4.5);
      transformRef.current = {
        x: width / 2 - node.x * scale,
        y: height / 2 - node.y * scale,
        scale,
      };
      updateZoomBadge();
      scheduleDraw();
    },
    [graph, getFitScale, updateZoomBadge, scheduleDraw],
  );

  const zoomAtPoint = useCallback(
    (screenX: number, screenY: number, factor: number) => {
      if (!graph) return;
      const fit = getFitScale();
      const minScale = fit * 0.45;
      const maxScale = fit * 22;
      const cur = transformRef.current;
      const nextScale = Math.max(minScale, Math.min(maxScale, cur.scale * factor));
      if (nextScale === cur.scale) return;

      const worldX = (screenX - cur.x) / cur.scale;
      const worldY = (screenY - cur.y) / cur.scale;
      transformRef.current = {
        scale: nextScale,
        x: screenX - worldX * nextScale,
        y: screenY - worldY * nextScale,
      };
      updateZoomBadge();
      scheduleDraw();
    },
    [graph, getFitScale, updateZoomBadge, scheduleDraw],
  );

  // Keep latest initial-framing helpers in refs so node clicks never reset zoom/pan
  const initialFocusRef = useRef<() => void>(() => {});
  initialFocusRef.current = () => {
    if (allocatedNodeIds.length > 0) {
      focusAllocated();
    } else {
      fitView();
    }
  };

  // ResizeObserver for responsive HiDPI canvas
  const initializedKeyRef = useRef<string | null>(null);
  const currentInitKey = graph ? `${graph.nodes.length}:${buildId ?? ''}` : null;
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const updateSize = () => {
      const rect = container.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const nextW = Math.round(rect.width * dpr);
      const nextH = Math.round(rect.height * dpr);
      viewportRef.current = { width: rect.width, height: rect.height, dpr };
      if (canvas.width !== nextW || canvas.height !== nextH) {
        canvas.width = nextW;
        canvas.height = nextH;
      }
      if (currentInitKey && initializedKeyRef.current !== currentInitKey) {
        initializedKeyRef.current = currentInitKey;
        initialFocusRef.current();
      }
      drawCanvas();
    };

    const observer = new ResizeObserver(updateSize);
    observer.observe(container);
    updateSize();

    return () => {
      observer.disconnect();
    };
  }, [currentInitKey, drawCanvas]);

  // Redraw when allocated nodes / weapon set modes / hover / pinned / search / sprite sheets change
  useEffect(() => {
    scheduleDraw();
  }, [allocatedSet, allocatedModeMap, hoveredNode, pinnedNode, searchMatches, activeMatchIndex, resolvedClassMeta, spritesLoadedVersion, scheduleDraw]);

  // Run pulse animation loop only while search matches exist
  useEffect(() => {
    if (searchMatches.length === 0) return;
    let alive = true;
    let animId = 0;
    const tick = (t: number) => {
      if (!alive) return;
      drawCanvas(t);
      animId = window.requestAnimationFrame(tick);
    };
    animId = window.requestAnimationFrame(tick);
    return () => {
      alive = false;
      window.cancelAnimationFrame(animId);
    };
  }, [searchMatches.length, drawCanvas]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

  // Hit-testing via uniform spatial grid
  const hitTestNode = useCallback(
    (screenX: number, screenY: number): PassiveTreeNode | null => {
      if (!graph) return null;
      const { x: tx, y: ty, scale } = transformRef.current;
      const worldX = (screenX - tx) / scale;
      const worldY = (screenY - ty) / scale;
      const { cellSize, cells } = graph.grid;
      const cx = Math.floor(worldX / cellSize);
      const cy = Math.floor(worldY / cellSize);

      const minHitPx = 12 / scale;
      const maxSearchR = Math.max(graph.baseRadius * 2.5, minHitPx);
      const cellRange = Math.min(3, Math.max(1, Math.ceil(maxSearchR / cellSize)));
      let best: PassiveTreeNode | null = null;
      let bestDist = Infinity;

      for (let dx = -cellRange; dx <= cellRange; dx++) {
        for (let dy = -cellRange; dy <= cellRange; dy++) {
          const bucket = cells.get(cellKey(cx + dx, cy + dy));
          if (!bucket) continue;
          for (const node of bucket) {
            const hitR = Math.max(getNodeRadius(node, graph.baseRadius) * 1.25, minHitPx);
            const dist = Math.hypot(node.x - worldX, node.y - worldY);
            if (dist <= hitR && dist < bestDist) {
              bestDist = dist;
              best = node;
            }
          }
        }
      }
      return best;
    },
    [graph],
  );

  // Native non-passive wheel listener so preventDefault reliably stops page scrolling while zooming
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.16 : 1 / 1.16;
      zoomAtPoint(sx, sy, factor);
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      canvas.removeEventListener('wheel', onWheel);
    };
  }, [zoomAtPoint]);

  const handleMouseDown = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    dragRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      originX: transformRef.current.x,
      originY: transformRef.current.y,
    };
    setIsDragging(true);
  }, []);

  const handleMouseMove = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      if (dragRef.current.active) {
        const dx = e.clientX - dragRef.current.startX;
        const dy = e.clientY - dragRef.current.startY;
        if (Math.hypot(dx, dy) > 4) {
          dragRef.current.moved = true;
        }
        if (dragRef.current.moved) {
          transformRef.current = {
            ...transformRef.current,
            x: dragRef.current.originX + dx,
            y: dragRef.current.originY + dy,
          };
          scheduleDraw();
          return;
        }
      }

      const hit = hitTestNode(sx, sy);
      if (hit?.id !== hoveredNode?.id) {
        setHoveredNode(hit);
        if (hit && !pinnedNode) {
          setTooltipPos({ x: sx, y: sy });
        }
      } else if (hit && !pinnedNode) {
        setTooltipPos({ x: sx, y: sy });
      }
    },
    [hitTestNode, hoveredNode?.id, pinnedNode, scheduleDraw],
  );

  const handleMouseUp = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      if (!dragRef.current.active) return;
      const wasMoved = dragRef.current.moved;
      dragRef.current.active = false;
      dragRef.current.moved = false;
      setIsDragging(false);

      if (!wasMoved && e.button === 0) {
        const rect = e.currentTarget.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const hit = hitTestNode(sx, sy);
        if (hit) {
          if (editMode) {
            if (!busy) {
              void onToggleNode(hit.id, editAllocMode);
            }
          } else {
            // In view mode, left-click pins/unpins tooltip safely without modifying passives
            setPinnedNode((prev) => (prev?.id === hit.id ? null : hit));
            setTooltipPos({ x: sx, y: sy });
          }
        } else {
          setPinnedNode(null);
        }
      }
    },
    [hitTestNode, editMode, editAllocMode, busy, onToggleNode],
  );

  const handleMouseLeave = useCallback(() => {
    dragRef.current.active = false;
    dragRef.current.moved = false;
    setIsDragging(false);
    setHoveredNode(null);
  }, []);

  const handleContextMenu = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const hit = hitTestNode(sx, sy);
      if (hit) {
        e.preventDefault();
        setPinnedNode(hit);
        setTooltipPos({ x: sx, y: sy });
      }
    },
    [hitTestNode],
  );

  const handleLookup = useCallback(
    async (node: PassiveTreeNode) => {
      if (!onLookupPoe2Db) return;
      const key = node.name;
      setLookupLoadingKey(key);
      try {
        const res = await onLookupPoe2Db('passive', node.name);
        setEnrichmentCache((prev) => ({ ...prev, [key]: res }));
      } catch {
        setEnrichmentCache((prev) => ({ ...prev, [key]: null }));
      } finally {
        setLookupLoadingKey((cur) => (cur === key ? null : cur));
      }
    },
    [onLookupPoe2Db],
  );

  const handleStepMatch = useCallback(
    (delta: number) => {
      if (searchMatches.length === 0) return;
      const next = (activeMatchIndex + delta + searchMatches.length) % searchMatches.length;
      setActiveMatchIndex(next);
      jumpToNode(searchMatches[next]);
    },
    [searchMatches, activeMatchIndex, jumpToNode],
  );

  const tooltipNode = pinnedNode ?? hoveredNode;
  const tooltipStyle = useMemo<React.CSSProperties>(() => {
    const vw = viewportRef.current.width || 800;
    const vh = viewportRef.current.height || 600;
    const width = 300;
    const estHeight = 220;
    let left = tooltipPos.x + 18;
    let top = tooltipPos.y + 18;
    if (left + width > vw - 12) {
      left = Math.max(12, tooltipPos.x - width - 16);
    }
    if (top + estHeight > vh - 12) {
      top = Math.max(64, vh - estHeight - 16);
    }
    return { left, top, width };
  }, [tooltipPos]);

  const { ascendAllocatedCount, weaponSet1Count, weaponSet2Count } = useMemo(() => {
    let asc = 0;
    let ws1 = 0;
    let ws2 = 0;
    for (const id of allocatedNodeIds) {
      const mode = allocatedModeMap.get(id) ?? 0;
      if (mode === 1) ws1++;
      else if (mode === 2) ws2++;
      const n = graph?.nodeMap.get(id);
      if (n?.type === 'ascendancy') asc++;
    }
    return { ascendAllocatedCount: asc, weaponSet1Count: ws1, weaponSet2Count: ws2 };
  }, [graph, allocatedNodeIds, allocatedModeMap]);

  const tooltipAllocMode = tooltipNode && allocatedSet.has(tooltipNode.id)
    ? (allocatedModeMap.get(tooltipNode.id) ?? 0)
    : -1;

  const activeEnrichment = tooltipNode ? enrichmentCache[tooltipNode.name] : undefined;

  return (
    <div
      ref={containerRef}
      className="relative h-full min-h-[520px] w-full select-none overflow-hidden rounded-lg border border-poe-border bg-poe-bg"
    >
      {/* Main Canvas */}
      <canvas
        ref={canvasRef}
        className={`block h-full w-full ${
          isDragging
            ? 'cursor-grabbing'
            : hoveredNode
              ? 'cursor-pointer'
              : 'cursor-grab'
        }`}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseLeave}
        onContextMenu={handleContextMenu}
      />

      {/* Top Overlay Toolbar */}
      <div className="pointer-events-none absolute inset-x-3 top-3 z-20 flex flex-wrap items-center justify-between gap-2">
        {/* Left: Search + Class & Points badges */}
        <div className="pointer-events-auto flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-lg border border-poe-border bg-poe-panel/95 px-2.5 py-1.5 shadow-lg backdrop-blur">
            <Search className="h-3.5 w-3.5 shrink-0 text-poe-gold" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleStepMatch(e.shiftKey ? -1 : 1);
                } else if (e.key === 'Escape') {
                  setSearchQuery('');
                  searchInputRef.current?.blur();
                }
              }}
              placeholder="搜索天赋名称或词缀..."
              className="w-44 bg-transparent text-xs text-zinc-100 placeholder-zinc-500 outline-none sm:w-56"
            />
            {searchQuery && (
              <>
                <span className="rounded bg-poe-surface px-1.5 py-0.5 text-[11px] font-medium text-cyan-300">
                  {searchMatches.length > 0
                    ? `${activeMatchIndex + 1}/${searchMatches.length}`
                    : '0'}
                </span>
                <button
                  type="button"
                  title="上一个匹配 (Shift+Enter)"
                  disabled={searchMatches.length === 0}
                  onClick={() => handleStepMatch(-1)}
                  className="rounded p-0.5 text-zinc-400 transition hover:bg-poe-surface hover:text-zinc-100 disabled:opacity-30"
                >
                  <ChevronUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  title="下一个匹配 (Enter)"
                  disabled={searchMatches.length === 0}
                  onClick={() => handleStepMatch(1)}
                  className="rounded p-0.5 text-zinc-400 transition hover:bg-poe-surface hover:text-zinc-100 disabled:opacity-30"
                >
                  <ChevronDown className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  title="清空搜索"
                  onClick={() => setSearchQuery('')}
                  className="rounded p-0.5 text-zinc-400 transition hover:bg-poe-surface hover:text-zinc-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </>
            )}
          </div>

          {/* Class & Ascendancy badge */}
          <div className="flex items-center gap-1.5 rounded-lg border border-poe-border bg-poe-panel/95 px-2.5 py-1.5 text-xs shadow-lg backdrop-blur">
            <span className="font-medium text-poe-gold">{resolvedClassMeta.className}</span>
            {resolvedClassMeta.ascendClassName && (
              <>
                <span className="text-zinc-600">/</span>
                <span className="font-medium text-violet-300">
                  {resolvedClassMeta.ascendClassName}
                </span>
              </>
            )}
          </div>

          {/* Allocated Points Badge */}
          <div className="flex items-center gap-2 rounded-lg border border-poe-goldDim/60 bg-poe-panel/95 px-2.5 py-1.5 text-xs shadow-lg backdrop-blur">
            <Sparkles className="h-3.5 w-3.5 text-poe-gold" />
            <span className="text-zinc-300">
              已点天赋 <strong className="font-semibold text-poe-gold">{allocatedNodeIds.length}</strong>
            </span>
            {weaponSet1Count > 0 && (
              <span className="border-l border-poe-border pl-2 text-red-400">
                武器1 <strong>{weaponSet1Count}</strong>
              </span>
            )}
            {weaponSet2Count > 0 && (
              <span className="border-l border-poe-border pl-2 text-emerald-400">
                武器2 <strong>{weaponSet2Count}</strong>
              </span>
            )}
            {ascendAllocatedCount > 0 && (
              <span className="border-l border-poe-border pl-2 text-violet-300">
                升华 <strong>{ascendAllocatedCount}</strong>
              </span>
            )}
            {treeData?.version && (
              <span className="hidden border-l border-poe-border pl-2 text-[11px] text-zinc-500 md:inline">
                v{treeData.version}
              </span>
            )}
          </div>
        </div>

        {/* Right: Zoom & Focus controls */}
        <div className="pointer-events-auto flex items-center gap-1 rounded-lg border border-poe-border bg-poe-panel/95 p-1 shadow-lg backdrop-blur">
          <button
            type="button"
            onClick={() =>
              zoomAtPoint(viewportRef.current.width / 2, viewportRef.current.height / 2, 1.3)
            }
            title="放大"
            className="rounded p-1.5 text-zinc-300 transition hover:bg-poe-surface hover:text-poe-gold"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
          <span className="min-w-[44px] text-center text-[11px] font-medium tabular-nums text-zinc-400">
            {zoomPercent}%
          </span>
          <button
            type="button"
            onClick={() =>
              zoomAtPoint(viewportRef.current.width / 2, viewportRef.current.height / 2, 1 / 1.3)
            }
            title="缩小"
            className="rounded p-1.5 text-zinc-300 transition hover:bg-poe-surface hover:text-poe-gold"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <div className="mx-0.5 h-4 w-px bg-poe-border" />
          <button
            type="button"
            onClick={fitView}
            title="重置视野适应全图"
            className="flex items-center gap-1 rounded px-2 py-1 text-xs text-zinc-300 transition hover:bg-poe-surface hover:text-poe-gold"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">适应</span>
          </button>
          <button
            type="button"
            onClick={focusAllocated}
            title="聚焦已点天赋"
            className="flex items-center gap-1 rounded border border-poe-goldDim/50 bg-poe-gold/10 px-2 py-1 text-xs font-medium text-poe-gold transition hover:bg-poe-gold/20"
          >
            <Crosshair className="h-3.5 w-3.5" />
            <span>聚焦已点天赋</span>
          </button>
          <div className="mx-0.5 h-4 w-px bg-poe-border" />
          <button
            type="button"
            role="switch"
            aria-checked={editMode}
            onClick={() => setEditMode((v) => !v)}
            title={editMode ? '点击关闭编辑模式（锁定天赋防误触）' : '点击开启编辑模式（左键分配/取消天赋）'}
            className={`flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition border ${
              editMode
                ? 'border-amber-400/75 bg-amber-500/20 text-amber-200 shadow-[0_0_12px_rgba(245,158,11,0.22)] hover:bg-amber-500/30'
                : 'border-poe-border bg-poe-surface/90 text-zinc-300 hover:border-poe-goldDim hover:text-poe-gold'
            }`}
          >
            {editMode ? (
              <>
                <Pencil className="h-3.5 w-3.5 text-amber-300" />
                <span>编辑模式：开</span>
              </>
            ) : (
              <>
                <Lock className="h-3.5 w-3.5 text-zinc-400" />
                <span>编辑模式：关</span>
              </>
            )}
          </button>
          {editMode && (
            <div className="flex items-center rounded border border-poe-border bg-poe-bg/90 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setEditAllocMode(0)}
                className={`rounded px-1.5 py-0.5 font-medium transition ${
                  editAllocMode === 0
                    ? 'bg-poe-gold/25 text-poe-gold'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                普通
              </button>
              <button
                type="button"
                onClick={() => setEditAllocMode(1)}
                className={`rounded px-1.5 py-0.5 font-medium transition ${
                  editAllocMode === 1
                    ? 'bg-red-500/25 text-red-300'
                    : 'text-zinc-400 hover:text-red-300'
                }`}
              >
                武器1
              </button>
              <button
                type="button"
                onClick={() => setEditAllocMode(2)}
                className={`rounded px-1.5 py-0.5 font-medium transition ${
                  editAllocMode === 2
                    ? 'bg-emerald-500/25 text-emerald-300'
                    : 'text-zinc-400 hover:text-emerald-300'
                }`}
              >
                武器2
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Legend */}
      <div className="pointer-events-none absolute bottom-3 left-3 z-10 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-poe-border/80 bg-poe-panel/85 px-3 py-1.5 text-[11px] text-zinc-400 backdrop-blur">
        <span className="flex items-center gap-1">
          <span className="inline-block h-2.5 w-2.5 rounded-full border border-amber-300 bg-[#c8993e]" />
          普通天赋
        </span>
        <span className="flex items-center gap-1 text-red-300">
          <span className="inline-block h-2.5 w-2.5 rounded-full border border-[#ff6b6b] bg-[#b91c1c]" />
          武器天赋 1
        </span>
        <span className="flex items-center gap-1 text-emerald-300">
          <span className="inline-block h-2.5 w-2.5 rounded-full border border-[#4ade80] bg-[#15803d]" />
          武器天赋 2
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block h-2.5 w-2.5 rounded-full border border-[#967c4c] bg-[#1d2232]" />
          核心
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block h-2.5 w-2.5 rotate-45 border border-amber-400 bg-[#221d1a]" />
          基石
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block h-2.5 w-2.5 rotate-45 border border-cyan-400 bg-[#14222c]" />
          珠宝
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block h-2.5 w-2.5 rounded-full border border-violet-400 bg-[#1e192d]" />
          升华
        </span>
      </div>

      {/* Busy / Nodes count corner indicator */}
      {graph && (
        <div className="pointer-events-none absolute bottom-3 right-3 z-10 flex items-center gap-2 rounded-md border border-poe-border/80 bg-poe-panel/85 px-2.5 py-1 text-[11px] text-zinc-500 backdrop-blur">
          {busy && <Loader2 className="h-3 w-3 animate-spin text-poe-gold" />}
          <span>节点 {graph.nodes.length.toLocaleString()}</span>
        </div>
      )}

      {/* Floating Rich PoE Tooltip (pointer-events-none when unpinned; selectable text when pinned) */}
      {tooltipNode && !treeLoading && (
        <div
          style={tooltipStyle}
          onMouseDown={(e) => {
            if (pinnedNode) e.stopPropagation();
          }}
          className={`absolute z-30 rounded-lg border border-poe-goldDim/70 bg-[#0d1017]/95 p-3 shadow-2xl ring-1 ring-black/60 backdrop-blur-md ${
            pinnedNode ? 'pointer-events-auto select-text' : 'pointer-events-none select-none'
          }`}
        >
          <div className="flex items-start justify-between gap-2 border-b border-poe-border pb-2">
            <div className="min-w-0">
              <div
                className={`text-sm font-semibold leading-snug ${NODE_TYPE_META[tooltipNode.type].titleClass}`}
              >
                {localizedText(tooltipNode.name, tooltipNode.nameCn)}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <span
                  className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${NODE_TYPE_META[tooltipNode.type].badgeClass}`}
                >
                  {NODE_TYPE_META[tooltipNode.type].label}
                </span>
                {tooltipNode.ascendancyName && (
                  <span className="rounded border border-violet-400/50 bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-medium text-violet-300">
                    {tooltipNode.ascendancyNameCn || tooltipNode.ascendancyName}
                  </span>
                )}
                <span
                  className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                    tooltipAllocMode === 1
                      ? 'border-red-400/70 bg-red-500/20 text-red-300'
                      : tooltipAllocMode === 2
                        ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-300'
                        : tooltipAllocMode === 0
                          ? 'border-amber-400/60 bg-amber-500/20 text-amber-300'
                          : 'border-zinc-700 bg-zinc-800/80 text-zinc-400'
                  }`}
                >
                  {tooltipAllocMode === 1
                    ? '武器天赋 1'
                    : tooltipAllocMode === 2
                      ? '武器天赋 2'
                      : tooltipAllocMode === 0
                        ? '已点亮'
                        : '未点亮'}
                </span>
              </div>
            </div>
            {pinnedNode && (
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    const title = localizedText(tooltipNode.name, tooltipNode.nameCn);
                    const lines = localizedLines(tooltipNode.stats, tooltipNode.statsCn);
                    const text = [title, ...lines].join('\n');
                    void navigator.clipboard?.writeText(text).then(() => {
                      setCopiedNodeId(tooltipNode.id);
                      window.setTimeout(() => {
                        setCopiedNodeId((cur) => (cur === tooltipNode.id ? null : cur));
                      }, 1500);
                    });
                  }}
                  title="复制节点名称与词缀"
                  className="rounded p-1 text-zinc-400 transition hover:bg-poe-surface hover:text-poe-gold"
                >
                  {copiedNodeId === tooltipNode.id ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setPinnedNode(null)}
                  title="关闭固定提示"
                  className="rounded p-1 text-zinc-500 transition hover:bg-poe-surface hover:text-zinc-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Stats list (offline zh-rCN with English fallback) */}
          <div className="mt-2 space-y-1 text-xs leading-relaxed">
            {tooltipNode.stats.length > 0 ? (
              localizedLines(tooltipNode.stats, tooltipNode.statsCn).map((line, i) => (
                <div key={i} className="text-[#8fb4ff]">
                  {line}
                </div>
              ))
            ) : (
              <div className="italic text-zinc-500">无属性词缀描述</div>
            )}
          </div>

          {/* Cached poe2db description */}
          {activeEnrichment?.description && (
            <div className="mt-2 border-t border-poe-border/70 pt-2 text-[11px] leading-relaxed text-zinc-400">
              {activeEnrichment.description}
            </div>
          )}

          {/* Actions footer */}
          {(busy || onLookupPoe2Db) && (
            <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-poe-border/70 pt-2 text-[11px]">
              <span className="text-zinc-400">{busy ? '计算中...' : ''}</span>
              {onLookupPoe2Db && (
                <div className="flex items-center gap-1.5">
                  {activeEnrichment?.url ? (
                    <a
                      href={activeEnrichment.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded border border-poe-gem/50 bg-poe-gem/15 px-2 py-0.5 text-[11px] font-medium text-teal-300 transition hover:bg-poe-gem/25"
                    >
                      <ExternalLink className="h-3 w-3" />
                      poe2db.tw
                    </a>
                  ) : (
                    <button
                      type="button"
                      disabled={lookupLoadingKey === tooltipNode.name}
                      onClick={() => void handleLookup(tooltipNode)}
                      className="inline-flex items-center gap-1 rounded border border-poe-goldDim/50 bg-poe-surface px-2 py-0.5 text-[11px] font-medium text-poe-gold transition hover:border-poe-gold hover:bg-poe-gold/15 disabled:opacity-50"
                    >
                      {lookupLoadingKey === tooltipNode.name ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <ExternalLink className="h-3 w-3" />
                      )}
                      poe2db.tw
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Loading Overlay */}
      {treeLoading && (
        <div className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-3 bg-poe-bg/85 backdrop-blur-sm">
          <div className="relative flex h-12 w-12 items-center justify-center">
            <div className="absolute inset-0 animate-ping rounded-full bg-poe-gold/20" />
            <Loader2 className="h-8 w-8 animate-spin text-poe-gold" />
          </div>
          <div className="text-sm font-medium text-poe-gold">正在加载天赋树...</div>
        </div>
      )}

      {/* Empty State */}
      {!treeLoading && (!treeData || treeData.nodes.length === 0) && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-2 bg-poe-bg/90 text-center">
          <Sparkles className="h-8 w-8 text-zinc-600" />
          <div className="text-sm font-medium text-zinc-300">暂无天赋树数据</div>
        </div>
      )}
    </div>
  );
};

export default PassiveTreeView;
