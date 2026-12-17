import { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { SharedValue, useAnimatedReaction, useAnimatedStyle, useFrameCallback, useSharedValue } from 'react-native-reanimated';
import Svg, { Defs, Ellipse, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';

import { IconifyIcon } from '@/components/iconify-icon';

/**
 * Revolving ring of nine app tiles, matched to the reference video:
 * - Tiles stand radially, 40° apart, like revolving-door leaves; the ring turns continuously (≈ 22 s per turn),
 *   front tiles travelling left → right and going edge-on in the middle.
 * - Camera slightly below the ring: nearer tiles ride higher and the far side of each turned tile slants.
 * - Each tile is one solid slab: a face plus a single back layer in the same colour for a thin, rounded edge.
 * - Turning is drawn with 2D squash + skew (no 3D rotation), which renders reliably on iOS, Android and web.
 */

type Tile = { face: string; faceTo: string; edge: string; glyph: (size: number) => ReactNode };

const W = '#FFFFFF';
const WHITE_TILE = { face: '#FBFBFC', faceTo: '#E4E4E8', edge: '#D4D4D9' };
const glyph = (size: number, children: ReactNode) => <Svg height={size} viewBox="0 0 24 24" width={size}>{children}</Svg>;

const TILES: Tile[] = [
  { ...WHITE_TILE, glyph: (s) => <IconifyIcon name="logos:notion-icon" size={s * 0.5} /> },
  { face: '#6CC2F5', faceTo: '#1F86D8', edge: '#1C79C4', glyph: (s) => <IconifyIcon color={W} name="ph:feather-fill" size={s * 0.52} /> },
  { ...WHITE_TILE, glyph: (s) => <IconifyIcon name="logos:slack-icon" size={s * 0.5} /> },
  { face: '#F7A452', faceTo: '#E2711E', edge: '#CB6419', glyph: (s) => <Text style={{ color: W, fontSize: s * 0.62, fontWeight: '800', includeFontPadding: false, lineHeight: s * 0.7, marginTop: -s * 0.08 }}>a</Text> },
  { face: '#2E2E30', faceTo: '#0D0D0E', edge: '#0A0A0B', glyph: (s) => glyph(s * 0.56, <>
    <Ellipse cx={12} cy={12} fill="none" rx={9.6} ry={9.2} stroke="#F2662B" strokeWidth={1.6} />
    <Ellipse cx={12.7} cy={12} fill="none" rx={6.4} ry={7.6} stroke="#F2662B" strokeWidth={1.6} />
    <Ellipse cx={12.2} cy={12.5} fill="none" rx={3.4} ry={5.2} stroke="#F2662B" strokeWidth={1.6} />
  </>) },
  { ...WHITE_TILE, glyph: (s) => glyph(s * 0.56, <>
    <Defs><LinearGradient id="orbit-t" x1="0" x2="1" y1="0" y2="1"><Stop offset="0" stopColor="#74E592" /><Stop offset="1" stopColor="#1FB352" /></LinearGradient></Defs>
    <Rect fill="url(#orbit-t)" height={16} rx={3.6} width={22} x={1} y={4} />
    <Path d="M8.6 8.2 V16 M5.8 10.6 H12.6" stroke={W} strokeLinecap="round" strokeWidth={2.2} />
  </>) },
  { ...WHITE_TILE, glyph: (s) => glyph(s * 0.56, <>
    <Path d="M6.5 2 H14 L19.5 7.5 V20 Q19.5 22 17.5 22 H6.5 Q4.5 22 4.5 20 V4 Q4.5 2 6.5 2 Z" fill="#4A8AF4" />
    <Path d="M14 2 V6 Q14 7.5 15.5 7.5 H19.5 Z" fill="#A9C8FB" />
    <Path d="M8.5 13.5 H15.5 M8.5 16.8 H13.5" stroke={W} strokeLinecap="round" strokeWidth={1.6} />
  </>) },
  { face: '#F7A452', faceTo: '#E2711E', edge: '#CB6419', glyph: (s) => glyph(s * 0.54, <>
    <Ellipse cx={5} cy={18.5} fill={W} rx={2.6} ry={2.6} />
    <Rect fill={W} height={10} rx={2.6} width={5.2} x={9.4} y={11.1} />
    <Rect fill={W} height={17} rx={2.6} width={5.2} x={16.4} y={4.1} />
  </>) },
  { ...WHITE_TILE, glyph: (s) => <IconifyIcon name="logos:google-cloud" size={s * 0.54} /> },
];

const SLOTS = TILES.length;
const STEP = (Math.PI * 2) / SLOTS;
const REV_MS = 22000;

export function AppOrbit({ width, height }: { width: number; height: number }) {
  const size = Math.min(width * 0.27, height * 0.5, 104);
  const spin = useSharedValue(0);
  useFrameCallback(({ timeSinceFirstFrame: t }) => {
    spin.value = ((t % REV_MS) / REV_MS) * Math.PI * 2;
  });
  return <View pointerEvents="none" style={{ height, width }}>
    <Svg height={size} style={[styles.floor, { top: height / 2 + size * 0.45 }]} width={width}>
      <Defs>
        <RadialGradient cx="50%" cy="50%" id="orbit-floor" rx="50%" ry="50%">
          <Stop offset="0" stopColor="#15171C" stopOpacity={0.14} />
          <Stop offset="0.6" stopColor="#15171C" stopOpacity={0.04} />
          <Stop offset="1" stopColor="#15171C" stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Ellipse cx={width / 2} cy={size * 0.3} fill="url(#orbit-floor)" rx={size * 2.1} ry={size * 0.28} />
    </Svg>
    {TILES.map((tile, i) => <OrbitTile cx={width / 2} cy={height / 2} index={i} key={i} size={size} spin={spin} tile={tile} />)}
  </View>;
}

/** Visible-side yaw: tiles are double-sided, so the side toward the camera always reads correctly. */
function yaw(phi: number) {
  'worklet';
  let a = phi - Math.PI / 2;
  a = Math.atan2(Math.sin(a), Math.cos(a));
  if (a > Math.PI / 2) a -= Math.PI; else if (a < -Math.PI / 2) a += Math.PI;
  return a;
}

function OrbitTile({ tile, index, spin, size, cx, cy }: { tile: Tile; index: number; spin: SharedValue<number>; size: number; cx: number; cy: number }) {
  const radius = size * 1.05;
  const camera = size * 7;
  const thick = size * 0.09;
  const r = size * 0.24;
  const base = index * STEP;

  // Paint order only changes when tiles cross, so update zIndex (a layout prop) only then.
  const rank = useSharedValue(0);
  useAnimatedReaction(() => Math.round((Math.cos(base + spin.value) + 1) * 50), (next, prev) => { if (next !== prev) rank.value = next; });
  const order = useAnimatedStyle(() => ({ zIndex: rank.value }));

  const frame = useAnimatedStyle(() => {
    const phi = base + spin.value;
    const x = radius * Math.sin(phi);
    const z = radius * Math.cos(phi);
    const s = camera / (camera - z);
    return { transform: [{ translateX: cx - size / 2 + x * s }, { translateY: cy - size / 2 - z * 0.22 * s }, { scale: s }] };
  });
  const face = useAnimatedStyle(() => {
    const a = yaw(base + spin.value);
    return { transform: [{ skewY: `${-Math.sin(a) * 0.16}rad` }, { scaleX: Math.max(Math.abs(Math.cos(a)), 0.015) }] };
  });
  // The back layer is the slab's side: slightly wider than the squashed face, offset away from the camera.
  const back = useAnimatedStyle(() => {
    const a = yaw(base + spin.value);
    const sn = Math.sin(a);
    return { transform: [{ translateX: (-sn * thick) / 2 }, { translateY: thick * 0.3 }, { skewY: `${-sn * 0.16}rad` }, { scaleX: Math.max(Math.abs(Math.cos(a)), 0.015) + (thick * Math.abs(sn)) / size }] };
  });
  // Glossy plastic: the face catches a soft white reflection as it turns toward edge-on.
  const gloss = useAnimatedStyle(() => ({ opacity: 0.32 * Math.pow(Math.abs(Math.sin(yaw(base + spin.value))), 3) }));

  return <Animated.View style={[styles.tile, { height: size, width: size }, order, frame]}>
    <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: tile.edge, borderRadius: r }, back]} />
    <Animated.View style={[StyleSheet.absoluteFill, styles.face, { backgroundColor: tile.face, borderRadius: r, experimental_backgroundImage: `linear-gradient(165deg, ${tile.face}, ${tile.faceTo})` } as object, face]}>
      {tile.glyph(size)}
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.highlight, { borderRadius: r }]} />
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#FFFFFF', borderRadius: r }, gloss]} />
    </Animated.View>
  </Animated.View>;
}

const styles = StyleSheet.create({
  floor: { left: 0, position: 'absolute' },
  tile: { left: 0, position: 'absolute', top: 0 },
  face: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  // Soft top light and a bright rim along the upper edge, like the moulded tiles in the reference.
  highlight: {
    borderTopColor: 'rgba(255,255,255,0.85)', borderTopWidth: 1.5,
    experimental_backgroundImage: 'linear-gradient(180deg, rgba(255,255,255,0.5), rgba(255,255,255,0) 30%)',
  } as object,
});
